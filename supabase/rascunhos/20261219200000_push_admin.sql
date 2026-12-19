-- RASCUNHO (não aplicado). Fase 2 das notificações push: Super Admin › Notificações (números, histórico, envio).
-- Só aplicar com o ok do dono. Depende de 20261219100000_push_base.sql (aplicada).
--
-- O que faz:
--   1. Tabela private.tc_web_push_admin_sends: um registro por envio de admin (não pode ser apagado pelo app).
--   2. public.app_admin_push_send(título, texto, público, tela): só Super Admin. Limites: título <= 45, texto <= 120,
--      4 envios por dia (soma de todos os admins) e só entre 6h e 21h (horário de Brasília). Cria o aviso do sino
--      (kind 'admin') para cada pessoa do público; o push sai pelo gatilho que já existe, respeitando a categoria "novidades".
--      Por pessoa: no máximo 1 push de admin por dia e 3 por semana; acima disso fica só no sino.
--   3. public.app_admin_push_overview(dias) e public.app_admin_push_history(limite): só Super Admin, só leitura.
--   Não liga o envio automático (push_live continua desligado): sem ele o aviso entra no sino e o push fica na fila.

create table if not exists private.tc_web_push_admin_sends (
  id          uuid primary key default gen_random_uuid(),
  admin_id    uuid not null references auth.users(id),
  admin_name  text,
  audience    text not null check (audience in ('todos','vendor','consumer','support')),
  title       text not null check (char_length(title) between 1 and 45),
  body        text not null check (char_length(body) between 1 and 120),
  go          text not null check (go in ('mapa','perfil','chamados')),
  reached     integer not null default 0,   -- pessoas que receberam no sino
  push_to     integer not null default 0,   -- pessoas com push ligado
  created_at  timestamptz not null default now()
);
create index if not exists tc_web_push_admin_sends_dia_idx on private.tc_web_push_admin_sends (created_at desc);
alter table private.tc_web_push_admin_sends enable row level security;
revoke all on private.tc_web_push_admin_sends from public, anon, authenticated;

-- Público de cada tipo de conta (contas suspensas ficam de fora).
create or replace function private.tc_web_push_audience(p_audience text) returns table(user_id uuid)
language sql stable security definer set search_path = '' as $$
  select u.id from auth.users u
  left join private.tc_web_access a on a.user_id = u.id
  where coalesce(a.suspended, false) = false and u.raw_app_meta_data->>'tc_web_role' is distinct from 'super_admin'
    and case p_audience
      when 'vendor' then exists (select 1 from public.vendors v where v.user_id = u.id)
      when 'support' then exists (select 1 from private.tc_web_apoio x where x.user_id = u.id and x.status = 'approved')
      when 'consumer' then exists (select 1 from public.profiles p where p.id = u.id)
        and not exists (select 1 from public.vendors v where v.user_id = u.id)
        and not exists (select 1 from private.tc_web_apoio x where x.user_id = u.id)
      else true end
$$;
revoke all on function private.tc_web_push_audience(text) from public, anon, authenticated;

-- O gatilho de fila passa a respeitar o teto por pessoa para avisos de admin (1 por dia, 3 por semana).
create or replace function private.tc_web_push_enqueue() returns trigger
language plpgsql security definer set search_path = '' as $$
declare cat text := private.tc_web_push_category(new.kind);
begin
  if tg_op = 'UPDATE' and new.created_at is not distinct from old.created_at then return new; end if;
  if exists (select 1 from private.tc_web_push_prefs p where p.user_id = new.user_id and cat = any(p.off)) then return new; end if;
  if new.kind = 'admin' and (
       exists (select 1 from private.tc_web_push_deliveries d where d.user_id = new.user_id and d.kind = 'admin' and d.created_at > now() - interval '1 day')
    or (select count(*) from private.tc_web_push_deliveries d where d.user_id = new.user_id and d.kind = 'admin' and d.created_at > now() - interval '7 days') >= 3
  ) then return new; end if;
  insert into private.tc_web_push_deliveries (notice_id, sub_id, user_id, kind, category)
    select new.id, s.id, new.user_id, new.kind, cat
    from private.tc_web_push_subs s
    where s.user_id = new.user_id and s.revoked_at is null
  on conflict (notice_id, sub_id) do update set status = 'queued', attempts = 0, error = null, created_at = now();
  if found then perform private.tc_web_push_kick(); end if;
  return new;
