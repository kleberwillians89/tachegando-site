-- RASCUNHO (não aplicado). Fase 3 das notificações push: avisos novos na hora e notificações do Super Admin.
-- Só aplicar com o ok do dono. Depende de 20261219100000_push_base.sql e 20261219200000_push_admin.sql (aplicadas).
--
-- O que faz (números do docs/plano-notificacoes-push.md, seção 3.1):
--   Vendedor:  V3 chamado sem resposta há 5 min (vendedor ao vivo), V4 cliente confirmou o recebimento,
--              V5 chave Pix ou documento alterado (conta e segurança, não desliga).
--   Cliente:   C3 vendedor combinou o pedido, C4 pedido combinado há 40 min sem confirmação (espera o horário silencioso),
--              C5 vendedor com quem já conversou começou a rota (1 por vendedor por dia, 2 por dia no total).
--   Admin:     AD3 empresa esperando análise há mais de 48 h (1 por dia), AD5 falhas de push acima de 20% (1 por dia),
--              AD10 outro admin enviou notificação, AD11 os 4 envios do dia acabaram, AD12 outro admin suspendeu/reativou conta,
--              AD13 outro admin aprovou/recusou empresa, AD14 envio de push parado há mais de 15 min (1 a cada 6 h).
--   R1 e R2 (empresa aprovada/recusada) já existem em app_admin_apoio. AD6 (primeiro vendedor numa cidade) fica de fora:
--   o cadastro do vendedor não guarda cidade.
--   Categorias do admin: Cadastros, Resumos, Admins, Alertas (não desliga), Novidades.
--   Horário silencioso (21h–6h, Brasília) passa a valer na fila: o que não é transacional espera as 6h.
--   Os avisos entram no sino já; o push só sai com push_live ligado.

-- ---------- categorias e horário ----------
create or replace function private.tc_web_push_category(p_kind text) returns text
language sql immutable set search_path = '' as $$
  select case
    when p_kind in ('call','message','call_wait') then 'chamados'
    when p_kind in ('arranged','received','order_check') then 'pedidos'
    when p_kind = 'route' then 'rota'
    when p_kind like 'life_%' then 'dicas'
    when p_kind = 'admin' then 'novidades'
    else 'conta'          -- access, apoio, security e avisos de conta
  end
$$;

-- Para o Super Admin as categorias são outras (o mesmo "apoio" que vai para a empresa é "Cadastros" para o admin).
create or replace function private.tc_web_push_category_for(p_user uuid, p_kind text) returns text
language sql stable security definer set search_path = '' as $$
  select case
    when exists (select 1 from auth.users u where u.id = p_user and u.raw_app_meta_data->>'tc_web_role' = 'super_admin') then
      case
        when p_kind in ('signup','apoio','apoio_wait') then 'cadastros'
        when p_kind = 'admin_resumo' then 'resumos'
        when p_kind = 'admin_activity' then 'admins'
        when p_kind = 'alert' then 'alertas'
        when p_kind = 'admin' then 'novidades'
        else private.tc_web_push_category(p_kind)
      end
    else private.tc_web_push_category(p_kind)
  end
$$;

-- Transacional = chega a qualquer hora. C4, AD3, AD10–AD13 e resumos esperam as 6h.
create or replace function private.tc_web_push_transactional(p_kind text) returns boolean
language sql immutable set search_path = '' as $$
  select p_kind in ('call','message','call_wait','arranged','received','route','access','signup','apoio','security','alert')
$$;

create or replace function private.tc_web_push_silencio() returns boolean
language sql stable set search_path = '' as $$
  select extract(hour from now() at time zone 'America/Sao_Paulo') >= 21 or extract(hour from now() at time zone 'America/Sao_Paulo') < 6
$$;

-- Fila: categoria pelo destinatário; "alertas" e "conta" não desligam.
create or replace function private.tc_web_push_enqueue() returns trigger
language plpgsql security definer set search_path = '' as $$
declare cat text := private.tc_web_push_category_for(new.user_id, new.kind);
begin
  if tg_op = 'UPDATE' and new.created_at is not distinct from old.created_at then return new; end if;
  if cat not in ('conta','alertas') and exists (select 1 from private.tc_web_push_prefs p where p.user_id = new.user_id and cat = any(p.off)) then return new; end if;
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

