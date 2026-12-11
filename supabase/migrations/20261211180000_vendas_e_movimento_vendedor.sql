create table private.tc_vendor_sales (
  vendor_id uuid not null references public.vendors(id) on delete cascade,
  sale_id uuid not null,
  cents integer not null check (cents between 1 and 100000000),
  sold_at timestamptz not null default now(),
  primary key (vendor_id, sale_id)
);
create index tc_vendor_sales_recent on private.tc_vendor_sales (vendor_id, sold_at desc, sale_id desc);

create table private.tc_vendor_map_motion (
  vendor_id uuid primary key references public.vendors(id) on delete cascade,
  session_id uuid not null,
  expires_at timestamptz not null
);

alter table private.tc_vendor_sales enable row level security;
alter table private.tc_vendor_map_motion enable row level security;
revoke all on private.tc_vendor_sales, private.tc_vendor_map_motion from public, anon, authenticated;

create function public.app_vendor_sales(p_sale_id uuid default null, p_amount_cents integer default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_profile jsonb;
  v_vendor uuid;
  v_today timestamptz := date_trunc('day', now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo';
  v_week timestamptz := date_trunc('week', now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo';
begin
  v_profile := to_jsonb(public.tc_web_pilot('profile', '{}'::jsonb));
  select id into v_vendor from public.vendors
    where v_profile->>'role' = 'vendor' and user_id = auth.uid() and id::text = v_profile->>'vendor_id';
  if v_vendor is null then
    raise exception 'Acesso restrito ao vendedor.' using errcode = '42501';
  end if;

  if p_sale_id is not null or p_amount_cents is not null then
    if p_sale_id is null or p_amount_cents is null or p_amount_cents not between 1 and 100000000 then
      raise exception 'Valor da venda inválido.' using errcode = '22023';
    end if;
    insert into private.tc_vendor_sales(vendor_id, sale_id, cents)
      values (v_vendor, p_sale_id, p_amount_cents)
      on conflict (vendor_id, sale_id) do nothing;
  end if;

  return (
    select jsonb_build_object(
      'day', jsonb_build_object(
        'count', count(*) filter (where sold_at >= v_today),
        'cents', coalesce(sum(cents) filter (where sold_at >= v_today), 0)
      ),
      'week', jsonb_build_object('count', count(*), 'cents', coalesce(sum(cents), 0)),
      'recent', (
        select coalesce(jsonb_agg(jsonb_build_object('at', r.sold_at, 'cents', r.cents)
          order by r.sold_at desc, r.sale_id desc), '[]'::jsonb)
        from (
          select sold_at, cents, sale_id from private.tc_vendor_sales
          where vendor_id = v_vendor order by sold_at desc, sale_id desc limit 12
        ) r
      )
    )
    from private.tc_vendor_sales
    where vendor_id = v_vendor and sold_at >= v_week
  );
end $$;

create function public.app_set_map_motion(p_session_id uuid, p_moving boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_vendor uuid;
begin
  select s.vendor_id into v_vendor
    from public.app_vendor_map_sessions s join public.vendors v on v.id = s.vendor_id
    where v.user_id = auth.uid() and s.session_id = p_session_id
      and s.seen_at > statement_timestamp() - interval '20 seconds';
  if v_vendor is null then return; end if;

  if p_moving is true then
    insert into private.tc_vendor_map_motion(vendor_id, session_id, expires_at)
      values (v_vendor, p_session_id, statement_timestamp() + interval '12 seconds')
      on conflict (vendor_id) do update
        set session_id = excluded.session_id, expires_at = excluded.expires_at;
  else
    delete from private.tc_vendor_map_motion where vendor_id = v_vendor and session_id = p_session_id;
  end if;
end $$;

-- Usa os mesmos vendedores que o mapa já permite ver. As permissões da função de mapa
-- original continuam valendo porque esta função pública roda como o usuário que chamou.
create function private.tc_map_marker_motion(p_markers jsonb)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(markers.item || jsonb_build_object('moving', m.vendor_id is not null)
    order by markers.position), '[]'::jsonb)
  from jsonb_array_elements(p_markers) with ordinality as markers(item, position)
  left join public.app_vendor_map_sessions s on s.vendor_id::text = markers.item->>'vendor_id'
  left join private.tc_vendor_map_motion m on m.vendor_id = s.vendor_id and m.session_id = s.session_id
    and m.expires_at > statement_timestamp()
  where markers.item ? 'vendor_id'
$$;

-- O invólucro é definido como invocador. O auxiliar protegido só recebe o resultado da consulta original.
create function public.app_get_map_markers_with_motion()
returns jsonb language sql stable security invoker set search_path = ''
begin atomic
  with source as (select to_jsonb(marker) as item from public.app_get_map_markers(p_vendor_id => null) as marker)
  select private.tc_map_marker_motion(
    case when count(*) = 1 and jsonb_typeof(jsonb_agg(item)->0) = 'array' then jsonb_agg(item)->0
      else coalesce(jsonb_agg(item), '[]'::jsonb)
    end
  ) from source;
end;

revoke all on function public.app_vendor_sales(uuid, integer), public.app_set_map_motion(uuid, boolean),
  public.app_get_map_markers_with_motion(), private.tc_map_marker_motion(jsonb) from public, anon;
grant execute on function public.app_vendor_sales(uuid, integer), public.app_set_map_motion(uuid, boolean),
  public.app_get_map_markers_with_motion(), private.tc_map_marker_motion(jsonb) to authenticated;