end $$;

create or replace function public.app_admin_push_send(p_title text, p_body text, p_audience text, p_go text default 'mapa')
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  me jsonb := private.tc_web_actor();
  actor uuid := (me->>'actor')::uuid;
  t text := btrim(coalesce(p_title, '')); b text := btrim(coalesce(p_body, ''));
  hora int := extract(hour from now() at time zone 'America/Sao_Paulo');
  reached int; push_to int; nome text;
begin
  if me->>'role' is distinct from 'admin' then raise exception 'Acesso restrito ao Super Admin.' using errcode = '42501'; end if;
  if char_length(t) not between 1 and 45 then raise exception 'Título de 1 a 45 caracteres.'; end if;
  if char_length(b) not between 1 and 120 then raise exception 'Texto de 1 a 120 caracteres.'; end if;
  if p_audience not in ('todos','vendor','consumer','support') then raise exception 'Público inválido.'; end if;
  if p_go not in ('mapa','perfil','chamados') then raise exception 'Tela inválida.'; end if;
  if hora < 6 or hora >= 21 then raise exception 'Os admins só enviam entre 6h e 21h.'; end if;
  perform pg_advisory_xact_lock(hashtext('tc_push_admin_send'));
  if (select count(*) from private.tc_web_push_admin_sends where created_at >= date_trunc('day', now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo') >= 4 then
    raise exception 'Limite de 4 envios por dia atingido.';
  end if;
  select coalesce(nullif(btrim(u.raw_user_meta_data->>'name'), ''), split_part(u.email, '@', 1)) into nome from auth.users u where u.id = actor;
  select count(*) into reached from private.tc_web_push_audience(p_audience);
  select count(distinct s.user_id) into push_to from private.tc_web_push_subs s
    where s.revoked_at is null and s.user_id in (select user_id from private.tc_web_push_audience(p_audience));
  insert into private.tc_web_push_admin_sends (admin_id, admin_name, audience, title, body, go, reached, push_to)
    values (actor, nome, p_audience, t, b, p_go, reached, push_to);
  -- Um aviso do sino por pessoa; o gatilho decide quem também recebe push.
  insert into private.tc_web_notices (user_id, kind, title, body, go)
    select a.user_id, 'admin', t, b, p_go from private.tc_web_push_audience(p_audience) a;
  return jsonb_build_object('ok', true, 'alcancados', reached, 'push', push_to);
end $$;

create or replace function public.app_admin_push_history(p_limit int default 50)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if (private.tc_web_actor())->>'role' is distinct from 'admin' then raise exception 'Acesso restrito ao Super Admin.' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object(
    'quando', s.created_at, 'quem', coalesce(s.admin_name, 'Super Admin'), 'para', s.audience, 'titulo', s.title, 'texto', s.body,
    'alcancados', s.push_to,
    'entregues', (select count(*) from private.tc_web_push_deliveries d join private.tc_web_notices n on n.id = d.notice_id
                  where d.kind = 'admin' and d.status in ('sent','opened') and n.title = s.title and n.created_at between s.created_at and s.created_at + interval '1 minute'),
    'abertas', coalesce((select round(100.0 * count(*) filter (where d.status = 'opened') / nullif(count(*) filter (where d.status in ('sent','opened')), 0))
                         from private.tc_web_push_deliveries d join private.tc_web_notices n on n.id = d.notice_id
                         where d.kind = 'admin' and n.title = s.title and n.created_at between s.created_at and s.created_at + interval '1 minute'), 0)
  ) order by s.created_at desc) from (select * from private.tc_web_push_admin_sends order by created_at desc limit least(greatest(coalesce(p_limit, 50), 1), 200)) s), '[]'::jsonb);
end $$;