-- A Edge Function pega a fila: no horário silencioso só sai o que é transacional.
create or replace function public.app_push_pegar(p_limit int default 50)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r jsonb; silencio boolean := private.tc_web_push_silencio();
begin
  with pega as (
    select d.id from private.tc_web_push_deliveries d
    join private.tc_web_push_subs s on s.id = d.sub_id and s.revoked_at is null
    where d.status in ('queued','failed') and d.attempts < 3 and d.created_at > now() - interval '1 day'
      and (not silencio or private.tc_web_push_transactional(d.kind))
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

-- Avisa todos os Super Admins, menos quem fez a ação.
create or replace function private.tc_web_avisa_admins(p_kind text, p_title text, p_body text, p_go text, p_menos uuid default null)
returns void language plpgsql security definer set search_path = '' as $$
declare a uuid;
begin
  for a in select id from auth.users where raw_app_meta_data->>'tc_web_role' = 'super_admin' and id is distinct from p_menos loop
    perform private.tc_web_notify(a, p_kind, p_title, p_body, p_go);
  end loop;
end $$;

create or replace function private.tc_web_nome(p_user uuid) returns text
language sql stable security definer set search_path = '' as $$
  select coalesce(nullif(btrim(p.full_name), ''), nullif(btrim(u.raw_user_meta_data->>'name'), ''), split_part(u.email, '@', 1), 'Alguém')
  from auth.users u left join public.profiles p on p.id = u.id where u.id = p_user
$$;

-- ---------- C3 e V4: pedido combinado e recebimento confirmado ----------
create or replace function private.tc_web_notice_on_request() returns trigger
language plpgsql security definer set search_path = '' as $$
declare vendor_user uuid; vendor_name text;
begin
  select v.user_id, v.name into vendor_user, vendor_name from public.vendors v where v.id = new.vendor_id;
  if new.arranged_at is not null and old.arranged_at is null then
    perform private.tc_web_notify(new.customer_id, 'arranged', coalesce(vendor_name, 'O vendedor') || ' aceitou seu pedido', 'Combine os detalhes na conversa.', 'conversas', new.conversation_id);
  end if;
  if new.received_at is not null and old.received_at is null then
    perform private.tc_web_notify(vendor_user, 'received', private.tc_web_nome(new.customer_id) || ' confirmou o recebimento', 'Venda registrada. Bom trabalho!', 'chamados', new.conversation_id);
  end if;
  return new;
end $$;
drop trigger if exists tc_web_notice_on_request on private.tc_journey_requests;
create trigger tc_web_notice_on_request after update of arranged_at, received_at on private.tc_journey_requests
  for each row execute function private.tc_web_notice_on_request();

-- ---------- V5: Pix ou documento alterado ----------
create or replace function private.tc_web_notice_on_vendor_secret() returns trigger
language plpgsql security definer set search_path = '' as $$
declare vendor_user uuid;
begin
  select user_id into vendor_user from public.vendors where id = new.vendor_id;
  if tg_table_name = 'tc_web_vendor_pix' and new.code is distinct from old.code then
    perform private.tc_web_notify(vendor_user, 'security', 'Sua chave Pix foi alterada', 'Não foi você? Fale com o suporte.', 'perfil');
  elsif tg_table_name = 'tc_web_vendor_document' and (new.document is distinct from old.document or new.person_type is distinct from old.person_type) then
    perform private.tc_web_notify(vendor_user, 'security', 'Seu CPF/CNPJ foi alterado', 'Não foi você? Fale com o suporte.', 'perfil');
  end if;
  return new;
end $$;
drop trigger if exists tc_web_notice_on_pix on private.tc_web_vendor_pix;
create trigger tc_web_notice_on_pix after update on private.tc_web_vendor_pix
  for each row execute function private.tc_web_notice_on_vendor_secret();
drop trigger if exists tc_web_notice_on_document on private.tc_web_vendor_document;
create trigger tc_web_notice_on_document after update on private.tc_web_vendor_document
  for each row execute function private.tc_web_notice_on_vendor_secret();

-- ---------- C5: vendedor com quem já conversou começou a rota ----------
create or replace function private.tc_web_notice_on_route_start() returns trigger
language plpgsql security definer set search_path = '' as $$
declare vendor_name text; c uuid; hoje timestamptz := date_trunc('day', now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo';
begin
  select name into vendor_name from public.vendors where id = new.vendor_id;
  for c in select distinct cv.consumer_id from private.tc_web_conversations cv
           where cv.vendor_id = new.vendor_id and cv.updated_at > now() - interval '30 days' loop
    continue when exists (select 1 from private.tc_web_notices n where n.user_id = c and n.kind = 'route' and n.ref = new.vendor_id and n.created_at >= hoje);
    continue when (select count(*) from private.tc_web_notices n where n.user_id = c and n.kind = 'route' and n.created_at >= hoje) >= 2;
    perform private.tc_web_notify(c, 'route', coalesce(vendor_name, 'Um vendedor') || ' começou a rota', 'Veja no mapa onde ele está.', 'mapa', new.vendor_id);
  end loop;
  return new;
end $$;
drop trigger if exists tc_web_notice_on_route_start on private.tc_vendor_route_history;
create trigger tc_web_notice_on_route_start after insert on private.tc_vendor_route_history
  for each row execute function private.tc_web_notice_on_route_start();

-- ---------- AD10 e AD11: envios dos admins ----------
create or replace function private.tc_web_notice_on_admin_send() returns trigger
language plpgsql security definer set search_path = '' as $$
declare publico text := case new.audience when 'vendor' then 'Vendedores' when 'consumer' then 'Clientes' when 'support' then 'Rede de Apoio' else 'Todos' end;
begin
  perform private.tc_web_avisa_admins('admin_activity', coalesce(new.admin_name, 'Um admin') || ' enviou para ' || publico, new.title, 'notificacoes', new.admin_id);
  if (select count(*) from private.tc_web_push_admin_sends where created_at >= date_trunc('day', now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo') = 4 then
    perform private.tc_web_avisa_admins('admin_activity', 'Os 4 envios de hoje já foram usados', 'Amanhã libera de novo.', 'notificacoes');
  end if;
  return new;
end $$;
drop trigger if exists tc_web_notice_on_admin_send on private.tc_web_push_admin_sends;
create trigger tc_web_notice_on_admin_send after insert on private.tc_web_push_admin_sends
  for each row execute function private.tc_web_notice_on_admin_send();

-- ---------- AD12: outro admin suspendeu ou reativou uma conta ----------
create or replace function private.tc_web_notice_admin_access() returns trigger
language plpgsql security definer set search_path = '' as $$
declare quem uuid := auth.uid();
begin
  if quem is null then return new; end if;
  if (tg_op = 'INSERT' and new.suspended) or (tg_op = 'UPDATE' and new.suspended is distinct from old.suspended) then
    perform private.tc_web_avisa_admins('admin_activity',
      private.tc_web_nome(quem) || case when new.suspended then ' suspendeu ' else ' reativou ' end || private.tc_web_nome(new.user_id),
      case when new.suspended then coalesce(nullif(new.reason, ''), 'Sem motivo informado.') else 'O acesso voltou ao normal.' end, 'usuarios', quem);
  end if;
  return new;
end $$;
drop trigger if exists tc_web_notice_admin_access on private.tc_web_access;
create trigger tc_web_notice_admin_access after insert or update of suspended on private.tc_web_access
  for each row execute function private.tc_web_notice_admin_access();

-- ---------- AD13: outro admin aprovou ou recusou uma empresa ----------
create or replace function private.tc_web_notice_admin_apoio() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.status is distinct from old.status and new.status in ('approved','rejected') and new.reviewed_by is not null then
    perform private.tc_web_avisa_admins('admin_activity',
      private.tc_web_nome(new.reviewed_by) || case when new.status = 'approved' then ' aprovou ' else ' recusou ' end || new.company_name,
      case when new.status = 'approved' then 'A empresa entrou na Rede de Apoio.' else coalesce(new.review_note, 'Sem motivo informado.') end, 'usuarios', new.reviewed_by);
  end if;
  return new;
end $$;
drop trigger if exists tc_web_notice_admin_apoio on private.tc_web_apoio;
create trigger tc_web_notice_admin_apoio after update of status on private.tc_web_apoio
  for each row execute function private.tc_web_notice_admin_apoio();

-- ---------- V3, C4, AD3, AD5, AD14: conferidos a cada 5 minutos ----------
create or replace function private.tc_web_push_lembretes() returns void
language plpgsql security definer set search_path = '' as $$
declare r record; hoje timestamptz := date_trunc('day', now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo';
  total int; falhas int; a uuid; esperando int;
begin
  -- V3: chamado sem resposta há 5 min, vendedor ao vivo (1 por chamado).
  for r in select q.conversation_id, q.customer_id, q.requested_at, v.user_id vendor_user from private.tc_journey_requests q
           join public.vendors v on v.id = q.vendor_id
           where q.arranged_at is null and q.requested_at between now() - interval '30 minutes' and now() - interval '5 minutes' and v.is_online
             and not exists (select 1 from private.tc_web_messages m where m.conversation_id = q.conversation_id and m.author_id = v.user_id and m.created_at > q.requested_at)
             and not exists (select 1 from private.tc_web_notices n where n.user_id = v.user_id and n.kind = 'call_wait' and n.ref = q.conversation_id and n.created_at > q.requested_at) loop
    perform private.tc_web_notify(r.vendor_user, 'call_wait', private.tc_web_nome(r.customer_id) || ' ainda está esperando', 'Responda para não perder a venda.', 'chamados', r.conversation_id);
  end loop;

  -- C4: pedido combinado há 40 min sem confirmação (1 por pedido; a fila segura no horário silencioso).
  for r in select q.conversation_id, q.customer_id, q.arranged_at, v.name vendor_name from private.tc_journey_requests q
           join public.vendors v on v.id = q.vendor_id
           where q.received_at is null and q.arranged_at between now() - interval '1 day' and now() - interval '40 minutes'
             and not exists (select 1 from private.tc_web_notices n where n.user_id = q.customer_id and n.kind = 'order_check' and n.ref = q.conversation_id and n.created_at > q.arranged_at) loop
    perform private.tc_web_notify(r.customer_id, 'order_check', 'Recebeu seu pedido do ' || coalesce(r.vendor_name, 'vendedor') || '?', 'Confirme para ajudar o vendedor.', 'conversas', r.conversation_id);
  end loop;

  -- AD3: empresas esperando análise há mais de 48 h (1 por dia para cada admin).
  select count(*) into esperando from private.tc_web_apoio where status = 'pending' and updated_at < now() - interval '48 hours';
  if esperando > 0 then
    for a in select id from auth.users where raw_app_meta_data->>'tc_web_role' = 'super_admin'
             and not exists (select 1 from private.tc_web_notices n where n.user_id = auth.users.id and n.kind = 'apoio_wait' and n.created_at >= hoje) loop
      perform private.tc_web_notify(a, 'apoio_wait',
        case when esperando = 1 then '1 empresa esperando há mais de 48 h' else esperando || ' empresas esperando há mais de 48 h' end,
        'Confira em Usuários › Rede de Apoio.', 'usuarios');
    end loop;
  end if;

  -- AD5: falhas de push acima de 20% hoje (com pelo menos 20 tentativas; 1 por dia).
  select count(*), count(*) filter (where status in ('failed','gone')) into total, falhas
    from private.tc_web_push_deliveries where created_at >= hoje and status <> 'queued';
  if total >= 20 and falhas * 5 > total
     and not exists (select 1 from private.tc_web_notices n where n.kind = 'alert' and n.title like 'Push com %' and n.created_at >= hoje) then
    perform private.tc_web_avisa_admins('alert', 'Push com ' || round(100.0 * falhas / total) || '% de falhas hoje', 'Veja em Notificações.', 'notificacoes');
  end if;

  -- AD14: envio parado (há aviso na fila há mais de 15 min com o envio ligado; 1 a cada 6 h).
  if coalesce((select value = 'true'::jsonb from private.tc_web_config where key = 'push_live'), false)
     and not private.tc_web_push_silencio()
     and exists (select 1 from private.tc_web_push_deliveries where status = 'queued' and created_at < now() - interval '15 minutes' and created_at > now() - interval '1 day')
     and not exists (select 1 from private.tc_web_notices n where n.kind = 'alert' and n.title = 'As notificações pararam de sair' and n.created_at > now() - interval '6 hours') then
    perform private.tc_web_avisa_admins('alert', 'As notificações pararam de sair', 'Há avisos na fila há mais de 15 minutos.', 'notificacoes');
  end if;
end $$;

revoke all on function private.tc_web_push_category_for(uuid, text), private.tc_web_push_silencio(), private.tc_web_avisa_admins(text, text, text, text, uuid),
  private.tc_web_nome(uuid), private.tc_web_notice_on_request(), private.tc_web_notice_on_vendor_secret(), private.tc_web_notice_on_route_start(),
  private.tc_web_notice_on_admin_send(), private.tc_web_notice_admin_access(), private.tc_web_notice_admin_apoio(), private.tc_web_push_lembretes()
  from public, anon, authenticated;

select cron.unschedule('tc-push-lembretes') where exists (select 1 from cron.job where jobname = 'tc-push-lembretes');
select cron.schedule('tc-push-lembretes', '*/5 * * * *', 'select private.tc_web_push_lembretes()');
