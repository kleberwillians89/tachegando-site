-- Fase 4 das notificações push: ciclo de vida (cron) e resumos. Números do docs/plano-notificacoes-push.md (seção 3.2 e 3.3).
-- Vendedor: LV1, LV2, LV3, LV5, LV6, LV7. Cliente: LC3. Rede de Apoio: LR1. Admin: AD4 (com AD7), AD8, AD9, AD15.
-- Ficam de fora por falta de dado hoje: LV4 (foto), LC1 e LC2 (não registramos "viu vendedor por perto"), LR2 (não registramos visita), LV8, C6.
-- Cada regra tem janela limitada (não "recupera" contas antigas), dispara uma vez por janela e respeita o teto de 1/dia e 4/semana.

create table if not exists private.tc_web_push_rules (
  id text primary key, enabled boolean not null default true, updated_by uuid, updated_at timestamptz not null default now()
);
create table if not exists private.tc_web_lifecycle_sent (
  user_id uuid not null, rule text not null, window_key text not null, sent_at timestamptz not null default now(),
  primary key (user_id, rule, window_key)
);
create index if not exists tc_web_lifecycle_sent_user_at on private.tc_web_lifecycle_sent (user_id, sent_at desc);
alter table private.tc_web_push_rules enable row level security;
alter table private.tc_web_lifecycle_sent enable row level security;
insert into private.tc_web_push_rules (id) values ('lv1'),('lv2'),('lv3'),('lv5'),('lv6'),('lv7'),('lc3'),('lr1'),('ad4'),('ad8'),('ad9'),('ad15') on conflict do nothing;

