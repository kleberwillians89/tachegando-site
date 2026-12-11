-- RASCUNHO. NÃO está em supabase/migrations de propósito: não aplicar antes de ligar o Mercado Pago.
-- Assinatura do vendedor: R$ 49,90/mês (4990 centavos), 15 dias grátis, Pix e cartão.
-- A régua de datas é a MESMA de homologacao/app-assinatura.js (função estado()):
--   antes do vencimento ........ teste / em dia
--   0 a 48h depois ............. atrasado  (avisos)
--   48h a 72h depois ........... último aviso ("em até 24h você perde o acesso")
--   72h em diante .............. bloqueado (entra, mas não usa)
-- Bloqueio por pagamento NÃO é a suspensão do admin: a suspensão derruba a sessão (tc_web_access);
-- aqui o vendedor continua logado e só vê Perfil e pagamento.

create table if not exists private.tc_web_subscriptions (
  vendor_id        uuid primary key references public.vendors(id) on delete cascade,
  trial_ends_at    timestamptz not null,
  paid_until       timestamptz,
  method           text check (method in ('pix','card')),
  cancel_at        timestamptz,                 -- cancelado: mantém acesso até paid_until
  mp_preapproval_id text,                       -- cartão: assinatura recorrente do Mercado Pago
  updated_at       timestamptz not null default now()
);

create table if not exists private.tc_web_payments (
  id               uuid primary key default gen_random_uuid(),
  vendor_id        uuid not null references public.vendors(id) on delete cascade,
  amount_cents     integer not null check (amount_cents > 0),
  method           text not null check (method in ('pix','card')),
  status           text not null check (status in ('pendente','pago','recusado','estornado')),
  mp_payment_id    text unique,
  card_brand       text,
  card_last4       text,
  created_at       timestamptz not null default now()
);

-- Idempotência do webhook: o Mercado Pago repete notificações.
create table if not exists private.tc_web_payment_events (
  mp_event_id text primary key,
  received_at timestamptz not null default now()
);

alter table private.tc_web_subscriptions enable row level security;
alter table private.tc_web_payments enable row level security;
alter table private.tc_web_payment_events enable row level security;
-- Sem políticas: tudo passa por funções security definer (como o resto de private.tc_web_*).

-- Vendedores atuais ganham 15 dias a partir do LANÇAMENTO (rodar no dia em que a cobrança ligar).
-- insert into private.tc_web_subscriptions(vendor_id, trial_ends_at)
--   select id, now() + interval '15 days' from public.vendors on conflict do nothing;

-- Novos vendedores: 15 dias a partir do cadastro.
create or replace function private.tc_web_subscription_on_vendor() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into private.tc_web_subscriptions(vendor_id, trial_ends_at)
  values (new.id, now() + interval '15 days') on conflict do nothing;
  return new;
end $$;
-- create trigger tc_web_subscription_on_vendor after insert on public.vendors
--   for each row execute function private.tc_web_subscription_on_vendor();

-- Estado calculado no servidor (mesma régua do app).
create or replace function private.tc_web_billing_state(p_vendor uuid) returns text
language plpgsql stable security definer set search_path = '' as $$
declare s private.tc_web_subscriptions; due timestamptz; hours numeric;
begin
  select * into s from private.tc_web_subscriptions where vendor_id = p_vendor;
  if not found then return 'ativo'; end if;                   -- sem registro: não bloqueia
  if coalesce(s.paid_until, '-infinity') > now() then return 'ativo'; end if;
  if s.cancel_at is not null and s.paid_until is not null then return 'cancelado'; end if;
  due := coalesce(s.paid_until, s.trial_ends_at);
  if now() < due then return 'teste'; end if;
  hours := extract(epoch from now() - due) / 3600;
  if hours < 48 then return 'atrasado'; end if;
  if hours < 72 then return 'ultimo_aviso'; end if;
  return 'bloqueado';
end $$;

-- Ponto único de bloqueio. Chamar no início das ações de tc_web_pilot que o vendedor bloqueado NÃO pode fazer:
--   begin, publish, chat_send, chat_call (resposta), chat_location, product_save, product_remove.
-- Ficam livres: profile, presence/leave, products (leitura), app_save_vendor_profile e o pagamento.
create or replace function private.tc_web_assert_billing(p_vendor uuid) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if private.tc_web_billing_state(p_vendor) in ('bloqueado','cancelado') then
    raise exception 'Acesso pausado por falta de pagamento.' using errcode = '42501', hint = 'billing_blocked';
  end if;
end $$;

-- Vendedor bloqueado também sai do mapa: nas consultas de public.tc_web_pilot('markers'), 'availability'
-- e nas rotas, acrescentar:  and private.tc_web_billing_state(v.id) not in ('bloqueado','cancelado')

-- Avisos do sino (e, no futuro, push): tc_web_notify(user, kind, title, body, go, ref) com kind 'billing_*'.
-- Rodar a cada hora (Supabase Cron ou Edge Function agendada; pg_cron ainda não está instalado):
create or replace function private.tc_web_billing_notices() returns void
language plpgsql security definer set search_path = '' as $$
declare r record; st text;
begin
  for r in select s.vendor_id, v.user_id from private.tc_web_subscriptions s join public.vendors v on v.id = s.vendor_id loop
    st := private.tc_web_billing_state(r.vendor_id);
    if st = 'atrasado' then
      perform private.tc_web_notify(r.user_id, 'billing_late', 'Pagamento pendente', 'Regularize para evitar que o acesso seja pausado.', 'perfil', null);
    elsif st = 'ultimo_aviso' then
      perform private.tc_web_notify(r.user_id, 'billing_last', 'Em até 24h você perde o acesso', 'Pague agora para continuar usando o app.', 'perfil', null);
    elsif st = 'bloqueado' then
      perform private.tc_web_notify(r.user_id, 'billing_blocked', 'Acesso pausado', 'Pague a assinatura para voltar ao mapa.', 'perfil', null);
    end if;
  end loop;
end $$;
-- Evitar repetir o mesmo aviso a cada hora: gravar o último estado avisado (coluna notified_state) antes de ligar.
