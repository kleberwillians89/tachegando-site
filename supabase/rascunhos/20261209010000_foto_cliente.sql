-- Foto de perfil do cliente (RASCUNHO: só aplicar com o ok explícito).
-- Mesmo padrão de app_vendor_profiles: tabela sem acesso direto, leitura e gravação só por funções.
create table if not exists public.app_consumer_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  avatar bytea,
  avatar_revision timestamptz
);
alter table public.app_consumer_profiles enable row level security;
-- Sem políticas: ninguém lê ou grava direto; só as funções abaixo (security definer).
revoke all on public.app_consumer_profiles from anon, authenticated;

create or replace function public.app_save_consumer_photo(p_photo text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Login required' using errcode = '42501'; end if;
  if length(p_photo) > 262144 then raise exception 'Photo too large' using errcode = '22023'; end if;
  insert into public.app_consumer_profiles(user_id, avatar, avatar_revision)
  values (auth.uid(), case when p_photo is not null then decode(p_photo, 'base64') end, statement_timestamp())
  on conflict (user_id) do update set avatar = excluded.avatar, avatar_revision = excluded.avatar_revision;
end $$;

create or replace function public.app_get_consumer_photo()
returns text language sql stable security definer set search_path = '' as $$
  select encode(avatar, 'base64') from public.app_consumer_profiles where user_id = auth.uid()
$$;

revoke all on function public.app_save_consumer_photo(text), public.app_get_consumer_photo() from public, anon;
grant execute on function public.app_save_consumer_photo(text), public.app_get_consumer_photo() to authenticated;
