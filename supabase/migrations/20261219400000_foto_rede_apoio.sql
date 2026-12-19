-- Foto da empresa da Rede de Apoio (RASCUNHO: só aplicar com o ok do dono).
-- A foto fica na própria linha da empresa (tabela privada), em JPEG 256 px base64 como as fotos de vendedor e cliente.
-- Só a empresa grava a sua foto; quem vende a lê pela lista "quem pode ajudar"; a empresa lê a sua em app_support_status.
alter table private.tc_web_apoio
  add column if not exists avatar bytea,
  add column if not exists avatar_revision timestamptz;

create or replace function public.app_support_save_photo(p_photo text) returns void
language plpgsql security definer set search_path = '' as $$
declare actor uuid := private.confirmed_actor();
begin
  if p_photo is not null and length(p_photo) > 262144 then raise exception 'Foto grande demais.' using errcode = '22023'; end if;
  update private.tc_web_apoio
     set avatar = case when p_photo is not null then decode(p_photo, 'base64') end,
         avatar_revision = statement_timestamp()
   where user_id = actor;
  if not found then raise exception 'Só para empresas da Rede de Apoio.' using errcode = '42501'; end if;
end $$;
revoke all on function public.app_support_save_photo(text) from public, anon;
grant execute on function public.app_support_save_photo(text) to authenticated;

-- A própria empresa: dados e status (agora com a foto).
create or replace function public.app_support_status() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare actor uuid := private.confirmed_actor(); a private.tc_web_apoio;
begin
  select * into a from private.tc_web_apoio where user_id = actor;
  if a.user_id is null then return null; end if;
  return jsonb_build_object('company_name', a.company_name, 'cnpj', a.cnpj, 'whatsapp', a.whatsapp, 'site', a.site,
    'areas', to_jsonb(a.areas), 'cep', a.cep, 'address', a.address, 'city', a.city, 'uf', a.uf, 'lat', a.lat, 'lng', a.lng,
    'scope', a.scope, 'radius_km', a.radius_km, 'accepting', a.accepting, 'status', a.status, 'review_note', a.review_note,
    'created_at', (extract(epoch from a.created_at) * 1000)::bigint,
    'photo', encode(a.avatar, 'base64'));
end $$;

-- Lista "quem pode ajudar" do vendedor (agora com a foto da empresa).
create or replace function public.app_support_nearby(
  p_area text, p_lat double precision default null, p_lng double precision default null,
  p_city text default null, p_uf text default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare actor uuid := private.confirmed_actor();
begin
  if not exists(select 1 from public.vendors where user_id = actor) then
    raise exception 'Só para quem vende.' using errcode = '42501';
  end if;

  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', x.user_id, 'company_name', x.company_name, 'whatsapp', x.whatsapp,
      'areas', x.labels, 'city', x.city, 'uf', x.uf, 'scope', x.scope, 'radius_km', x.radius_km,
      'distance_km', round(x.dist::numeric, 1), 'photo', encode(x.avatar, 'base64'))
      || case when x.visit_enabled then jsonb_build_object('visit', jsonb_build_object(
        'address', x.address, 'lat', x.lat, 'lng', x.lng)) else '{}'::jsonb end
      order by x.dist nulls last, x.company_name)
    from (
      select a.*, (select array_agg(l.label order by l.ordem)
        from private.tc_web_apoio_areas l where l.slug = any(a.areas)) as labels, d.dist
      from private.tc_web_apoio a
      cross join lateral (select case when p_lat between -90 and 90 and p_lng between -180 and 180 then
        12742 * asin(sqrt(least(1.0, power(sin(radians(a.lat - p_lat) / 2), 2)
          + cos(radians(p_lat)) * cos(radians(a.lat)) * power(sin(radians(a.lng - p_lng) / 2), 2))))
        end as dist) d
      where a.status = 'approved' and a.accepting and p_area = any(a.areas)
        and (a.scope = 'brasil'
          or (a.scope = 'estado' and upper(a.uf) = upper(coalesce(p_uf, '')))
          or (a.scope = 'cidade' and upper(a.uf) = upper(coalesce(p_uf, ''))
            and lower(a.city) = lower(btrim(coalesce(p_city, ''))))
          or (a.scope = 'km' and d.dist <= a.radius_km))
      order by d.dist nulls last, a.company_name
      limit 20
    ) x
  ), '[]'::jsonb);
end $$;
revoke all on function public.app_support_nearby(text,double precision,double precision,text,text) from public, anon;
grant execute on function public.app_support_nearby(text,double precision,double precision,text,text) to authenticated;