-- Pode mandar? (regra ligada, ainda não mandou nesta janela, tetos e pausa). Já registra o envio quando pode.
create or replace function private.tc_web_ciclo_pode(p_user uuid, p_rule text, p_window text, p_grupo text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare livres int;
begin
  if not coalesce((select enabled from private.tc_web_push_rules where id = p_rule), true) then return false; end if;
  if exists (select 1 from private.tc_web_lifecycle_sent where user_id = p_user and rule = p_rule and window_key = p_window) then return false; end if;
  if p_grupo <> 'admin' then
    if exists (select 1 from private.tc_web_lifecycle_sent where user_id = p_user and sent_at > now() - interval '1 day') then return false; end if;
    if (select count(*) from private.tc_web_lifecycle_sent where user_id = p_user and sent_at > now() - interval '7 days') >= 4 then return false; end if;
    if p_grupo = 'volte' and exists (select 1 from private.tc_web_lifecycle_sent s where s.user_id = p_user and s.sent_at > now() - interval '7 days' and s.rule in ('lv5','lc3')) then return false; end if;
    -- pausa: 3 dicas seguidas sem abrir nos últimos 30 dias
    select count(*) into livres from (
      select d.opened_at from private.tc_web_push_deliveries d
      where d.user_id = p_user and d.category = 'dicas' and d.created_at > now() - interval '30 days' order by d.created_at desc limit 3) x where x.opened_at is null;
    if livres >= 3 then return false; end if;
  end if;
  insert into private.tc_web_lifecycle_sent (user_id, rule, window_key) values (p_user, p_rule, p_window);
  return true;
end $$;

-- LV6: primeiro chamado recebido pelo vendedor, na hora.
create or replace function private.tc_web_notice_first_call() returns trigger
language plpgsql security definer set search_path = '' as $$
declare vu uuid;
begin
  if exists (select 1 from private.tc_journey_requests q where q.vendor_id = new.vendor_id and q.requested_at < new.requested_at) then return new; end if;
  select user_id into vu from public.vendors where id = new.vendor_id;
  if vu is not null and private.tc_web_ciclo_pode(vu, 'lv6', 'primeiro', 'primeiros') then
    perform private.tc_web_notify(vu, 'life_lv6', 'Seu primeiro chamado! 🎉', 'Um cliente quer falar com você. Responda e feche a venda.', 'chamados', new.conversation_id);
  end if;
  return new;
end $$;
drop trigger if exists tc_web_notice_first_call on private.tc_journey_requests;
create trigger tc_web_notice_first_call after insert on private.tc_journey_requests
  for each row execute function private.tc_web_notice_first_call();

create or replace function private.tc_web_push_ciclo() returns void
language plpgsql security definer set search_path = '' as $$
declare
  agora timestamp := now() at time zone 'America/Sao_Paulo';
  hora int := extract(hour from now() at time zone 'America/Sao_Paulo');
  dow int := extract(dow from now() at time zone 'America/Sao_Paulo');
  hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  r record; a uuid; n int; m int; txt text; pct int;
  marcos int[] := array[10,25,50,100,150,200,300,500,1000];
  vend int;
begin
  if private.tc_web_push_silencio() then return; end if;

  -- LV1: começou o cadastro de vendedor e não terminou (2 h e 24 h).
  for r in select p.id, case when now() - p.created_at >= interval '24 hours' then '24h' else '2h' end etapa from public.profiles p
           where p.signup_role = 'vendor' and not exists (select 1 from public.vendors v where v.user_id = p.id)
             and ((now() - p.created_at between interval '2 hours' and interval '12 hours') or (now() - p.created_at between interval '24 hours' and interval '48 hours')) loop
    if private.tc_web_ciclo_pode(r.id, 'lv1', r.etapa, 'primeiros') then
      perform private.tc_web_notify(r.id, 'life_lv1', 'Falta pouco para você aparecer no mapa', 'Termine seu cadastro e comece a vender.', 'perfil');
    end if;
  end loop;

  -- LV2: cadastro pronto, nenhum produto (24 h e 72 h).
  for r in select v.user_id, case when now() - v.created_at >= interval '72 hours' then '72h' else '24h' end etapa from public.vendors v
           where ((now() - v.created_at between interval '24 hours' and interval '48 hours') or (now() - v.created_at between interval '72 hours' and interval '96 hours'))
             and not exists (select 1 from public.products x where x.vendor_id = v.id and x.is_active) loop
    if private.tc_web_ciclo_pode(r.user_id, 'lv2', r.etapa, 'primeiros') then
      perform private.tc_web_notify(r.user_id, 'life_lv2', 'Cadastre o que você vende', 'Clientes escolhem pelo cardápio.', 'perfil');
    end if;
  end loop;

  -- LV3: tem produto e nunca ficou ao vivo (24 h, 3 e 7 dias).
  for r in select v.user_id, case when now() - v.created_at >= interval '168 hours' then '7d' when now() - v.created_at >= interval '72 hours' then '3d' else '24h' end etapa from public.vendors v
           where ((now() - v.created_at between interval '24 hours' and interval '48 hours') or (now() - v.created_at between interval '72 hours' and interval '96 hours') or (now() - v.created_at between interval '168 hours' and interval '192 hours'))
             and exists (select 1 from public.products x where x.vendor_id = v.id and x.is_active)
             and not exists (select 1 from private.tc_web_presence pr where pr.user_id = v.user_id) loop
    if private.tc_web_ciclo_pode(r.user_id, 'lv3', r.etapa, 'primeiros') then
      perform private.tc_web_notify(r.user_id, 'life_lv3', 'Fique ao vivo e apareça para quem está perto', 'Toque em Ficar ao vivo e os clientes veem você no mapa.', 'mapa');
    end if;
  end loop;

  -- LV5: já ficou ao vivo e sumiu (7 e 14 dias).
  for r in select pr.user_id, max(pr.seen_at) ultimo from private.tc_web_presence pr join public.vendors v on v.user_id = pr.user_id group by pr.user_id loop
    if now() - r.ultimo between interval '7 days' and interval '8 days' then txt := '7d';
    elsif now() - r.ultimo between interval '14 days' and interval '15 days' then txt := '14d';
    else continue; end if;
    if private.tc_web_ciclo_pode(r.user_id, 'lv5', txt, 'volte') then
      perform private.tc_web_notify(r.user_id, 'life_lv5', 'Sentimos sua falta no mapa', 'Fique ao vivo e volte a aparecer para os clientes.', 'mapa');
    end if;
  end loop;

  -- LC3: cliente inativo há 14 e 30 dias, só se houver vendedor ao vivo.
  if exists (select 1 from public.vendors where is_online) then
    for r in select p.id, max(d.day) ultimo from public.profiles p join private.tc_web_daily_active d on d.user_id = p.id where p.signup_role = 'consumer' group by p.id loop
      if hoje - r.ultimo between 14 and 15 then txt := '14d';
      elsif hoje - r.ultimo between 30 and 31 then txt := '30d';
      else continue; end if;
      if private.tc_web_ciclo_pode(r.id, 'lc3', txt, 'volte') then
        perform private.tc_web_notify(r.id, 'life_lc3', 'Tem vendedor ao vivo perto de você', 'Abra o mapa e veja quem está passando.', 'mapa');
      end if;
    end loop;
  end if;

  -- LR1: cadastro da empresa recusado e não corrigido (3 dias depois).
  for r in select user_id, review_note from private.tc_web_apoio where status = 'rejected' and now() - updated_at between interval '3 days' and interval '4 days' loop
    if private.tc_web_ciclo_pode(r.user_id, 'lr1', 'recusado', 'primeiros') then
      perform private.tc_web_notify(r.user_id, 'life_lr1', 'Seu cadastro precisa de ajustes', coalesce(nullif(left(r.review_note, 100), ''), 'Corrija os dados e envie de novo.'), 'perfil');
    end if;
  end loop;

  -- LV7: resumo da semana do vendedor (segunda, 9h).
  if dow = 1 and hora = 9 then
    for r in select v.user_id, v.id vid from public.vendors v loop
      select count(*) into n from private.tc_journey_requests q where q.vendor_id = r.vid and q.requested_at > now() - interval '7 days';
      select count(*) into m from private.tc_journey_requests q where q.vendor_id = r.vid and q.received_at > now() - interval '7 days';
      select coalesce(round(extract(epoch from sum(pr.seen_at - pr.started_at)) / 3600.0), 0)::int into pct from private.tc_web_presence pr where pr.user_id = r.user_id and pr.started_at > now() - interval '7 days';
      if (n > 0 or pct > 0) and private.tc_web_ciclo_pode(r.user_id, 'lv7', to_char(hoje, 'IYYY-IW'), 'primeiros') then
        perform private.tc_web_notify(r.user_id, 'life_lv7', 'Sua semana no Tá Chegando', n || ' chamados, ' || m || ' vendas, ' || pct || ' h ao vivo.', 'perfil');
      end if;
    end loop;
  end if;

  -- AD4 (com AD7): resumo do dia para os admins, às 8h, só se houve movimento.
  if hora = 8 then
    select count(*) into n from public.profiles where (created_at at time zone 'America/Sao_Paulo')::date = hoje - 1;
    select count(distinct user_id) into m from private.tc_web_presence where (started_at at time zone 'America/Sao_Paulo')::date = hoje - 1;
    select count(*) into pct from private.tc_journey_requests where (requested_at at time zone 'America/Sao_Paulo')::date = hoje - 1;
    select count(*) into vend from private.tc_journey_requests where (received_at at time zone 'America/Sao_Paulo')::date = hoje - 1;
    if n + m + pct + vend > 0 then
      txt := n || ' cadastros, ' || m || ' ao vivo, ' || pct || ' chamados, ' || vend || ' recebidos.';
      select count(distinct p1.user_id) into n from private.tc_web_presence p1 where (p1.started_at at time zone 'America/Sao_Paulo')::date = hoje - 1
        and not exists (select 1 from private.tc_web_presence p0 where p0.user_id = p1.user_id and p0.started_at < p1.started_at and (p0.started_at at time zone 'America/Sao_Paulo')::date < hoje - 1);
      if n > 0 then txt := txt || ' ' || n || ' ficou(aram) ao vivo pela 1ª vez.'; end if;
      for a in select id from auth.users where raw_app_meta_data->>'tc_web_role' = 'super_admin' loop
        if private.tc_web_ciclo_pode(a, 'ad4', hoje::text, 'admin') then
          perform private.tc_web_notify(a, 'admin_resumo', 'Ontem na rede', txt, 'inicio');
        end if;
      end loop;
    end if;
  end if;

  -- AD8: resumo da semana do admin (segunda, 9h). Só para quem ligou (começa desligado).
  if dow = 1 and hora = 9 then
    select count(*) into n from public.profiles where created_at > now() - interval '7 days';
    select count(distinct pr.user_id) into m from private.tc_web_presence pr where pr.started_at > now() - interval '7 days';
    select case when count(distinct p.id) = 0 then 0 else round(100.0 * count(distinct s.user_id) / count(distinct p.id)) end into pct
      from public.profiles p left join private.tc_web_push_subs s on s.user_id = p.id and s.revoked_at is null;
    for a in select u.id from auth.users u join private.tc_web_push_prefs pf on pf.user_id = u.id
             where u.raw_app_meta_data->>'tc_web_role' = 'super_admin' and not ('resumos_semana' = any(pf.off)) loop
      if private.tc_web_ciclo_pode(a, 'ad8', to_char(hoje, 'IYYY-IW'), 'admin') then
        perform private.tc_web_notify(a, 'admin_semana', 'Semana na rede', '+' || n || ' contas, ' || m || ' vendedores ao vivo, push ligado ' || pct || '%.', 'crescimento');
      end if;
    end loop;
  end if;

  -- AD9: marcos da rede (vendedores). Cada marco avisa uma vez.
  select count(*) into vend from public.vendors;
  select max(x) into n from unnest(marcos) x where x <= vend;
  if n is not null then
    for a in select id from auth.users where raw_app_meta_data->>'tc_web_role' = 'super_admin' loop
      if private.tc_web_ciclo_pode(a, 'ad9', 'vendedores-' || n, 'admin') then
        perform private.tc_web_notify(a, 'admin_resumo', 'A rede passou de ' || n || ' vendedores', 'Hoje são ' || vend || ' cadastrados.', 'inicio');
      end if;
    end loop;
  end if;

  -- AD15: muitas empresas recusadas hoje (acima do normal: 3 ou mais). 1 por dia.
  select count(*) into n from private.tc_web_apoio where status = 'rejected' and (updated_at at time zone 'America/Sao_Paulo')::date = hoje;
  if n >= 3 then
    for a in select id from auth.users where raw_app_meta_data->>'tc_web_role' = 'super_admin' loop
      if private.tc_web_ciclo_pode(a, 'ad15', hoje::text, 'admin') then
        perform private.tc_web_notify(a, 'alert', 'Muitos cadastros recusados hoje', n || ' empresas recusadas. Veja em Usuários.', 'usuarios');
      end if;
    end loop;
  end if;
end $$;

revoke all on function private.tc_web_ciclo_pode(uuid, text, text, text), private.tc_web_notice_first_call(), private.tc_web_push_ciclo() from public, anon, authenticated;

-- Marcos que já passaram não avisam (evita um aviso de "passou de 10" no primeiro dia).
insert into private.tc_web_lifecycle_sent (user_id, rule, window_key)
  select u.id, 'ad9', 'vendedores-' || x from auth.users u, unnest(array[10,25,50,100,150,200,300,500,1000]) x
  where u.raw_app_meta_data->>'tc_web_role' = 'super_admin' and x <= (select count(*) from public.vendors)
on conflict do nothing;

select cron.unschedule('tc-push-ciclo') where exists (select 1 from cron.job where jobname = 'tc-push-ciclo');
select cron.schedule('tc-push-ciclo', '7 * * * *', 'select private.tc_web_push_ciclo()');
