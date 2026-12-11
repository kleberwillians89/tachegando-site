create table private.tc_vendor_route_history (
  vendor_id uuid not null references public.vendors(id) on delete cascade,
  session_id uuid not null,
  started_at timestamptz not null,
  ended_at timestamptz,
  point_count integer not null default 0,
  primary key (vendor_id, session_id)
);

create table private.tc_vendor_route_points (
  vendor_id uuid not null,
  session_id uuid not null,
  point_id bigint generated always as identity,
  latitude double precision not null check (latitude between -90 and 90),
  longitude double precision not null check (longitude between -180 and 180),
  primary key (vendor_id, session_id, point_id),
  foreign key (vendor_id, session_id) references private.tc_vendor_route_history on delete cascade
);

alter table private.tc_vendor_route_history enable row level security;
alter table private.tc_vendor_route_points enable row level security;
revoke all on private.tc_vendor_route_history, private.tc_vendor_route_points from public, anon, authenticated;

create function private.tc_archive_vendor_route() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    update private.tc_vendor_route_history set ended_at = statement_timestamp()
      where vendor_id = old.vendor_id and session_id = old.session_id and ended_at is null;
    return old;
  end if;

  if old.session_id is distinct from new.session_id then
    update private.tc_vendor_route_history set ended_at = statement_timestamp()
      where vendor_id = old.vendor_id and session_id = old.session_id and ended_at is null;
  end if;

  if new.seen_at is not null
    and new.latitude between -90 and 90 and new.longitude between -180 and 180
    and (new.session_id is distinct from old.session_id or old.seen_at is null
      or (new.latitude, new.longitude) is distinct from (old.latitude, old.longitude)) then
    insert into private.tc_vendor_route_history(vendor_id, session_id, started_at)
      values (new.vendor_id, new.session_id, new.seen_at) on conflict do nothing;
    insert into private.tc_vendor_route_points(vendor_id, session_id, latitude, longitude)
      values (new.vendor_id, new.session_id, new.latitude, new.longitude);
    update private.tc_vendor_route_history set point_count = point_count + 1
      where vendor_id = new.vendor_id and session_id = new.session_id;
  end if;
  return new;
end $$;

revoke all on function private.tc_archive_vendor_route() from public, anon, authenticated;
create trigger tc_archive_vendor_route after update or delete on public.app_vendor_map_sessions
for each row execute function private.tc_archive_vendor_route();

create function public.app_vendor_route_history() returns table (
  session_id uuid, started_at timestamptz, ended_at timestamptz, point_count integer
)
language sql stable security definer set search_path = '' as $$
  select h.session_id, h.started_at, h.ended_at, h.point_count
  from private.tc_vendor_route_history h
  join public.vendors v on v.id = h.vendor_id
  where v.user_id = auth.uid() and h.ended_at is not null
  order by h.ended_at desc, h.session_id
  limit 30
$$;

create function public.app_vendor_route_points(p_session_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_array(p.latitude, p.longitude) order by p.point_id), '[]'::jsonb)
  from private.tc_vendor_route_points p
  join private.tc_vendor_route_history h using (vendor_id, session_id)
  join public.vendors v on v.id = h.vendor_id
  where v.user_id = auth.uid() and h.ended_at is not null and p.session_id = p_session_id
$$;

revoke all on function public.app_vendor_route_history(), public.app_vendor_route_points(uuid) from public, anon;
grant execute on function public.app_vendor_route_history(), public.app_vendor_route_points(uuid) to authenticated;