create or replace function public.app_admin_push_overview(p_days int default 30)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  days int := case when coalesce(p_days, 30) <= 0 then 400 else least(p_days, 400) end;
  de timestamptz; ate timestamptz := now();
  total int; com_push int; env int; env_ant int; aberta int; deslig int; hoje int;
begin
  if (private.tc_web_actor())->>'role' is distinct from 'admin' then raise exception 'Acesso restrito ao Super Admin.' using errcode = '42501'; end if;
  de := now() - make_interval(days => days);
  select count(*) into total from auth.users;
  select count(distinct user_id) into com_push from private.tc_web_push_subs where revoked_at is null;
  select count(*) into env from private.tc_web_push_deliveries where status in ('sent','opened') and sent_at >= de;
  select count(*) into env_ant from private.tc_web_push_deliveries where status in ('sent','opened') and sent_at >= de - make_interval(days => days) and sent_at < de;
  select count(*) into aberta from private.tc_web_push_deliveries where status = 'opened' and sent_at >= de;
  select count(*) into deslig from private.tc_web_push_subs where revoked_at >= de;
  select count(*) into hoje from private.tc_web_push_admin_sends where created_at >= date_trunc('day', now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo';
  return jsonb_build_object(
    'contas', jsonb_build_object('total', total, 'push', com_push),
    'enviadas', env, 'enviadasAnt', env_ant, 'abertas', aberta, 'desligaram', deslig,
    'desligaramPct', case when com_push + deslig > 0 then round(100.0 * deslig / (com_push + deslig), 1) else 0 end,
    'hoje', hoje,
    'serie', coalesce((select jsonb_agg(jsonb_build_object('dia', x.dia, 'enviadas', x.e, 'abertas', x.a) order by x.dia)
      from (select (d.sent_at at time zone 'America/Sao_Paulo')::date dia, count(*) e, count(*) filter (where d.status = 'opened') a
            from private.tc_web_push_deliveries d where d.status in ('sent','opened') and d.sent_at >= de group by 1) x), '[]'::jsonb),
    'porTipo', jsonb_build_array(
      jsonb_build_array('Vendedores', (select round(100.0 * count(distinct s.user_id) / nullif((select count(*) from private.tc_web_push_audience('vendor')), 0)) from private.tc_web_push_subs s where s.revoked_at is null and s.user_id in (select user_id from private.tc_web_push_audience('vendor')))),
      jsonb_build_array('Clientes', (select round(100.0 * count(distinct s.user_id) / nullif((select count(*) from private.tc_web_push_audience('consumer')), 0)) from private.tc_web_push_subs s where s.revoked_at is null and s.user_id in (select user_id from private.tc_web_push_audience('consumer')))),
      jsonb_build_array('Rede de Apoio', (select round(100.0 * count(distinct s.user_id) / nullif((select count(*) from private.tc_web_push_audience('support')), 0)) from private.tc_web_push_subs s where s.revoked_at is null and s.user_id in (select user_id from private.tc_web_push_audience('support'))))),
    'plataformas', (select coalesce(jsonb_agg(jsonb_build_array(n, p)), '[]'::jsonb) from (
      select case platform when 'android' then 'Android' when 'ios' then 'iPhone' else 'Computador' end n,
             round(100.0 * count(*) / nullif(sum(count(*)) over (), 0)) p
      from private.tc_web_push_subs where revoked_at is null group by platform) q),
    'alcance', (select jsonb_object_agg(k, jsonb_build_object(
        'sino', (select count(*) from private.tc_web_push_audience(k)),
        'push', (select count(distinct s.user_id) from private.tc_web_push_subs s where s.revoked_at is null and s.user_id in (select user_id from private.tc_web_push_audience(k))))
      ) from unnest(array['todos','vendor','consumer','support']) k),
    'cenarios', '[]'::jsonb
  );
end $$;

revoke all on function public.app_admin_push_send(text, text, text, text), public.app_admin_push_history(int), public.app_admin_push_overview(int) from public, anon;
grant execute on function public.app_admin_push_send(text, text, text, text), public.app_admin_push_history(int), public.app_admin_push_overview(int) to authenticated;
