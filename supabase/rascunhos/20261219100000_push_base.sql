-- RASCUNHO (não aplicado). Fase 1 das notificações push: ver docs/plano-notificacoes-push.md.
-- Só aplicar com o ok do dono. Aditivo: não altera tabelas nem funções existentes.
--
-- O que faz:
--   1. Liga pg_net (chamar a Edge Function) e pg_cron (nova tentativa a cada minuto). Hoje nenhuma das duas está ligada.
--   2. Guarda as inscrições de push de cada aparelho, as preferências e o registro de cada envio.
--   3. Todo aviso novo do sino (tc_web_notices) vira push para os aparelhos da pessoa, se ela quiser receber.
--   4. Interruptor do servidor: private.tc_web_config('push_live'), começa DESLIGADO. Desligado, o app pode
--      inscrever aparelhos, mas nada é enviado. Para ligar, depois da Edge Function publicada e testada:
--        update private.tc_web_config set value = 'true'::jsonb where key = 'push_live';
--
-- Antes de ligar, guardar no Vault (painel do Supabase > Vault), nunca no código:
--   push_function_url    = https://vhnkezwjknwpddqhlnfk.supabase.co/functions/v1/push-enviar
--   push_function_secret = um segredo longo e aleatório (o mesmo vai nos segredos da Edge Function como PUSH_SECRET)
-- A chave VAPID privada fica só nos segredos da Edge Function (VAPID_PRIVATE_KEY).

create extension if not exists pg_net;
create extension if not exists pg_cron;

insert into private.tc_web_config(key, value) values ('push_live', 'false'::jsonb) on conflict do nothing;

-- ---------- tabelas ----------

-- Um registro por aparelho/navegador inscrito.
create table if not exists private.tc_web_push_subs (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users(id) on delete cascade,
  endpoint    text not null unique check (endpoint ~ '^https://' and char_length(endpoint) <= 1000),
  p256dh      text not null check (char_length(p256dh) between 40 and 200),
  auth        text not null check (char_length(auth) between 16 and 64),
  platform    text check (platform in ('android','ios','desktop')),
  created_at  timestamptz not null default now(),
  last_ok_at  timestamptz,
  failures    integer not null default 0,
  revoked_at  timestamptz            -- desligou neste aparelho (fica para a métrica "desligaram")
);
create index if not exists tc_web_push_subs_user_idx on private.tc_web_push_subs (user_id) where revoked_at is null;

-- Preferências por pessoa. Categoria ausente = ligada.
-- Categorias: chamados (chamados e mensagens), pedidos, dicas, novidades, rota (vendedor que você chamou saiu), conta (não desliga).
create table if not exists private.tc_web_push_prefs (
  user_id     uuid primary key references auth.users(id) on delete cascade,
  off         text[] not null default '{}' check (not ('conta' = any(off))),
  show_text   boolean not null default true,   -- texto da mensagem na tela bloqueada: ligado por padrão (decisão do dono)
  updated_at  timestamptz not null default now()
);

-- Um registro por aviso x aparelho. É daqui que saem os números do painel.
create table if not exists private.tc_web_push_deliveries (
  id          uuid primary key default gen_random_uuid(),
  notice_id   uuid not null references private.tc_web_notices(id) on delete cascade,
  sub_id      uuid not null references private.tc_web_push_subs(id) on delete cascade,
  user_id     uuid not null references auth.users(id) on delete cascade,
  kind        text not null,
  category    text not null,
  status      text not null default 'queued' check (status in ('queued','sent','failed','gone','opened')),
  attempts    integer not null default 0,
  error       text check (char_length(error) <= 300),
  created_at  timestamptz not null default now(),
  sent_at     timestamptz,
  opened_at   timestamptz,
  unique (notice_id, sub_id)
);
create index if not exists tc_web_push_deliveries_fila_idx on private.tc_web_push_deliveries (created_at) where status in ('queued','failed');
create index if not exists tc_web_push_deliveries_dia_idx on private.tc_web_push_deliveries (created_at);

alter table private.tc_web_push_subs enable row level security;
alter table private.tc_web_push_prefs enable row level security;
alter table private.tc_web_push_deliveries enable row level security;
revoke all on private.tc_web_push_subs, private.tc_web_push_prefs, private.tc_web_push_deliveries from public, anon, authenticated;

-- ---------- regras ----------

-- Tipo do aviso -> categoria das preferências.
create or replace function private.tc_web_push_category(p_kind text) returns text
language sql immutable set search_path = '' as $$
  select case
    when p_kind in ('call','message') then 'chamados'
    when p_kind in ('arranged','received') then 'pedidos'
    when p_kind = 'route' then 'rota'
    when p_kind like 'life_%' then 'dicas'
    when p_kind = 'admin' then 'novidades'
    else 'conta'          -- access, signup, apoio e avisos de conta/segurança
  end
