-- Indicadores operacionais: marcos por conta e confirmações da mesma solicitação.
do $$
begin
  if to_regclass('private.tc_vendor_route_history') is null
    or to_regclass('private.tc_vendor_route_points') is null then
    raise exception 'Aplique a migração 20261211170000 de histórico de rotas antes das jornadas.';
  end if;
end $$;

create table private.tc_journey_milestones (
  user_id uuid not null references auth.users(id) on delete cascade,
  stage text not null check (stage in ('signup_started', 'catalog', 'nearby')),
  at timestamptz not null,
  primary key (user_id, stage)
);

create table private.tc_journey_requests (
  request_id uuid primary key,
  conversation_id uuid not null references private.tc_web_conversations(id) on delete cascade,
  customer_id uuid not null references auth.users(id) on delete cascade,
  vendor_id uuid not null references public.vendors(id) on delete cascade,
  requested_at timestamptz not null,
  arranged_at timestamptz,
  received_at timestamptz,
  check (arranged_at is null or arranged_at >= requested_at),
  check (received_at is null or (arranged_at is not null and received_at >= arranged_at))
);
create index tc_journey_requests_customer_at on private.tc_journey_requests(customer_id, requested_at);
create index tc_journey_requests_vendor_at on private.tc_journey_requests(vendor_id, received_at) where received_at is not null;
create index tc_journey_requests_received_at on private.tc_journey_requests(received_at) where received_at is not null;

alter table private.tc_journey_milestones enable row level security;
alter table private.tc_journey_requests enable row level security;
revoke all on private.tc_journey_milestones, private.tc_journey_requests from public, anon, authenticated;

create function private.tc_journey_signup_started() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  stamp text := new.raw_user_meta_data->>'journey_started_ms';
  started timestamptz;
begin
  if stamp ~ '^[0-9]{13}$' then
    started := to_timestamp(stamp::double precision / 1000);
    if started between new.created_at - interval '24 hours' and new.created_at then
      insert into private.tc_journey_milestones values (new.id, 'signup_started', started)
        on conflict (user_id, stage) do nothing;
    end if;
  end if;
  return new;
end $$;
create trigger tc_journey_signup_started after insert on auth.users
for each row execute function private.tc_journey_signup_started();

create function private.tc_journey_record_product() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into private.tc_journey_milestones(user_id, stage, at)
    select v.user_id, 'catalog', statement_timestamp() from public.vendors v where v.id = new.vendor_id
    on conflict (user_id, stage) do nothing;
  return new;
end $$;
create trigger tc_journey_first_product after insert on public.products
for each row execute function private.tc_journey_record_product();

create function private.tc_journey_record_request() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into private.tc_journey_requests(request_id, conversation_id, customer_id, vendor_id, requested_at)
    select new.id, c.id, c.consumer_id, c.vendor_id, new.created_at
    from private.tc_web_conversations c where c.id = new.conversation_id and c.consumer_id = new.author_id
    on conflict (request_id) do nothing;
  return new;
end $$;
create trigger tc_journey_new_request after insert on private.tc_web_messages
for each row when (new.kind = 'call') execute function private.tc_journey_record_request();
revoke all on function private.tc_journey_signup_started(), private.tc_journey_record_product(), private.tc_journey_record_request() from public, anon, authenticated;

-- A proximidade é calculada no dispositivo (até 2 km). Apenas o identificador
-- do ambulante exibido é consultado aqui. Nenhuma posição do cliente é guardada.
create function public.app_journey_observe(p_event text, p_started_at timestamptz default null, p_vendor_id uuid default null)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  me jsonb := private.tc_web_actor();
  actor uuid := (me->>'actor')::uuid;
  created timestamptz;
begin
  if p_event = 'signup_started' then
    select u.created_at into created from auth.users u where u.id = actor;
    if p_started_at is null or created is null or p_started_at > created
      or p_started_at < created - interval '24 hours' or created < statement_timestamp() - interval '7 days' then
      return false;
    end if;
    insert into private.tc_journey_milestones values (actor, 'signup_started', p_started_at)
      on conflict (user_id, stage) do nothing;
  elsif p_event = 'nearby' and me->>'role' = 'consumer' and p_vendor_id is not null then
    if not exists (select 1 from public.app_get_map_markers(p_vendor_id)) then return false; end if;
    insert into private.tc_journey_milestones values (actor, 'nearby', statement_timestamp())
      on conflict (user_id, stage) do nothing;
  else
    raise exception 'Evento indisponível.' using errcode = '22023';
  end if;
  return true;
