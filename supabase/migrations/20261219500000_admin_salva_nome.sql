-- Super Admin também pode editar o próprio nome (antes só vendedor e cliente). Aplicada em 19/12/2026.
create or replace function public.tc_web_save_name(p_name text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  me jsonb := private.tc_web_actor();
  actor uuid := (me->>'actor')::uuid;
  clean text := btrim(coalesce(p_name,''));
begin
  if char_length(clean) not between 1 and 60 then raise exception 'Informe um nome de até 60 caracteres.' using errcode='22023'; end if;
  if me->>'role'='vendor' then update public.vendors set name=clean where user_id=actor;
  elsif me->>'role' in ('consumer','admin') then update public.profiles set full_name=clean where id=actor;
  else raise exception 'Ação indisponível para este perfil.' using errcode='42501'; end if;
end $$;
