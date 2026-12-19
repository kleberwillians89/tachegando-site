-- APLICADA em 19/12/2026.
-- Fase 4b: LC1, LC2, LR2, LV4, LV8, S2 dormente e conversão por regra.
-- Não guarda posição de ninguém. S2 só roda com billing_live = true (hoje false). Não toca no Mercado Pago.

-- LR2: quais empresas de apoio já foram mostradas a algum vendedor (sem posição).
create table if not exists private.tc_web_apoio_views (
  apoio_user uuid not null, viewer uuid not null, at timestamptz not null default now(),
  primary key (apoio_user, viewer));
alter table private.tc_web_apoio_views enable row level security;
revoke all on private.tc_web_apoio_views from public, anon, authenticated;

create or replace function private.tc_web_apoio_log(p_actor uuid, p_list jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  insert into private.tc_web_apoio_views (apoio_user, viewer)
  select (e->>'id')::uuid, p_actor from jsonb_array_elements(coalesce(p_list, '[]'::jsonb)) e
  on conflict do nothing;
  return p_list;
end $$;

do $$
declare def text;
begin
  def := pg_get_functiondef('public.app_support_nearby(text,double precision,double precision,text,text)'::regprocedure);
  if def not like '%tc_web_apoio_log%' then
    def := replace(def, 'return coalesce((', 'return private.tc_web_apoio_log(actor, coalesce((');
    def := replace(def, '), ''[]''::jsonb);', '), ''[]''::jsonb));');
    execute def;
  end if;
end $$;

insert into private.tc_web_push_rules (id) values ('lc1'),('lc2'),('lr2'),('lv4'),('lv8'),('s2a'),('s2b'),('s2c'),('s2d') on conflict do nothing;

create or replace function private.tc_web_push_ciclo_extra() returns void
language plpgsql security definer set search_path = '' as $$
declare
  agora timestamp := now() at time zone 'America/Sao_Paulo';
  minutos int := extract(hour from now() at time zone 'America/Sao_Paulo') * 60 + extract(minute from now() at time zone 'America/Sao_Paulo');
  hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  r record;
begin
  if private.tc_web_push_silencio() then return; end if;

  -- LC1: cliente novo (48–72 h) que ainda não viu vendedor perto, havendo vendedor ao vivo.
  if exists (select 1 from public.vendors where is_online) then
    for r in select p.id from public.profiles p
             where p.signup_role = 'consumer' and now() - p.created_at between interval '48 hours' and interval '72 hours'
               and not exists (select 1 from private.tc_journey_milestones m where m.user_id = p.id and m.stage = 'nearby') loop
      if private.tc_web_ciclo_pode(r.id, 'lc1', '48h', 'primeiros') then
        perform private.tc_web_notify(r.id, 'life_lc1', 'Tem vendedor ao vivo por perto', 'Abra o mapa e veja quem está passando.', 'mapa');
      end if;
    end loop;
  end if;

  -- LC2: viu vendedor perto há 3–4 dias e nunca chamou.
  for r in select m.user_id from private.tc_journey_milestones m
           where m.stage = 'nearby' and now() - m.at between interval '3 days' and interval '4 days'
             and not exists (select 1 from private.tc_journey_requests q where q.customer_id = m.user_id) loop
    if private.tc_web_ciclo_pode(r.user_id, 'lc2', '3d', 'primeiros') then
      perform private.tc_web_notify(r.user_id, 'life_lc2', 'Que tal chamar um vendedor?', 'É só tocar em Chamar. Ele recebe seu aviso na hora.', 'mapa');
    end if;
  end loop;

  -- LR2: empresa aprovada há 14–21 dias que nenhum vendedor viu ainda.
  for r in select a.user_id from private.tc_web_apoio a
           where a.status = 'approved' and now() - coalesce(a.reviewed_at, a.updated_at) between interval '14 days' and interval '21 days'
             and not exists (select 1 from private.tc_web_apoio_views w where w.apoio_user = a.user_id) loop
    if private.tc_web_ciclo_pode(r.user_id, 'lr2', '14d', 'primeiros') then
      perform private.tc_web_notify(r.user_id, 'life_lr2', 'Ainda nenhum vendedor viu sua empresa', 'Revise áreas e foto para aparecer melhor na Ajuda dos vendedores.', 'perfil');
    end if;
  end loop;

  -- LV4: vendedor com produto e sem foto de perfil (3 e 10 dias de conta).
  for r in select v.user_id, case when now() - v.created_at >= interval '240 hours' then '10d' else '3d' end etapa
           from public.vendors v left join public.app_vendor_profiles p on p.vendor_id = v.id
           where p.avatar is null
             and ((now() - v.created_at between interval '72 hours' and interval '96 hours') or (now() - v.created_at between interval '240 hours' and interval '264 hours'))
             and exists (select 1 from public.products x where x.vendor_id = v.id and x.is_active) loop
    if private.tc_web_ciclo_pode(r.user_id, 'lv4', r.etapa, 'primeiros') then
      perform private.tc_web_notify(r.user_id, 'life_lv4', 'Coloque uma foto no seu perfil', 'Clientes confiam mais em quem mostra o rosto.', 'perfil');
    end if;
  end loop;

  -- LV8: passou 30 a 90 min do horário habitual de sair e a pessoa continua ao vivo.
  -- O horário vem só do histórico do próprio vendedor (mediana de 3+ sessões em 28 dias).
  for r in select v.user_id, h.hab from public.vendors v
           join lateral (
             select percentile_cont(0.5) within group (order by extract(hour from s.ended_at at time zone 'America/Sao_Paulo') * 60 + extract(minute from s.ended_at at time zone 'America/Sao_Paulo')) hab, count(*) n
             from private.tc_vendor_route_history s where s.vendor_id = v.id and s.ended_at is not null and s.started_at > now() - interval '28 days') h on h.n >= 3
           where v.is_online and minutos between h.hab + 30 and h.hab + 90 loop
    if private.tc_web_ciclo_pode(r.user_id, 'lv8', to_char(hoje, 'YYYY-MM-DD'), 'primeiros') then
      perform private.tc_web_notify(r.user_id, 'life_lv8', 'Ainda está ao vivo?', 'Já passou do seu horário de sempre. Se terminou, encerre para não receber chamados.', 'mapa');
    end if;
  end loop;

  -- S2 (dormente): mensagens de assinatura. Só valem com a cobrança ligada pelo dono (billing_live = true).
  -- Grupo 'admin' em tc_web_ciclo_pode = sem teto diário (aviso de pagamento não pode ficar preso atrás de dica).
  if coalesce((select value from private.tc_web_config where key = 'billing_live'), 'false'::jsonb) = 'true'::jsonb then
    for r in select v.user_id, s.trial_ends_at, s.paid_until from private.tc_web_subscriptions s join public.vendors v on v.id = s.vendor_id loop
      if coalesce(r.paid_until, 'epoch'::timestamptz) < now() then
        if r.trial_ends_at between now() + interval '2 days' and now() + interval '3 days' and private.tc_web_ciclo_pode(r.user_id, 's2a', 'teste3d', 'admin') then
          perform private.tc_web_notify(r.user_id, 'sub_trial', 'Seu teste grátis acaba em 3 dias', 'Assine para continuar aparecendo no mapa.', 'perfil');
        elsif r.trial_ends_at between now() and now() + interval '1 day' and private.tc_web_ciclo_pode(r.user_id, 's2b', 'teste1d', 'admin') then
          perform private.tc_web_notify(r.user_id, 'sub_trial', 'Seu teste grátis acaba amanhã', 'Assine hoje para não ficar fora do mapa.', 'perfil');
        end if;
      end if;
    end loop;
    for r in select v.user_id, p.id from private.tc_web_payments p join public.vendors v on v.id = p.vendor_id
             where p.created_at > now() - interval '1 day' and p.status in ('recusado', 'rejeitado', 'rejected', 'falhou') loop
      if private.tc_web_ciclo_pode(r.user_id, 's2c', r.id::text, 'admin') then
        perform private.tc_web_notify(r.user_id, 'sub_failed', 'Seu pagamento não passou', 'Confira o cartão ou pague por Pix para manter seu acesso.', 'perfil');
      end if;
    end loop;
    for r in select v.user_id, p.id from private.tc_web_payments p join public.vendors v on v.id = p.vendor_id
             where p.created_at > now() - interval '1 day' and p.status = 'pago' loop
      if private.tc_web_ciclo_pode(r.user_id, 's2d', r.id::text, 'admin') then
        perform private.tc_web_notify(r.user_id, 'sub_paid', 'Pagamento recebido', 'Obrigado! Sua assinatura está em dia.', 'perfil');
      end if;
    end loop;
  end if;
end $$;

select cron.schedule('tc-push-ciclo', '7 * * * *', 'select private.tc_web_push_ciclo(); select private.tc_web_push_ciclo_extra()');

-- Conversão: % de quem fez a ação em até 72 h depois do aviso (só avisos com 72 h ou mais; dados já existentes).
create or replace function private.tc_web_push_conversao(p_de timestamptz) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_object_agg(rule, round(100.0 * ok / total) || '% em 72 h'), '{}'::jsonb) from (
    select m.rule, count(*) total, count(*) filter (where m.ok) ok from (
      select s.rule, case s.rule
        when 'lv1' then exists (select 1 from public.vendors v where v.user_id = s.user_id and v.created_at between s.sent_at and s.sent_at + interval '72 hours')
        when 'lv2' then exists (select 1 from public.products x join public.vendors v on v.id = x.vendor_id where v.user_id = s.user_id and x.created_at between s.sent_at and s.sent_at + interval '72 hours')
        when 'lv3' then exists (select 1 from private.tc_web_presence pr where pr.user_id = s.user_id and pr.started_at between s.sent_at and s.sent_at + interval '72 hours')
        when 'lv5' then exists (select 1 from private.tc_web_presence pr where pr.user_id = s.user_id and pr.started_at between s.sent_at and s.sent_at + interval '72 hours')
        when 'lv8' then exists (select 1 from public.vendors v join private.tc_vendor_route_history h on h.vendor_id = v.id where v.user_id = s.user_id and h.ended_at between s.sent_at and s.sent_at + interval '2 hours')
        when 'lv4' then exists (select 1 from public.vendors v join public.app_vendor_profiles p on p.vendor_id = v.id where v.user_id = s.user_id and p.avatar is not null)
        when 'lc1' then exists (select 1 from private.tc_journey_milestones m where m.user_id = s.user_id and m.stage = 'nearby' and m.at between s.sent_at and s.sent_at + interval '72 hours')
        when 'lc2' then exists (select 1 from private.tc_journey_requests q where q.customer_id = s.user_id and q.requested_at between s.sent_at and s.sent_at + interval '72 hours')
        when 'lc3' then exists (select 1 from private.tc_web_daily_active d where d.user_id = s.user_id and d.day between (s.sent_at at time zone 'America/Sao_Paulo')::date and (s.sent_at at time zone 'America/Sao_Paulo')::date + 3)
        when 'lr1' then exists (select 1 from private.tc_web_apoio a where a.user_id = s.user_id and a.status <> 'rejected' and a.updated_at > s.sent_at)
        when 'lr2' then exists (select 1 from private.tc_web_apoio_views w where w.apoio_user = s.user_id and w.at > s.sent_at)
      end as ok
      from private.tc_web_lifecycle_sent s
      where s.sent_at >= p_de and s.sent_at <= now() - interval '72 hours' and s.rule in ('lv1','lv2','lv3','lv4','lv5','lv8','lc1','lc2','lc3','lr1','lr2')
    ) m group by m.rule
  ) t