end $$;

create function public.app_journey_request(p_request_id uuid, p_action text default 'status')
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  me jsonb := private.tc_web_actor();
  actor uuid := (me->>'actor')::uuid;
  account_role text := me->>'role';
  entry private.tc_journey_requests;
begin
  if p_action is null or p_action not in ('status','arrange','receive') then
    raise exception 'Ação inválida.' using errcode = '22023';
  end if;
  select r.* into entry from private.tc_journey_requests r
    join public.vendors v on v.id = r.vendor_id
    left join private.tc_web_access a on a.user_id = v.user_id
    where r.request_id = p_request_id and not coalesce(a.suspended, false)
    and ((account_role = 'consumer' and r.customer_id = actor) or (account_role = 'vendor' and v.user_id = actor));
  if entry.request_id is null then
    if p_action = 'status' then return null; end if;
    raise exception 'Solicitação indisponível.' using errcode = '42501';
  end if;

  if p_action <> 'status' then
    select * into entry from private.tc_journey_requests where request_id = entry.request_id for update;
    if not found then raise exception 'Solicitação indisponível.' using errcode = '42501'; end if;
  end if;
  if p_action = 'arrange' then
    if account_role is distinct from 'vendor' then raise exception 'Ação indisponível.' using errcode = '42501'; end if;
    if entry.arranged_at is null then
      update private.tc_journey_requests set arranged_at = greatest(requested_at, clock_timestamp())
      where request_id = entry.request_id returning * into entry;
    end if;
  elsif p_action = 'receive' then
    if account_role is distinct from 'consumer' then raise exception 'Ação indisponível.' using errcode = '42501'; end if;
    if entry.arranged_at is null then raise exception 'O atendimento ainda não foi confirmado.' using errcode = '22023'; end if;
    if entry.received_at is null then
      update private.tc_journey_requests set received_at = greatest(arranged_at, clock_timestamp())
      where request_id = entry.request_id returning * into entry;
    end if;
  end if;
  return jsonb_build_object('arrangedAt', entry.arranged_at, 'receivedAt', entry.received_at);
end $$;

-- Conta os primeiros marcos da coorte de cadastro e calcula tempos apenas
-- quando os dois horários existem. As durações de atendimento usam a mesma solicitação.
create function public.app_admin_journeys(p_days integer default 30)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  me jsonb := private.tc_web_actor();
  days integer := least(180, greatest(1, coalesce(p_days, 30)));
  today date := (statement_timestamp() at time zone 'America/Sao_Paulo')::date;
  from_time timestamptz := (today - (days - 1))::timestamp at time zone 'America/Sao_Paulo';