$$;

-- Transacional = chega a qualquer hora. Os demais respeitam o horário silencioso (fase 3 e 4).
create or replace function private.tc_web_push_transactional(p_kind text) returns boolean
language sql immutable set search_path = '' as $$
  select p_kind in ('call','message','arranged','received','route','access','signup','apoio','security')
$$;

-- Chama a Edge Function sem esperar a resposta (pg_net é assíncrono). Sem URL/segredo no Vault, não faz nada.
create or replace function private.tc_web_push_kick() returns void
language plpgsql security definer set search_path = '' as $$
declare url text; secret text;
begin
  if coalesce((select value from private.tc_web_config where key = 'push_live'), 'false'::jsonb) <> 'true'::jsonb then return; end if;
  select decrypted_secret into url from vault.decrypted_secrets where name = 'push_function_url';
  select decrypted_secret into secret from vault.decrypted_secrets where name = 'push_function_secret';
  if url is null or secret is null then return; end if;
  perform net.http_post(url := url, body := '{}'::jsonb,
    headers := jsonb_build_object('Content-Type','application/json','Authorization','Bearer ' || secret),
    timeout_milliseconds := 5000);
end $$;

-- Aviso novo (ou mensagem agrupada que voltou a ficar "nova") -> fila de push.
create or replace function private.tc_web_push_enqueue() returns trigger
language plpgsql security definer set search_path = '' as $$
declare cat text := private.tc_web_push_category(new.kind);
begin
  if tg_op = 'UPDATE' and new.created_at is not distinct from old.created_at then return new; end if;
  if exists (select 1 from private.tc_web_push_prefs p where p.user_id = new.user_id and cat = any(p.off)) then return new; end if;
  insert into private.tc_web_push_deliveries (notice_id, sub_id, user_id, kind, category)
    select new.id, s.id, new.user_id, new.kind, cat
    from private.tc_web_push_subs s
    where s.user_id = new.user_id and s.revoked_at is null
  on conflict (notice_id, sub_id) do update set status = 'queued', attempts = 0, error = null, created_at = now();
  if found then perform private.tc_web_push_kick(); end if;
  return new;
end $$;
drop trigger if exists tc_web_push_enqueue on private.tc_web_notices;
create trigger tc_web_push_enqueue after insert or update of created_at on private.tc_web_notices
  for each row execute function private.tc_web_push_enqueue();

-- ---------- funções do app ----------