$$;

create or replace function private.tc_web_push_cenarios(p_de timestamptz) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', upper(c.id), 'nome', c.nome, 'para', c.para, 'quando', c.quando,
    'enviadas', (select count(*) from private.tc_web_lifecycle_sent s where s.rule = c.id and s.sent_at >= p_de),
    'abertas', coalesce((select round(100.0 * count(*) filter (where d.status = 'opened') / nullif(count(*), 0))
                         from private.tc_web_push_deliveries d where d.kind = c.kind and d.status in ('sent','opened') and d.sent_at >= p_de), 0),
    'resultado', conv.j->>c.id,
    'ligado', coalesce((select r.enabled from private.tc_web_push_rules r where r.id = c.id), true)
  ) order by c.ordem), '[]'::jsonb)
  from private.tc_web_push_conversao(p_de) conv(j), (values
    (1, 'lv1', 'life_lv1', 'Cadastro de vendedor não terminado', 'Vendedor', '2 h e 24 h'),
    (2, 'lv2', 'life_lv2', 'Cadastro pronto, nenhum produto', 'Vendedor', '24 h e 72 h'),
    (3, 'lv3', 'life_lv3', 'Tem produto, nunca ficou ao vivo', 'Vendedor', '24 h, 3 e 7 dias'),
    (4, 'lv4', 'life_lv4', 'Sem foto de perfil', 'Vendedor', '3 e 10 dias'),
    (5, 'lv5', 'life_lv5', 'Ficou ao vivo e sumiu', 'Vendedor', '7 e 14 dias'),
    (6, 'lv6', 'life_lv6', 'Primeiro chamado', 'Vendedor', 'Na hora'),
    (7, 'lv7', 'life_lv7', 'Resumo da semana', 'Vendedor', 'Segunda 9h'),
    (8, 'lv8', 'life_lv8', 'Esqueceu de encerrar', 'Vendedor', '30 min após o horário habitual'),
    (9, 'lc1', 'life_lc1', 'Cliente novo sem ver vendedor', 'Cliente', '48 h'),
    (10, 'lc2', 'life_lc2', 'Viu vendedor e não chamou', 'Cliente', '3 dias'),
    (11, 'lc3', 'life_lc3', 'Cliente inativo', 'Cliente', '14 e 30 dias'),
    (12, 'lr1', 'life_lr1', 'Cadastro recusado e não corrigido', 'Rede de Apoio', '3 dias'),
    (13, 'lr2', 'life_lr2', 'Nenhum vendedor viu a empresa', 'Rede de Apoio', '14 dias'),
    (14, 'ad4', 'admin_resumo', 'Resumo do dia', 'Admin', 'Todo dia 8h'),
    (15, 'ad8', 'admin_semana', 'Resumo da semana', 'Admin', 'Segunda 9h'),
    (16, 'ad9', 'admin_resumo', 'Marco da rede', 'Admin', 'Na hora'),
    (17, 'ad15', 'alert', 'Muitos cadastros recusados', 'Admin', '1 por dia'),
    (18, 's2a', 'sub_trial', 'Teste grátis acabando (3 dias)', 'Vendedor · cobrança desligada', '3 dias antes'),
    (19, 's2b', 'sub_trial', 'Teste grátis acabando (1 dia)', 'Vendedor · cobrança desligada', '1 dia antes'),
    (20, 's2c', 'sub_failed', 'Pagamento recusado', 'Vendedor · cobrança desligada', 'Na hora'),
    (21, 's2d', 'sub_paid', 'Pagamento recebido', 'Vendedor · cobrança desligada', 'Na hora')
  ) as c(ordem, id, kind, nome, para, quando)
$$;
select cron.schedule('tc-push-ciclo', '7 * * * *', 'select private.tc_web_push_ciclo(); select private.tc_web_push_ciclo_extra()');