begin
  if me->>'role' is distinct from 'admin' then
    raise exception 'Acesso restrito ao Super Admin.' using errcode = '42501';
  end if;
  return (
    with accounts as materialized (
      select u.id, u.created_at, v.id as vendor_id,
        case when v.id is not null then 'vendor' else coalesce(intent.role, p.signup_role::text) end as profile_role,
        s.at as signup_started
      from auth.users u left join public.profiles p on p.id = u.id
      left join lateral (select v.id from public.vendors v where v.user_id = u.id order by v.created_at, v.id limit 1) v on true
      left join lateral (select split_part(e.meta->>'step', ':', 1) as role
        from private.tc_web_events e where e.user_id = u.id and e.kind = 'onboarding_step'
        and split_part(e.meta->>'step', ':', 1) in ('vendor', 'consumer', 'support')
        order by e.at desc, e.id desc limit 1) intent on true
      left join private.tc_journey_milestones s on s.user_id = u.id and s.stage = 'signup_started'
      where u.created_at >= from_time and u.created_at <= statement_timestamp()
      and u.raw_app_meta_data->>'tc_web_role' is distinct from 'super_admin'
    ), vendor_path as (
      select a.*, catalog.at as catalog_at, first_route.started_at as first_drive,
        driven.started_at as drive_from, driven.ended_at as drive_end, fulfillment.received_at
      from accounts a
      left join private.tc_journey_milestones catalog on catalog.user_id = a.id and catalog.stage = 'catalog'
      left join lateral (select h.started_at from private.tc_vendor_route_history h
        where h.vendor_id = a.vendor_id order by h.started_at limit 1) first_route on true
      left join lateral (select h.started_at, h.ended_at from private.tc_vendor_route_history h
        join lateral (select p.latitude, p.longitude from private.tc_vendor_route_points p
          where p.vendor_id = h.vendor_id and p.session_id = h.session_id order by p.point_id limit 1) origin on true
        where h.vendor_id = a.vendor_id and h.ended_at is not null and h.point_count >= 2
        and exists (select 1 from private.tc_vendor_route_points p where p.vendor_id = h.vendor_id and p.session_id = h.session_id
          and power(111195 * (p.latitude - origin.latitude), 2)
          + power(111195 * cos(radians(origin.latitude)) * (p.longitude - origin.longitude), 2) >= 900)
        order by h.ended_at limit 1) driven on true
      left join lateral (select r.received_at from private.tc_journey_requests r
        where r.vendor_id = a.vendor_id and r.received_at is not null order by r.received_at limit 1) fulfillment on true
      where a.profile_role = 'vendor'
    ), customer_path as (
      select a.*, nearby.at as nearby_at, first_request.requested_at,
        arranged.requested_at as arranged_from, arranged.arranged_at,
        receipt.arranged_at as receipt_from, receipt.received_at
      from accounts a
      left join private.tc_journey_milestones nearby on nearby.user_id = a.id and nearby.stage = 'nearby'
      left join lateral (select r.requested_at from private.tc_journey_requests r
        where r.customer_id = a.id order by r.requested_at limit 1) first_request on true
      left join lateral (select r.requested_at, r.arranged_at from private.tc_journey_requests r
        where r.customer_id = a.id and r.arranged_at is not null order by r.arranged_at limit 1) arranged on true
      left join lateral (select r.arranged_at, r.received_at from private.tc_journey_requests r
        where r.customer_id = a.id and r.received_at is not null order by r.received_at limit 1) receipt on true
      where a.profile_role = 'consumer'
    ), stages as (
      select 'vendor'::text as audience, marks.*
      from vendor_path v cross join lateral (values
        ('account', v.created_at, v.signup_started),
        ('catalog', v.catalog_at, v.created_at),
        ('route_start', v.first_drive, v.catalog_at),
        ('route_end', v.drive_end, v.drive_from),
        ('received', v.received_at, v.first_drive),
        ('total', v.received_at, coalesce(v.signup_started, v.created_at))
      ) marks(stage, reached_at, previous_at)
      union all
      select 'consumer', marks.*
      from customer_path c cross join lateral (values
        ('account', c.created_at, c.signup_started),
        ('nearby', c.nearby_at, c.created_at),
        ('request', c.requested_at, c.nearby_at),
        ('arranged', c.arranged_at, c.arranged_from),
        ('received', c.received_at, c.receipt_from),
        ('total', c.received_at, coalesce(c.signup_started, c.created_at))
      ) marks(stage, reached_at, previous_at)
    ), durations as (
      select audience, stage, reached_at, case when reached_at >= previous_at
        then extract(epoch from reached_at - previous_at) end as seconds from stages
    ), by_stage as (
      select audience, stage, jsonb_build_object(
        'count', count(reached_at), 'samples', count(seconds), 'average', round(avg(seconds)),
        'median', round((percentile_cont(0.5) within group (order by seconds))::numeric)
      ) as measures
      from durations group by audience, stage
    )
    select jsonb_build_object(
      'days', days,
      'vendor', coalesce((select jsonb_object_agg(stage, measures) from by_stage where audience = 'vendor'), '{}'::jsonb),
      'consumer', coalesce((select jsonb_object_agg(stage, measures) from by_stage where audience = 'consumer'), '{}'::jsonb),
      'unclassified', (select count(*) from accounts where profile_role is null),
      'activity', (select jsonb_build_object('customers', count(distinct customer_id),
        'vendors', count(distinct vendor_id), 'receipts', count(*))
        from private.tc_journey_requests where received_at >= from_time and received_at <= statement_timestamp())
    )
  );
end $$;

revoke all on function public.app_journey_observe(text, timestamptz, uuid), public.app_journey_request(uuid, text), public.app_admin_journeys(integer) from public, anon;
grant execute on function public.app_journey_observe(text, timestamptz, uuid), public.app_journey_request(uuid, text), public.app_admin_journeys(integer) to authenticated;

-- Encerra novos registros do módulo retirado da interface e preserva seu histórico.
do $$
begin
  if to_regprocedure('public.app_vendor_sales(text,jsonb)') is not null then
    revoke execute on function public.app_vendor_sales(text,jsonb) from public, anon, authenticated;
  end if;
end $$;
