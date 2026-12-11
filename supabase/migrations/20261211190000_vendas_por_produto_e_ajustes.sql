alter table private.tc_vendor_sales
  add column product_id uuid,
  add column product_name text,
  add column quantity integer not null default 1 check (quantity between 1 and 999);

create table private.tc_vendor_sales_adjustments (
  vendor_id uuid not null references public.vendors(id) on delete cascade,
  adjustment_id uuid not null,
  business_day date not null,
  delta_cents bigint not null check (delta_cents <> 0),
  reason text not null check (char_length(btrim(reason)) between 1 and 240),
  created_at timestamptz not null default now(),
  primary key (vendor_id, adjustment_id)
);
create index tc_vendor_sales_adjustments_by_day
  on private.tc_vendor_sales_adjustments(vendor_id, business_day desc, created_at desc, adjustment_id desc);
alter table private.tc_vendor_sales_adjustments enable row level security;
revoke all on private.tc_vendor_sales_adjustments from public, anon, authenticated;

drop function public.app_vendor_sales(uuid, integer);

create function public.app_vendor_sales(p_action text default 'summary', p_data jsonb default '{}')
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_profile jsonb := to_jsonb(public.tc_web_pilot('profile', '{}'::jsonb));
  v_vendor uuid;
  v_now timestamptz;
  v_day date;
  v_monday date;
  v_today timestamptz;
  v_week timestamptz;
  v_id uuid;
  v_product_id uuid;
  v_product jsonb;
  v_unit integer;
  v_quantity integer;
  v_balance bigint;
  v_previous bigint;
  v_reason text;
begin
  select id into v_vendor from public.vendors
    where v_profile->>'role' = 'vendor' and user_id = auth.uid() and id::text = v_profile->>'vendor_id';
  if v_vendor is null then
    raise exception 'Acesso restrito ao vendedor.' using errcode = '42501';
  end if;
  if p_action is null or p_action not in ('summary', 'sell', 'adjust') then
    raise exception 'Ação inválida.' using errcode = '22023';
  end if;

  if p_action <> 'summary' then
    v_id := (p_data->>'id')::uuid;
    if v_id is null then
      raise exception 'Registro inválido.' using errcode = '22023';
    end if;
    -- Vendas e ajustes do mesmo vendedor são gravados em sequência.
    perform pg_advisory_xact_lock(hashtextextended('tc_vendor_sales:' || v_vendor::text, 0));
  end if;

  v_now := clock_timestamp();
  v_day := (v_now at time zone 'America/Sao_Paulo')::date;
  v_monday := v_day - (extract(isodow from v_day)::integer - 1);
  v_today := v_day::timestamp at time zone 'America/Sao_Paulo';
  v_week := v_monday::timestamp at time zone 'America/Sao_Paulo';

  if p_action = 'sell' and not exists (
    select 1 from private.tc_vendor_sales where vendor_id = v_vendor and sale_id = v_id
  ) then
    v_product_id := (p_data->>'product')::uuid;
    v_quantity := (p_data->>'quantity')::integer;
    if v_product_id is null or v_quantity is null or v_quantity not between 1 and 999 then
      raise exception 'Produto ou quantidade inválida.' using errcode = '22023';
    end if;

    -- Lê o catálogo do vendedor autenticado e preserva o preço praticado na venda.
    select item into v_product
      from jsonb_array_elements(to_jsonb(public.tc_web_pilot('products', '{}'::jsonb))) as products(item)
      where item->>'id' = v_product_id::text;
    v_unit := (v_product->>'cents')::integer;
    if v_unit is null or v_unit <= 0 or v_unit is distinct from (p_data->>'unit_cents')::integer then
      raise exception 'O produto ou preço mudou.' using errcode = 'TC001';
    end if;
    if v_unit::bigint * v_quantity > 100000000 then
      raise exception 'Valor da venda acima do limite.' using errcode = '22023';
    end if;

    insert into private.tc_vendor_sales(vendor_id, sale_id, cents, sold_at, product_id, product_name, quantity)
      values (v_vendor, v_id, v_unit * v_quantity, v_now, v_product_id, v_product->>'name', v_quantity);
  elsif p_action = 'adjust' and not exists (
    select 1 from private.tc_vendor_sales_adjustments where vendor_id = v_vendor and adjustment_id = v_id
  ) then
    v_balance := (p_data->>'balance')::bigint;
    v_reason := btrim(p_data->>'reason');
    if v_balance is null or v_balance not between -99999999999 and 99999999999
      or v_reason is null or char_length(v_reason) not between 1 and 240 then
      raise exception 'Saldo ou justificativa inválida.' using errcode = '22023';
    end if;
    select coalesce((select sum(cents) from private.tc_vendor_sales
        where vendor_id = v_vendor and sold_at >= v_today and sold_at <= v_now), 0)
      + coalesce((select sum(delta_cents) from private.tc_vendor_sales_adjustments
        where vendor_id = v_vendor and business_day = v_day), 0)
      into v_previous;
    if v_day is distinct from (p_data->>'day')::date
      or v_previous is distinct from (p_data->>'previous_balance')::bigint then
      raise exception 'O saldo do dia mudou.' using errcode = 'TC002';
    end if;
    if v_balance = v_previous then
      raise exception 'Informe um saldo diferente do atual.' using errcode = '22023';
    end if;

    insert into private.tc_vendor_sales_adjustments(vendor_id, adjustment_id, business_day, delta_cents, reason, created_at)
      values (v_vendor, v_id, v_day, v_balance - v_previous, v_reason, v_now);
  end if;

  return (
    with sales as (
      select count(*) filter (where sold_at >= v_today) as day_count,
        coalesce(sum(cents) filter (where sold_at >= v_today), 0) as day_cents,
        count(*) as week_count, coalesce(sum(cents), 0) as week_cents
      from private.tc_vendor_sales
      where vendor_id = v_vendor and sold_at between v_week and v_now
    ), adjustments as (
      select coalesce(sum(delta_cents) filter (where business_day = v_day), 0) as day_delta,
        coalesce(sum(delta_cents), 0) as week_delta
      from private.tc_vendor_sales_adjustments
      where vendor_id = v_vendor and business_day between v_monday and v_day
    )
    select jsonb_build_object(
      'today', v_day,
      'day', jsonb_build_object('count', sales.day_count, 'cents', sales.day_cents, 'balance', sales.day_cents + adjustments.day_delta),
      'week', jsonb_build_object('count', sales.week_count, 'cents', sales.week_cents, 'balance', sales.week_cents + adjustments.week_delta),
      'recent', (select coalesce(jsonb_agg(jsonb_build_object(
        'at', sold_at, 'cents', cents, 'product', product_name, 'quantity', quantity)
        order by sold_at desc, sale_id desc), '[]'::jsonb) from (
          select sold_at, cents, product_name, quantity, sale_id from private.tc_vendor_sales
          where vendor_id = v_vendor and sold_at <= v_now order by sold_at desc, sale_id desc limit 12
        ) r),
      'adjustments', (select coalesce(jsonb_agg(jsonb_build_object('at', created_at, 'delta', delta_cents, 'reason', reason)
        order by created_at desc, adjustment_id desc), '[]'::jsonb) from (
          select created_at, delta_cents, reason, adjustment_id from private.tc_vendor_sales_adjustments
          where vendor_id = v_vendor and business_day = v_day order by created_at desc, adjustment_id desc limit 12
        ) a)
    )
    from sales cross join adjustments
  );
end $$;

revoke all on function public.app_vendor_sales(text, jsonb) from public, anon;
grant execute on function public.app_vendor_sales(text, jsonb) to authenticated;
