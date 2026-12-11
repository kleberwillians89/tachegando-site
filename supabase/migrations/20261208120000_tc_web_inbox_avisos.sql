-- Tá Chegando web: caixa de conversas (prévia, hora, não lidas), histórico com horário,
-- nome editável e avisos do sino. Aditivo: não altera tc_web_pilot nem tabelas existentes.
-- Tudo em private.*; o app só chega nisso pelas funções public.tc_web_* abaixo.

create table if not exists private.tc_web_reads (
  conversation_id uuid not null references private.tc_web_conversations(id) on delete cascade,
  user_id uuid not null,
  read_at timestamptz not null default now(),
  primary key (conversation_id, user_id)
);

create table if not exists private.tc_web_notices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null,
  title text not null check (char_length(title) between 1 and 120),
  body text not null default '' check (char_length(body) <= 200),
  go text not null default 'mapa',
  ref uuid,
  created_at timestamptz not null default now(),
  read_at timestamptz
);
create index if not exists tc_web_notices_user_idx on private.tc_web_notices (user_id, created_at desc);
create index if not exists tc_web_messages_conv_idx on private.tc_web_messages (conversation_id, created_at desc);

alter table private.tc_web_reads enable row level security;
alter table private.tc_web_notices enable row level security;
revoke all on private.tc_web_reads, private.tc_web_notices from anon, authenticated;

-- Quem está chamando: mesma validação do tc_web_pilot (conta confirmada, sessão válida, sem suspensão).
create or replace function private.tc_web_actor()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := private.confirmed_actor();
  sid uuid := nullif(auth.jwt()->>'session_id','')::uuid;
  profile jsonb;
  account_role text;
begin
  if actor is null or sid is null then raise exception 'Entre novamente.' using errcode='42501'; end if;
  if exists(select 1 from private.tc_web_access a where a.user_id=actor and
    (a.suspended or not exists(select 1 from auth.sessions s where s.id=sid and s.user_id=actor and s.created_at>a.changed_at))
  ) then raise exception 'Acesso suspenso ou sessão encerrada.' using errcode='42501'; end if;
  profile := public.get_my_account_profile();
  select case when u.raw_app_meta_data->>'tc_web_role'='super_admin' then 'admin' else profile->>'role' end
    into account_role from auth.users u where u.id=actor;
  return jsonb_build_object('actor',actor,'role',account_role,'vendor_id',profile->'vendor_id');
end $$;
revoke all on function private.tc_web_actor() from public, anon, authenticated;

-- Caixa de conversas do usuário (vendedor ou cliente).
create or replace function public.tc_web_inbox()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  me jsonb := private.tc_web_actor();
  actor uuid := (me->>'actor')::uuid;
  account_role text := me->>'role';
  own_vendor uuid := nullif(me->>'vendor_id','')::uuid;
  result jsonb;
begin
  if account_role not in ('vendor','consumer') then
    raise exception 'Conclua seu cadastro para acessar o painel.' using errcode='42501';
  end if;
  select coalesce(jsonb_agg(x.row order by x.upd desc, x.cid), '[]'::jsonb) into result from (
    select c.updated_at upd, c.id cid, jsonb_build_object(
      'id', c.id,
      'updated', c.updated_at,
      'vendorId', c.vendor_id,
      'peerId', case when account_role='vendor' then c.consumer_id else v.user_id end,
      'name', case when account_role='vendor' then coalesce(p.full_name,'Cliente') else v.name end,
      'hasPhoto', account_role='consumer' and ap.avatar is not null,
      'avatarRevision', case when account_role='consumer' then ap.avatar_revision end,
      'last', case when lm.id is null then null else jsonb_build_object(
        'text', lm.body, 'kind', lm.kind, 'own', lm.author_id=actor, 'at', lm.created_at) end,
      'unread', (select count(*) from private.tc_web_messages q
        where q.conversation_id=c.id and q.author_id<>actor and q.created_at>coalesce(r.read_at,'-infinity'::timestamptz))
    ) row
    from private.tc_web_conversations c
    join public.vendors v on v.id=c.vendor_id
    left join public.profiles p on p.id=c.consumer_id
    left join public.app_vendor_profiles ap on ap.vendor_id=c.vendor_id
    left join private.tc_web_access a on a.user_id=v.user_id
    left join private.tc_web_reads r on r.conversation_id=c.id and r.user_id=actor
    left join lateral (select m.* from private.tc_web_messages m where m.conversation_id=c.id
      order by m.created_at desc, m.id desc limit 1) lm on true
    where ((account_role='vendor' and c.vendor_id=own_vendor) or (account_role='consumer' and c.consumer_id=actor))
      and not coalesce(a.suspended,false)
    order by c.updated_at desc, c.id limit 100
  ) x;
  return result;
