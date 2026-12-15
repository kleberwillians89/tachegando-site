-- Painel dos sócios: histórico de eventos e métricas agregadas (somente Super Admin lê).

-- ===== Tabelas (schema private: fora da API) =====
create table private.tc_web_events (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  user_id uuid,
  role text,
  kind text not null check (kind in (
    'signup','vendor_created','onboarding_step','onboarding_done','apoio_submit','apoio_review',
    'live_start','live_end','call','on_way','message','apoio_lookup','pwa_install','pwa_open','access_change')),
  meta jsonb not null default '{}'::jsonb
);
create index tc_web_events_kind_at on private.tc_web_events (kind, at);
create index tc_web_events_user_at on private.tc_web_events (user_id, at);

create table private.tc_web_daily_active (
  day date not null,
  user_id uuid not null,
  role text,
  primary key (day, user_id)
);

-- Minutos ao vivo por quadra (0,005° ≈ 500 m) e por dia. Não guarda quem esteve lá.
create table private.tc_web_heat (
  day date not null,
  cell_x integer not null,
  cell_y integer not null,
  minutes numeric not null default 0,
  primary key (day, cell_x, cell_y)
);

alter table private.tc_web_events enable row level security;
alter table private.tc_web_daily_active enable row level security;
alter table private.tc_web_heat enable row level security;
revoke all on private.tc_web_events, private.tc_web_daily_active, private.tc_web_heat from public, anon, authenticated;

-- ===== Auxiliares =====
create or replace function private.tc_web_role_of(p_user uuid) returns text
language sql stable security definer set search_path = '' as $$
  select case
    when u.raw_app_meta_data->>'tc_web_role' = 'super_admin' then 'admin'
    when exists (select 1 from public.vendors v where v.user_id = p_user) then 'vendor'
    else 'consumer' end
  from auth.users u where u.id = p_user;
$$;

create or replace function private.tc_web_log(p_user uuid, p_kind text, p_meta jsonb default '{}'::jsonb, p_at timestamptz default now())
returns void language plpgsql security definer set search_path = '' as $$
begin
  insert into private.tc_web_events (at, user_id, role, kind, meta)
  values (p_at, p_user, case when p_user is null then null else private.tc_web_role_of(p_user) end, p_kind, coalesce(p_meta, '{}'::jsonb));
exception when others then null;   -- registrar nunca pode derrubar o app
end $$;

