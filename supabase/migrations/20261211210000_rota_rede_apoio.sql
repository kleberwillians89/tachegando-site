alter table private.tc_web_apoio
  add column if not exists visit_enabled boolean not null default false;

create or replace function public.app_support_visit(p_on boolean default null)
returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := private.confirmed_actor();
  enabled boolean;
begin
  if p_on is null then
    select visit_enabled into enabled from private.tc_web_apoio where user_id = actor;
  else
    update private.tc_web_apoio
    set visit_enabled = p_on, updated_at = now()
    where user_id = actor and status = 'approved'
    returning visit_enabled into enabled;
  end if;
  if not found then raise exception 'Cadastro da Rede de Apoio indisponível.' using errcode = '42501'; end if;
  return enabled;
end $$;

revoke all on function public.app_support_visit(boolean) from public, anon;
grant execute on function public.app_support_visit(boolean) to authenticated;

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
      'distance_km', round(x.dist::numeric, 1))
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