-- Inscreve (ou reativa) este aparelho para a conta logada.
create or replace function public.app_push_subscribe(p_endpoint text, p_p256dh text, p_auth text, p_platform text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare actor uuid := ((private.tc_web_actor())->>'actor')::uuid;
begin
  if (select count(*) from private.tc_web_push_subs where user_id = actor and revoked_at is null) >= 10 then
    -- limite de aparelhos por conta: o mais antigo sai
    update private.tc_web_push_subs set revoked_at = now()
      where id = (select id from private.tc_web_push_subs where user_id = actor and revoked_at is null order by coalesce(last_ok_at, created_at) limit 1);
  end if;
  insert into private.tc_web_push_subs (user_id, endpoint, p256dh, auth, platform)
    values (actor, p_endpoint, p_p256dh, p_auth, case when p_platform in ('android','ios','desktop') then p_platform end)
  on conflict (endpoint) do update set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth,
    platform = excluded.platform, revoked_at = null, failures = 0;
  return jsonb_build_object('ok', true);
end $$;

-- Desliga este aparelho (interruptor geral do Perfil ou sair da conta).
create or replace function public.app_push_unsubscribe(p_endpoint text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare actor uuid := ((private.tc_web_actor())->>'actor')::uuid;
begin
  update private.tc_web_push_subs set revoked_at = now() where endpoint = p_endpoint and user_id = actor and revoked_at is null;
  return jsonb_build_object('ok', true);
end $$;

-- Lê (p_data null) ou grava as preferências: {"off": ["dicas"], "show_text": true}.
create or replace function public.app_push_prefs(p_data jsonb default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := ((private.tc_web_actor())->>'actor')::uuid;
  allowed text[] := array['chamados','pedidos','dicas','novidades','rota'];
  wanted text[];
begin
  if p_data is not null then
    select coalesce(array_agg(distinct x), '{}') into wanted
      from jsonb_array_elements_text(coalesce(p_data->'off','[]'::jsonb)) x where x = any(allowed);
    insert into private.tc_web_push_prefs (user_id, off, show_text, updated_at)
      values (actor, wanted, coalesce((p_data->>'show_text')::boolean, true), now())
    on conflict (user_id) do update set off = excluded.off, show_text = excluded.show_text, updated_at = now();
  end if;
  return coalesce((select jsonb_build_object('off', to_jsonb(p.off), 'show_text', p.show_text)
    from private.tc_web_push_prefs p where p.user_id = actor), jsonb_build_object('off','[]'::jsonb,'show_text',true));
end $$;

-- O service worker avisa que a notificação foi tocada. Não tem sessão: o id do envio (aleatório) é a prova.
create or replace function public.app_push_opened(p_delivery uuid)
returns void language sql security definer set search_path = '' as $$
  update private.tc_web_push_deliveries set status = 'opened', opened_at = now()
  where id = p_delivery and opened_at is null and status in ('sent','opened') and created_at > now() - interval '7 days';
$$;

revoke all on function private.tc_web_push_category(text), private.tc_web_push_transactional(text),
  private.tc_web_push_kick(), private.tc_web_push_enqueue() from public, anon, authenticated;
revoke all on function public.app_push_subscribe(text,text,text,text), public.app_push_unsubscribe(text),
  public.app_push_prefs(jsonb), public.app_push_opened(uuid) from public;
grant execute on function public.app_push_subscribe(text,text,text,text), public.app_push_unsubscribe(text),
  public.app_push_prefs(jsonb) to authenticated;
grant execute on function public.app_push_opened(uuid) to anon, authenticated;

-- ---------- nova tentativa ----------
-- A cada minuto, se houver envio na fila ou que falhou (menos de 3 tentativas), chama a Edge Function de novo.
-- Também apaga o registro de envios com mais de 180 dias.
create or replace function private.tc_web_push_sweep() returns void
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from private.tc_web_push_deliveries
             where status in ('queued','failed') and attempts < 3 and created_at > now() - interval '1 day') then
    perform private.tc_web_push_kick();
  end if;
  delete from private.tc_web_push_deliveries where created_at < now() - interval '180 days';
end $$;
revoke all on function private.tc_web_push_sweep() from public, anon, authenticated;

-- Para a Edge Function (chave de serviço): pega até p_limit envios da fila e já conta a tentativa.
create or replace function public.app_push_pegar(p_limit int default 50)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r jsonb;
begin
  with pega as (
    select d.id from private.tc_web_push_deliveries d
    join private.tc_web_push_subs s on s.id = d.sub_id and s.revoked_at is null
    where d.status in ('queued','failed') and d.attempts < 3 and d.created_at > now() - interval '1 day'
    order by d.created_at limit greatest(1, least(coalesce(p_limit, 50), 200))
    for update of d skip locked
  ), marca as (
    update private.tc_web_push_deliveries d set attempts = d.attempts + 1 from pega where d.id = pega.id returning d.*
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', m.id, 'kind', m.kind, 'endpoint', s.endpoint, 'p256dh', s.p256dh, 'auth', s.auth,
    'title', n.title, 'body', n.body, 'go', n.go,
    'hide_text', not coalesce(p.show_text, true)
  )), '[]'::jsonb) into r
  from marca m
  join private.tc_web_push_subs s on s.id = m.sub_id
  join private.tc_web_notices n on n.id = m.notice_id
  left join private.tc_web_push_prefs p on p.user_id = m.user_id;
  return r;
end $$;

-- Resultado de cada envio. 404/410 do serviço de push = aparelho saiu: marca "gone" e revoga a inscrição.
create or replace function public.app_push_resultado(p_id uuid, p_status text, p_error text default null)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_status not in ('sent','failed','gone') then return; end if;
  update private.tc_web_push_deliveries set status = p_status, error = left(p_error, 300),
    sent_at = case when p_status = 'sent' then now() else sent_at end where id = p_id;
  if p_status = 'sent' then
    update private.tc_web_push_subs set last_ok_at = now(), failures = 0 where id = (select sub_id from private.tc_web_push_deliveries where id = p_id);
  else
    update private.tc_web_push_subs set failures = failures + 1,
      revoked_at = case when p_status = 'gone' or failures + 1 >= 5 then now() else revoked_at end
      where id = (select sub_id from private.tc_web_push_deliveries where id = p_id);
  end if;
end $$;
revoke all on function public.app_push_pegar(int), public.app_push_resultado(uuid, text, text) from public, anon, authenticated;
grant execute on function public.app_push_pegar(int), public.app_push_resultado(uuid, text, text) to service_role;

select cron.schedule('tc-push-sweep', '* * * * *', 'select private.tc_web_push_sweep()');