end $$;

-- Histórico de uma conversa, com horário, e a posição compartilhada (se ainda válida).
create or replace function public.tc_web_thread(p_chat uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  me jsonb := private.tc_web_actor();
  actor uuid := (me->>'actor')::uuid;
  account_role text := me->>'role';
  own_vendor uuid := nullif(me->>'vendor_id','')::uuid;
  c private.tc_web_conversations%rowtype;
  msgs jsonb;
begin
  select k.* into c from private.tc_web_conversations k
    join public.vendors v on v.id=k.vendor_id
    left join private.tc_web_access a on a.user_id=v.user_id
    where k.id=p_chat and not coalesce(a.suspended,false)
      and ((account_role='vendor' and k.vendor_id=own_vendor) or (account_role='consumer' and k.consumer_id=actor));
  if c.id is null then raise exception 'Conversa indisponível.' using errcode='42501'; end if;
  select coalesce(jsonb_agg(m.row order by m.created_at, m.id), '[]'::jsonb) into msgs from (
    select q.created_at, q.id, jsonb_build_object('id',q.id,'own',q.author_id=actor,'kind',q.kind,'text',q.body,'at',q.created_at) row
    from private.tc_web_messages q where q.conversation_id=c.id order by q.created_at desc, q.id desc limit 200
  ) m;
  return jsonb_build_object('messages', msgs,
    'position', case when c.expires_at>now() then jsonb_build_array(c.latitude, c.longitude) end);
end $$;

create or replace function public.tc_web_mark_read(p_chat uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  me jsonb := private.tc_web_actor();
  actor uuid := (me->>'actor')::uuid;
begin
  if not exists(select 1 from private.tc_web_conversations c left join public.vendors v on v.id=c.vendor_id
      where c.id=p_chat and (c.consumer_id=actor or v.user_id=actor)) then
    raise exception 'Conversa indisponível.' using errcode='42501';
  end if;
  insert into private.tc_web_reads(conversation_id,user_id,read_at) values(p_chat,actor,now())
    on conflict(conversation_id,user_id) do update set read_at=excluded.read_at;
  update private.tc_web_notices set read_at=now() where user_id=actor and ref=p_chat and read_at is null;
end $$;

-- Nome exibido: nome do negócio para o vendedor, nome da pessoa para o cliente.
create or replace function public.tc_web_save_name(p_name text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  me jsonb := private.tc_web_actor();
  actor uuid := (me->>'actor')::uuid;
  clean text := btrim(coalesce(p_name,''));
begin
  if char_length(clean) not between 1 and 60 then raise exception 'Informe um nome de até 60 caracteres.' using errcode='22023'; end if;
  if me->>'role'='vendor' then update public.vendors set name=clean where user_id=actor;
  elsif me->>'role'='consumer' then update public.profiles set full_name=clean where id=actor;
  else raise exception 'Ação indisponível para este perfil.' using errcode='42501'; end if;
end $$;

-- Avisos do sino: 'list' devolve os 30 mais recentes; 'read' marca como lidos (todos ou os ids dados).
create or replace function public.tc_web_notices(p_action text default 'list', p_ids uuid[] default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  me jsonb := private.tc_web_actor();
  actor uuid := (me->>'actor')::uuid;
  result jsonb;
begin
  if p_action='read' then
    update private.tc_web_notices set read_at=now()
      where user_id=actor and read_at is null and (p_ids is null or id=any(p_ids));
    return 'null'::jsonb;
  elsif p_action<>'list' then
    raise exception 'Operação indisponível.' using errcode='22023';
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('id',n.id,'kind',n.kind,'title',n.title,'text',n.body,
    'go',n.go,'at',n.created_at,'read',n.read_at is not null) order by n.created_at desc),'[]'::jsonb) into result
  from (select * from private.tc_web_notices where user_id=actor order by created_at desc limit 30) n;
  return result;
end $$;

-- ---------- avisos gerados pelos eventos reais ----------
create or replace function private.tc_web_notify(p_user uuid, p_kind text, p_title text, p_body text, p_go text, p_ref uuid default null)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_user is null then return; end if;
  -- Mensagens da mesma conversa ainda não lidas viram um só aviso (o mais recente).
  if p_kind='message' and p_ref is not null then
    update private.tc_web_notices set title=p_title, body=left(p_body,200), created_at=now()
      where user_id=p_user and ref=p_ref and kind='message' and read_at is null;
    if found then return; end if;
  end if;
  insert into private.tc_web_notices(user_id,kind,title,body,go,ref) values(p_user,p_kind,left(p_title,120),left(coalesce(p_body,''),200),p_go,p_ref);
end $$;
revoke all on function private.tc_web_notify(uuid,text,text,text,text,uuid) from public, anon, authenticated;

create or replace function private.tc_web_notice_on_message()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  c private.tc_web_conversations%rowtype;
  vendor_user uuid; vendor_name text; consumer_name text;
begin
  select * into c from private.tc_web_conversations where id=new.conversation_id;
  select v.user_id, v.name into vendor_user, vendor_name from public.vendors v where v.id=c.vendor_id;
  select coalesce(p.full_name,'Cliente') into consumer_name from public.profiles p where p.id=c.consumer_id;
  if new.author_id=c.consumer_id then
    if new.kind='call' then
      perform private.tc_web_notify(vendor_user,'call','Novo chamado de '||consumer_name,'Pediu para você passar.','chamados',c.id);
    else
      perform private.tc_web_notify(vendor_user,'message',consumer_name||' enviou uma mensagem',new.body,'chamados',c.id);
    end if;
  else
    perform private.tc_web_notify(c.consumer_id,'message',
      case when new.kind='on-way' then vendor_name||' está a caminho' else vendor_name||' respondeu' end, new.body,'conversas',c.id);
  end if;
  return new;
end $$;
drop trigger if exists tc_web_notice_on_message on private.tc_web_messages;
create trigger tc_web_notice_on_message after insert on private.tc_web_messages
  for each row execute function private.tc_web_notice_on_message();

create or replace function private.tc_web_notice_on_vendor()
returns trigger language plpgsql security definer set search_path = '' as $$
declare admin_id uuid;
begin
  for admin_id in select u.id from auth.users u where u.raw_app_meta_data->>'tc_web_role'='super_admin' loop
    perform private.tc_web_notify(admin_id,'signup','Novo cadastro de vendedor',new.name||' acabou de se cadastrar.','usuarios');
  end loop;
  return new;
end $$;
drop trigger if exists tc_web_notice_on_vendor on public.vendors;
create trigger tc_web_notice_on_vendor after insert on public.vendors
  for each row execute function private.tc_web_notice_on_vendor();

create or replace function private.tc_web_notice_on_access()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op='INSERT' or new.suspended is distinct from old.suspended then
    if new.suspended then
      perform private.tc_web_notify(new.user_id,'access','Acesso suspenso',coalesce(nullif(new.reason,''),'Fale com o suporte.'),'perfil');
    elsif tg_op='UPDATE' then
      perform private.tc_web_notify(new.user_id,'access','Acesso reativado','Você já pode usar o app normalmente.','mapa');
    end if;
  end if;
  return new;
end $$;
drop trigger if exists tc_web_notice_on_access on private.tc_web_access;
create trigger tc_web_notice_on_access after insert or update on private.tc_web_access
  for each row execute function private.tc_web_notice_on_access();

revoke all on function public.tc_web_inbox(), public.tc_web_thread(uuid), public.tc_web_mark_read(uuid),
  public.tc_web_save_name(text), public.tc_web_notices(text,uuid[]) from public, anon;
grant execute on function public.tc_web_inbox(), public.tc_web_thread(uuid), public.tc_web_mark_read(uuid),
  public.tc_web_save_name(text), public.tc_web_notices(text,uuid[]) to authenticated;
