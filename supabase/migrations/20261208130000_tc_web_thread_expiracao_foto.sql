-- Complemento: o histórico devolve quando a localização compartilhada expira, e quem conversa com um
-- vendedor recebe a foto dele mesmo fora do mapa.
create or replace function public.tc_web_thread(p_chat uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  me jsonb := private.tc_web_actor();
  actor uuid := (me->>'actor')::uuid;
  account_role text := me->>'role';
  own_vendor uuid := nullif(me->>'vendor_id','')::uuid;
  c private.tc_web_conversations%rowtype;
  msgs jsonb;
begin
  select k.* into c from private.tc_web_conversations k
    join public.vendors v on v.id=k.vendor_id
    left join private.tc_web_access a on a.user_id=v.user_id
    where k.id=p_chat and not coalesce(a.suspended,false)
      and ((account_role='vendor' and k.vendor_id=own_vendor) or (account_role='consumer' and k.consumer_id=actor));
  if c.id is null then raise exception 'Conversa indisponível.' using errcode='42501'; end if;
  select coalesce(jsonb_agg(m.row order by m.created_at, m.id), '[]'::jsonb) into msgs from (
    select q.created_at, q.id, jsonb_build_object('id',q.id,'own',q.author_id=actor,'kind',q.kind,'text',q.body,'at',q.created_at) row
    from private.tc_web_messages q where q.conversation_id=c.id order by q.created_at desc, q.id desc limit 200
  ) m;
  return jsonb_build_object('messages', msgs,
    'position', case when c.expires_at>now() then jsonb_build_array(c.latitude, c.longitude) end,
    'expiresAt', case when c.expires_at>now() then c.expires_at end);
end $$;

create or replace function public.tc_web_peer_photo(p_vendor_id uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare
  me jsonb := private.tc_web_actor();
  actor uuid := (me->>'actor')::uuid;
begin
  if not exists(select 1 from public.vendors v where v.id=p_vendor_id and (v.user_id=actor or exists(
      select 1 from private.tc_web_conversations c where c.vendor_id=v.id and c.consumer_id=actor))) then
    return null;
  end if;
  return (select encode(p.avatar,'base64') from public.app_vendor_profiles p where p.vendor_id=p_vendor_id);
end $$;
revoke all on function public.tc_web_peer_photo(uuid) from public, anon;
grant execute on function public.tc_web_peer_photo(uuid) to authenticated;