create or replace function private.tc_web_active_today(p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  insert into private.tc_web_daily_active (day, user_id, role)
  values ((now() at time zone 'America/Sao_Paulo')::date, p_user, private.tc_web_role_of(p_user))
  on conflict do nothing;
exception when others then null;
end $$;

-- ===== Gatilhos =====
create or replace function private.tc_web_trg_signup() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform private.tc_web_log(new.id, 'signup', jsonb_build_object('signup_role', new.signup_role), new.created_at);
  return new;
exception when others then return new;
end $$;
create trigger tc_web_events_signup after insert on public.profiles
  for each row execute function private.tc_web_trg_signup();

create or replace function private.tc_web_trg_vendor() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform private.tc_web_log(new.user_id, 'vendor_created', jsonb_build_object('category', new.category), new.created_at);
  return new;
exception when others then return new;
end $$;
create trigger tc_web_events_vendor after insert on public.vendors
  for each row execute function private.tc_web_trg_vendor();

create or replace function private.tc_web_trg_message() returns trigger
language plpgsql security definer set search_path = '' as $$
declare secs numeric;
begin
  if new.kind = 'call' then
    perform private.tc_web_log(new.author_id, 'call');
  elsif new.kind = 'on-way' then
    select extract(epoch from now() - max(m.created_at)) into secs
      from private.tc_web_messages m
      where m.conversation_id = new.conversation_id and m.kind = 'call' and m.author_id <> new.author_id;
    perform private.tc_web_log(new.author_id, 'on_way', case when secs is null then '{}'::jsonb else jsonb_build_object('secs', round(secs)) end);
  else
    perform private.tc_web_log(new.author_id, 'message');
  end if;
  return new;
exception when others then return new;
end $$;
create trigger tc_web_events_message after insert on private.tc_web_messages
  for each row execute function private.tc_web_trg_message();

create or replace function private.tc_web_trg_presence() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform private.tc_web_active_today(new.user_id);
  return new;
exception when others then return new;
end $$;
create trigger tc_web_events_presence after insert or update of seen_at on private.tc_web_presence
  for each row execute function private.tc_web_trg_presence();

create or replace function private.tc_web_trg_live() returns trigger
language plpgsql security definer set search_path = '' as $$
declare uid uuid;
begin
  if tg_op = 'INSERT' then
    select v.user_id into uid from public.vendors v where v.id = new.vendor_id;
    perform private.tc_web_log(uid, 'live_start');
    perform private.tc_web_active_today(uid);
    return new;
  elsif tg_op = 'DELETE' then
    select v.user_id into uid from public.vendors v where v.id = old.vendor_id;
    perform private.tc_web_log(uid, 'live_end');
    return old;
  end if;
  return new;
exception when others then return coalesce(new, old);
end $$;
create trigger tc_web_events_live after insert or delete on public.app_vendor_map_sessions
  for each row execute function private.tc_web_trg_live();

-- Posição: soma os minutos desde a última posição (no máx. 2) na quadra atual.
create or replace function private.tc_web_trg_heat() returns trigger
language plpgsql security definer set search_path = '' as $$
declare mins numeric;
begin
  if new.latitude is distinct from old.latitude or new.longitude is distinct from old.longitude then
    mins := least(greatest(extract(epoch from new.seen_at - old.seen_at), 0), 120) / 60.0;
    if mins > 0 then
      insert into private.tc_web_heat (day, cell_x, cell_y, minutes)
      values ((now() at time zone 'America/Sao_Paulo')::date, floor(new.longitude / 0.005)::int, floor(new.latitude / 0.005)::int, mins)
      on conflict (day, cell_x, cell_y) do update set minutes = private.tc_web_heat.minutes + excluded.minutes;
    end if;
  end if;
  return new;
exception when others then return new;
end $$;
create trigger tc_web_events_heat before update on public.app_vendor_map_sessions
  for each row execute function private.tc_web_trg_heat();

create or replace function private.tc_web_trg_apoio() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    perform private.tc_web_log(new.user_id, 'apoio_submit', jsonb_build_object('uf', new.uf), new.created_at);
  elsif new.status is distinct from old.status then
    perform private.tc_web_log(new.user_id, 'apoio_review', jsonb_build_object('status', new.status));
  end if;
  return new;
exception when others then return new;
end $$;
create trigger tc_web_events_apoio after insert or update of status on private.tc_web_apoio
  for each row execute function private.tc_web_trg_apoio();

create or replace function private.tc_web_trg_access() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' or new.suspended is distinct from old.suspended then
    perform private.tc_web_log(new.user_id, 'access_change', jsonb_build_object('suspended', new.suspended));
  end if;
  return new;
exception when others then return new;
end $$;
create trigger tc_web_events_access after insert or update of suspended on private.tc_web_access
  for each row execute function private.tc_web_trg_access();

-- ===== Passado que já existe =====
insert into private.tc_web_events (at, user_id, role, kind, meta)
  select p.created_at, p.id, p.signup_role, 'signup', jsonb_build_object('signup_role', p.signup_role, 'backfill', true) from public.profiles p;
insert into private.tc_web_events (at, user_id, role, kind, meta)
  select v.created_at, v.user_id, 'vendor', 'vendor_created', jsonb_build_object('category', v.category, 'backfill', true) from public.vendors v;
insert into private.tc_web_events (at, user_id, role, kind, meta)
  select a.created_at, a.user_id, null, 'apoio_submit', jsonb_build_object('uf', a.uf, 'backfill', true) from private.tc_web_apoio a;

-- ===== Eventos que só o app sabe (lista fechada, campos conhecidos, limite diário) =====
create or replace function public.app_track(p_kind text, p_meta jsonb default '{}'::jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare me jsonb := private.tc_web_actor(); uid uuid := (me->>'actor')::uuid;
begin
  if p_kind not in ('onboarding_step','onboarding_done','apoio_lookup','pwa_install','pwa_open') then
    raise exception 'Evento inválido.' using errcode = '22023';
  end if;
  if (select count(*) from private.tc_web_events e
        where e.user_id = uid and e.at > now() - interval '1 day' and e.kind in ('onboarding_step','onboarding_done','apoio_lookup','pwa_install','pwa_open')) >= 200 then
    return;
  end if;
  perform private.tc_web_log(uid, p_kind, jsonb_strip_nulls(jsonb_build_object(
    'step', left(p_meta->>'step', 40),
    'area', left(p_meta->>'area', 60),
    'platform', case when p_meta->>'platform' in ('android','ios','desktop') then p_meta->>'platform' end)));
  perform private.tc_web_active_today(uid);
end $$;

-- ===== Leitura agregada (só Super Admin) =====
create or replace function public.app_admin_metrics(p_from date, p_to date) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me jsonb := private.tc_web_actor(); result jsonb;
begin
  if me->>'role' is distinct from 'admin' then raise exception 'Acesso restrito ao Super Admin.' using errcode = '42501'; end if;
  p_to := least(coalesce(p_to, current_date), current_date);
  p_from := greatest(coalesce(p_from, p_to - 29), p_to - 400);
  with d as (select generate_series(p_from, p_to, interval '1 day')::date as day),
  ev as (select (e.at at time zone 'America/Sao_Paulo')::date as day, e.* from private.tc_web_events e
          where e.at >= p_from::timestamp at time zone 'America/Sao_Paulo' and e.at < (p_to + 1)::timestamp at time zone 'America/Sao_Paulo'),
  serie as (
    select d.day,
      count(*) filter (where ev.kind = 'signup' and ev.meta->>'signup_role' = 'vendor') as vendedor,
      count(*) filter (where ev.kind = 'signup' and coalesce(ev.meta->>'signup_role','consumer') <> 'vendor') as cliente,
      count(*) filter (where ev.kind = 'apoio_submit') as empresa,
      count(distinct ev.user_id) filter (where ev.kind = 'live_start') as ao_vivo,
      count(*) filter (where ev.kind = 'call') as chamados,
      count(*) filter (where ev.kind = 'on_way') as respondidos,
      coalesce(round(avg((ev.meta->>'secs')::numeric) filter (where ev.kind = 'on_way' and ev.meta ? 'secs')), 0) as tempo_s,
      count(*) filter (where ev.kind = 'message') as mensagens
    from d left join ev on ev.day = d.day group by d.day),
  ativos as (select d.day, count(a.user_id) n from d left join private.tc_web_daily_active a on a.day = d.day group by d.day),
  horas as (select d.day, coalesce(round(sum(h.minutes) / 60.0, 1), 0) h from d left join private.tc_web_heat h on h.day = d.day group by d.day),
  semanas as (
    select date_trunc('week', (e.at at time zone 'America/Sao_Paulo'))::date as semana, e.user_id
    from private.tc_web_events e where e.kind = 'signup' and e.user_id is not null
      and e.at >= (p_to - 7 * 8)::timestamp at time zone 'America/Sao_Paulo'),
  coorte as (
    select s.semana, count(distinct s.user_id) as tamanho,
      (select jsonb_agg(round(100.0 * (select count(distinct s2.user_id) from semanas s2 join private.tc_web_daily_active a
                      on a.user_id = s2.user_id and a.day >= s2.semana + 7 * k and a.day < s2.semana + 7 * (k + 1)
                      where s2.semana = s.semana) / greatest(count(distinct s.user_id), 1)) order by k)
         from generate_series(0, greatest(((p_to - s.semana) / 7), 0)) k) as pct
    from semanas s group by s.semana)
  select jsonb_build_object(
    'desde', (select min(at)::date from private.tc_web_events),
    'dias', (select jsonb_agg(day order by day) from d),
    'vendedor', (select jsonb_agg(vendedor order by day) from serie),
    'cliente', (select jsonb_agg(cliente order by day) from serie),
    'empresa', (select jsonb_agg(empresa order by day) from serie),
    'contasInicio', (select count(*) from public.profiles p where (p.created_at at time zone 'America/Sao_Paulo')::date < p_from),
    'ativos', (select jsonb_agg(n order by day) from ativos),
    'aoVivo', (select jsonb_agg(ao_vivo order by day) from serie),
    'horas', (select jsonb_agg(h order by day) from horas),
    'chamados', (select jsonb_agg(chamados order by day) from serie),
    'respondidos', (select jsonb_agg(respondidos order by day) from serie),
    'tempoSegundos', (select jsonb_agg(tempo_s order by day) from serie),
    'mensagens', (select jsonb_agg(mensagens order by day) from serie),
    'coortes', coalesce((select jsonb_agg(jsonb_build_object('semana', semana, 'tamanho', tamanho, 'pct', pct) order by semana) from coorte), '[]'::jsonb),
    'categorias', coalesce((select jsonb_agg(jsonb_build_object('nome', coalesce(category, 'Sem categoria'), 'n', n) order by n desc)
                    from (select category, count(*) n from public.vendors group by category) c), '[]'::jsonb),
    'cidades', coalesce((select jsonb_agg(jsonb_build_object('nome', city || '/' || coalesce(uf, ''), 'n', n) order by n desc)
                    from (select city, uf, count(*) n from private.tc_web_apoio where status = 'approved' group by city, uf) c), '[]'::jsonb),
    'areas', coalesce((select jsonb_agg(jsonb_build_object('nome', area, 'n', n) order by n desc)
                    from (select unnest(areas) area, count(*) n from private.tc_web_apoio where status = 'approved' group by 1) c), '[]'::jsonb),
    'instalacoes', (select jsonb_build_object(
        'android', count(*) filter (where meta->>'platform' = 'android'),
        'ios', count(*) filter (where meta->>'platform' = 'ios'),
        'desktop', count(*) filter (where meta->>'platform' = 'desktop'))
      from ev where kind = 'pwa_install')
  ) into result;
  return result;
end $$;

create or replace function public.app_admin_heat(p_from date, p_to date) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me jsonb := private.tc_web_actor(); result jsonb;
begin
  if me->>'role' is distinct from 'admin' then raise exception 'Acesso restrito ao Super Admin.' using errcode = '42501'; end if;
  p_to := least(coalesce(p_to, current_date), current_date);
  p_from := greatest(coalesce(p_from, p_to - 29), p_to - 400);
  with c as (
    select h.cell_x, h.cell_y, sum(h.minutes) m from private.tc_web_heat h
    where h.day between p_from and p_to group by h.cell_x, h.cell_y having sum(h.minutes) >= 10)
  select jsonb_build_object(
    'passo', 0.005,
    'celulas', coalesce(jsonb_agg(jsonb_build_object('lat', (cell_y + 0.5) * 0.005, 'lng', (cell_x + 0.5) * 0.005, 'v', round(m))), '[]'::jsonb))
  into result from c;
  return result;
end $$;

-- ===== Permissões =====
revoke all on function private.tc_web_role_of(uuid), private.tc_web_log(uuid,text,jsonb,timestamptz), private.tc_web_active_today(uuid),
  private.tc_web_trg_signup(), private.tc_web_trg_vendor(), private.tc_web_trg_message(), private.tc_web_trg_presence(),
  private.tc_web_trg_live(), private.tc_web_trg_heat(), private.tc_web_trg_apoio(), private.tc_web_trg_access()
  from public, anon, authenticated;
revoke all on function public.app_track(text,jsonb), public.app_admin_metrics(date,date), public.app_admin_heat(date,date) from public, anon;
grant execute on function public.app_track(text,jsonb), public.app_admin_metrics(date,date), public.app_admin_heat(date,date) to authenticated;
