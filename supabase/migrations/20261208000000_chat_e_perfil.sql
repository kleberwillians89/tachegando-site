-- RASCUNHO, NÃO APLICADO. Conversas entre cliente e vendedor, histórico de chamados e perfil editável do vendedor.
-- Conferir contra o banco ao vivo (funções app_get_map_markers / app_get_map_avatar) antes de aplicar.

alter table public.vendors
    add column if not exists avatar_path text,
    add column if not exists avatar_revision integer not null default 0;

create table if not exists public.conversations (
    id uuid primary key default gen_random_uuid(),
    vendor_id uuid not null references public.vendors(id) on delete cascade,
    client_id uuid not null references auth.users(id) on delete cascade,
    created_at timestamptz not null default now(),
    last_message_at timestamptz,
    vendor_read_at timestamptz not null default 'epoch',
    client_read_at timestamptz not null default 'epoch',
    unique (vendor_id, client_id)
);

create table if not exists public.messages (
    id uuid primary key default gen_random_uuid(),
    conversation_id uuid not null references public.conversations(id) on delete cascade,
    author_role text not null check (author_role in ('vendor', 'consumer')),
    kind text not null check (kind in ('call', 'on-way', 'text')),
    body text not null check (char_length(body) between 1 and 280),
    request_id uuid references public.messages(id),
    created_at timestamptz not null default now()
);
create index if not exists messages_conversation_idx on public.messages (conversation_id, created_at);

alter table public.conversations enable row level security;
alter table public.messages enable row level security;

create policy conversations_participants on public.conversations for select
    using (client_id = auth.uid() or vendor_id in (select id from public.vendors where owner_id = auth.uid()));
create policy messages_participants on public.messages for select
    using (conversation_id in (select id from public.conversations));

-- Escrita só por funções (security definer): valida papel, tamanho e quem pode enviar cada tipo.
create or replace function public.app_open_conversation(p_vendor_id uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
    insert into conversations (vendor_id, client_id) values (p_vendor_id, auth.uid())
    on conflict (vendor_id, client_id) do update set vendor_id = excluded.vendor_id
    returning id into v_id;
    return v_id;
end $$;

create or replace function public.app_send_message(p_conversation_id uuid, p_kind text, p_body text, p_request_id uuid default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_role text; v_id uuid;
begin
    select case when c.client_id = auth.uid() then 'consumer'
                when c.vendor_id in (select id from vendors where owner_id = auth.uid()) then 'vendor' end
      into v_role from conversations c where c.id = p_conversation_id;
    if v_role is null then raise exception 'Conversa não encontrada.'; end if;
    if p_kind = 'call' and v_role <> 'consumer' then raise exception 'Só o cliente chama.'; end if;
    if p_kind = 'on-way' and v_role <> 'vendor' then raise exception 'Só o vendedor avisa que está chegando.'; end if;
    insert into messages (conversation_id, author_role, kind, body, request_id)
    values (p_conversation_id, v_role, p_kind, p_body, p_request_id) returning id into v_id;
    update conversations set last_message_at = now(),
        vendor_read_at = case when v_role = 'vendor' then now() else vendor_read_at end,
        client_read_at = case when v_role = 'consumer' then now() else client_read_at end
    where id = p_conversation_id;
    return v_id;
end $$;

create or replace function public.app_mark_conversation_read(p_conversation_id uuid) returns void
language sql security definer set search_path = public as $$
    update conversations set
        client_read_at = case when client_id = auth.uid() then now() else client_read_at end,
        vendor_read_at = case when vendor_id in (select id from vendors where owner_id = auth.uid()) then now() else vendor_read_at end
    where id = p_conversation_id;
$$;

-- Perfil do vendedor (nome e foto). A foto vai para o bucket 'vendor-avatars'.
create or replace function public.app_update_my_vendor_profile(p_name text, p_avatar_path text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
    if char_length(trim(p_name)) not between 1 and 60 then raise exception 'Informe um nome com até 60 caracteres.'; end if;
    update vendors set name = trim(p_name),
        avatar_path = coalesce(p_avatar_path, avatar_path),
        avatar_revision = avatar_revision + case when p_avatar_path is not null then 1 else 0 end
    where owner_id = auth.uid();
end $$;

insert into storage.buckets (id, name, public) values ('vendor-avatars', 'vendor-avatars', true) on conflict do nothing;

alter publication supabase_realtime add table public.messages;
