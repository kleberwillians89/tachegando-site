-- Assinatura do vendedor, LEITURA apenas, atrás de um interruptor (APLICADA no projeto do Tá Chegando; billing_live = false).
-- Enquanto private.tc_web_config('billing_live') for false, o app nem mostra o cartão do plano para contas reais
-- e NADA é bloqueado. Quando o Mercado Pago estiver ligado, basta virar o interruptor:
--   update private.tc_web_config set value = 'true'::jsonb where key = 'billing_live';
-- O teste grátis de 15 dias de cada vendedor começa na primeira leitura depois que o interruptor liga.
-- Este arquivo NÃO bloqueia ninguém no servidor (a trava em tc_web_pilot continua só no rascunho 20261209000000_assinaturas.sql).

create table if not exists private.tc_web_config (
  key   text primary key,
  value jsonb not null
);
alter table private.tc_web_config enable row level security;   -- sem políticas: só funções security definer
insert into private.tc_web_config(key, value) values ('billing_live', 'false'::jsonb) on conflict do nothing;

create table if not exists private.tc_web_subscriptions (
  vendor_id         uuid primary key references public.vendors(id) on delete cascade,
  trial_ends_at     timestamptz not null,
  paid_until        timestamptz,
  method            text check (method in ('pix','card')),
  cancel_at         timestamptz,
  mp_preapproval_id text,
  updated_at        timestamptz not null default now()
);
create table if not exists private.tc_web_payments (
  id            uuid primary key default gen_random_uuid(),
  vendor_id     uuid not null references public.vendors(id) on delete cascade,
  amount_cents  integer not null check (amount_cents > 0),
  method        text not null check (method in ('pix','card')),
  status        text not null check (status in ('pendente','pago','recusado','estornado')),
  mp_payment_id text unique,
  card_brand    text,
  card_last4    text,
  created_at    timestamptz not null default now()
);
alter table private.tc_web_subscriptions enable row level security;
alter table private.tc_web_payments enable row level security;

-- O app lê o próprio plano. Desligado (ou sem ficha de vendedor): {"live": false}.
create or replace function public.app_get_billing() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_id uuid; s private.tc_web_subscriptions;
begin
  if auth.uid() is null then raise exception 'Login required' using errcode = '42501'; end if;
  if coalesce((select value from private.tc_web_config where key = 'billing_live'), 'false'::jsonb) <> 'true'::jsonb then
    return jsonb_build_object('live', false);
  end if;
  select id into v_id from public.vendors where user_id = auth.uid() order by id limit 1;
  if v_id is null then return jsonb_build_object('live', false); end if;
  insert into private.tc_web_subscriptions(vendor_id, trial_ends_at)
    values (v_id, now() + interval '15 days') on conflict (vendor_id) do nothing;
  select * into s from private.tc_web_subscriptions where vendor_id = v_id;
  return jsonb_build_object(
    'live', true,
    'trialEndsAt', (extract(epoch from s.trial_ends_at) * 1000)::bigint,
    'paidUntil', coalesce((extract(epoch from s.paid_until) * 1000)::bigint, 0),
    'method', s.method,
    'cancelAt', (extract(epoch from s.cancel_at) * 1000)::bigint,
    'payments', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', p.id, 'at', (extract(epoch from p.created_at) * 1000)::bigint, 'amountCents', p.amount_cents,
        'method', p.method, 'status', p.status,
        'card', case when p.card_last4 is not null then jsonb_build_object('brand', p.card_brand, 'last4', p.card_last4) end)
        order by p.created_at desc)
      from private.tc_web_payments p where p.vendor_id = v_id and p.status = 'pago'), '[]'::jsonb));
end $$;

revoke all on function public.app_get_billing() from public, anon;
grant execute on function public.app_get_billing() to authenticated;
