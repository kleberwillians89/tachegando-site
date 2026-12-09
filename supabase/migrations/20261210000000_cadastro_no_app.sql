-- Cadastro dentro do app + Rede de Apoio (empresas com endereço fixo que ajudam vendedores).
-- Tudo aditivo: não altera tc_web_pilot, complete_my_profile nem complete_vendor_onboarding.
--
-- 1. signup_role passa a aceitar 'support'.
-- 2. my_account_profile:
--    * contas sem perfil escolhido (signup_role nulo, sem vendedor) continuam com role 'consumer' (como hoje,
--      para não mudar o app nativo que usa o mesmo banco), mas ganham "onboarding": "pending";
--    * empresas da Rede de Apoio ganham role 'support_pending' | 'support' | 'support_rejected'
--      (tc_web_pilot já recusa qualquer role fora de vendor/consumer nas ações de mapa e conversa).
-- 3. Tabelas private.tc_web_apoio e private.tc_web_apoio_areas, só acessadas por funções.
-- 4. Funções do app: app_onboarding, app_support_*, app_admin_support.

-- 1 ─────────────────────────────────────────────────────────────────────────────
alter table public.profiles drop constraint if exists profiles_signup_role_check;
alter table public.profiles add constraint profiles_signup_role_check
  check (signup_role = any (array['consumer'::text, 'vendor'::text, 'support'::text]));

-- 3 ─────────────────────────────────────────────────────────────────────────────
create table if not exists private.tc_web_apoio_areas (
  slug  text primary key,
  label text not null,
  ordem integer not null default 0,
  ativo boolean not null default true
);
alter table private.tc_web_apoio_areas enable row level security;
-- Lista provisória: o sócio vai mandar a definitiva (é só trocar aqui, sem publicar o app).
insert into private.tc_web_apoio_areas(slug, label, ordem) values
  ('contabilidade', 'Contabilidade', 1),
  ('advocacia', 'Advocacia', 2),
  ('marketing', 'Marketing', 3),
  ('seguros', 'Seguros', 4),
  ('planos-de-saude', 'Planos de saúde', 5),
  ('oficina-mecanica', 'Oficina mecânica', 6)
on conflict (slug) do nothing;

create table if not exists private.tc_web_apoio (
  user_id      uuid primary key references auth.users(id) on delete cascade,
  company_name text not null check (char_length(company_name) between 1 and 160),
  cnpj         text not null unique check (cnpj ~ '^[0-9]{14}$'),
  whatsapp     text not null check (whatsapp ~ '^[0-9]{10,11}$'),
  site         text check (char_length(site) <= 200),
  areas        text[] not null check (cardinality(areas) between 1 and 20),
  cep          text check (cep ~ '^[0-9]{8}$'),
  address      text not null check (char_length(address) between 1 and 240),
  city         text not null check (char_length(city) between 1 and 120),
  uf           text not null check (uf ~ '^[A-Z]{2}$'),
  lat          double precision not null check (lat between -90 and 90),
  lng          double precision not null check (lng between -180 and 180),
  scope        text not null check (scope in ('km','cidade','estado','brasil')),
  radius_km    integer check (radius_km between 1 and 500),
  accepting    boolean not null default true,
  status       text not null default 'pending' check (status in ('pending','approved','rejected')),
  review_note  text check (char_length(review_note) <= 300),
  reviewed_by  uuid,
  reviewed_at  timestamptz,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  check (scope <> 'km' or radius_km is not null)
);
alter table private.tc_web_apoio enable row level security;   -- sem políticas: só funções security definer
revoke all on private.tc_web_apoio, private.tc_web_apoio_areas from anon, authenticated;

-- CNPJ com dígitos verificadores.
create or replace function private.tc_cnpj_ok(p text) returns boolean
language plpgsql immutable set search_path = '' as $$
declare d int[]; w1 int[] := array[5,4,3,2,9,8,7,6,5,4,3,2]; w2 int[] := array[6,5,4,3,2,9,8,7,6,5,4,3,2]; s int; r int; i int;
begin
  if p is null or p !~ '^[0-9]{14}$' or p ~ '^(.)\1{13}$' then return false; end if;
  d := array(select substr(p, g, 1)::int from generate_series(1, 14) g);
  s := 0; for i in 1..12 loop s := s + d[i] * w1[i]; end loop;
  r := s % 11; if (case when r < 2 then 0 else 11 - r end) <> d[13] then return false; end if;
  s := 0; for i in 1..13 loop s := s + d[i] * w2[i]; end loop;
  r := s % 11; return (case when r < 2 then 0 else 11 - r end) = d[14];
end $$;

-- 2 ─────────────────────────────────────────────────────────────────────────────
create or replace function private.my_account_profile() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare actor uuid := private.confirmed_actor(); p public.profiles%rowtype; v public.vendors%rowtype; a_status text;
begin
  select * into p from public.profiles where id = actor;
  if p.id is null then raise exception 'Profile unavailable' using errcode = 'P0001'; end if;
  select * into v from public.vendors where user_id = actor;
  select status into a_status from private.tc_web_apoio where user_id = actor;
  return jsonb_build_object(
    'user_id', actor,
    'role', case
      when v.id is not null then 'vendor'
      when p.signup_role = 'vendor' then 'vendor_incomplete'
      when p.signup_role = 'support' then
        case a_status when 'approved' then 'support' when 'rejected' then 'support_rejected' else 'support_pending' end
      else 'consumer' end,
    'onboarding', case when v.id is null and p.signup_role is null then 'pending' else 'done' end,
    'vendor_id', v.id, 'name', p.full_name, 'business_name', v.name, 'category', v.category);
end $$;

-- 4 ─────────────────────────────────────────────────────────────────────────────
-- Monta e valida os dados da empresa vindos do app.
create or replace function private.tc_apoio_dados(p jsonb) returns private.tc_web_apoio
language plpgsql stable set search_path = '' as $$
declare r private.tc_web_apoio; areas text[];
begin
  r.company_name := btrim(p->>'company_name');
  r.cnpj := regexp_replace(coalesce(p->>'cnpj',''), '[^0-9]', '', 'g');
  r.whatsapp := regexp_replace(coalesce(p->>'whatsapp',''), '[^0-9]', '', 'g');
  if r.whatsapp ~ '^55[0-9]{10,11}$' then r.whatsapp := substr(r.whatsapp, 3); end if;
  r.site := nullif(btrim(coalesce(p->>'site','')), '');
  select array_agg(distinct x) into areas from jsonb_array_elements_text(coalesce(p->'areas','[]'::jsonb)) x;
  r.areas := areas;
  r.cep := nullif(regexp_replace(coalesce(p->>'cep',''), '[^0-9]', '', 'g'), '');
  r.address := btrim(p->>'address');
  r.city := btrim(p->>'city');
  r.uf := upper(btrim(p->>'uf'));
  r.lat := (p->>'lat')::double precision;
  r.lng := (p->>'lng')::double precision;
  r.scope := p->>'scope';
  r.radius_km := case when p->>'scope' = 'km' then (p->>'radius_km')::integer else null end;
  if coalesce(r.company_name,'') = '' or not private.tc_cnpj_ok(r.cnpj) or r.whatsapp !~ '^[0-9]{10,11}$'
     or r.areas is null or exists(select 1 from unnest(r.areas) x where x not in (select slug from private.tc_web_apoio_areas where ativo))
     or coalesce(r.address,'') = '' or coalesce(r.city,'') = '' or coalesce(r.uf,'') !~ '^[A-Z]{2}$'
     or r.lat is null or r.lng is null or r.scope is null or r.scope not in ('km','cidade','estado','brasil')
     or (r.scope = 'km' and r.radius_km is null) then
    raise exception 'Dados da empresa incompletos.' using errcode = '22023';
  end if;
  return r;
end $$;

create or replace function private.tc_apoio_avisa_admins(p_title text, p_body text) returns void
language plpgsql security definer set search_path = '' as $$
declare admin_id uuid;
begin
  for admin_id in select id from auth.users where raw_app_meta_data->>'tc_web_role' = 'super_admin' loop
    perform private.tc_web_notify(admin_id, 'apoio', p_title, p_body, 'usuarios');
  end loop;
end $$;

-- Lista de áreas (qualquer conta logada).
create or replace function public.app_support_areas() returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Login required' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('slug', slug, 'label', label) order by ordem, label)
    from private.tc_web_apoio_areas where ativo), '[]'::jsonb);
end $$;

-- Concluir do cadastro: grava o perfil escolhido numa chamada só.
create or replace function public.app_onboarding(p_kind text, p_data jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare actor uuid := private.confirmed_actor(); cur text; has_vendor boolean; r private.tc_web_apoio;
  prods text[];
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('profile:' || actor::text, 0));
  select signup_role into cur from public.profiles where id = actor;
  has_vendor := exists(select 1 from public.vendors where user_id = actor);
  if p_kind is null or p_kind not in ('consumer','vendor','support') then
    raise exception 'Perfil inválido.' using errcode = '22023'; end if;
  if (has_vendor and p_kind <> 'vendor') or (cur is not null and cur <> p_kind) then
    raise exception 'Essa conta já tem outro perfil.' using errcode = '22023'; end if;

  if p_kind = 'consumer' then
    return private.complete_my_profile('consumer', p_data->>'name', null, null, null);
  end if;

  if p_kind = 'vendor' then
    insert into public.profiles(id, full_name, signup_role) values (actor, left(coalesce(btrim(p_data->>'name'),''),160), 'vendor')
      on conflict (id) do update set signup_role = 'vendor';
    select array(select jsonb_array_elements_text(coalesce(p_data->'products','[]'::jsonb))) into prods;
    return private.complete_vendor_onboarding(p_data->>'name', p_data->>'business_name', p_data->>'category',
      prods, nullif(btrim(coalesce(p_data->>'phone','')), ''));
  end if;

  -- support
  if coalesce(btrim(p_data->>'name'),'') = '' then raise exception 'Falta o seu nome.' using errcode = '22023'; end if;
  r := private.tc_apoio_dados(p_data);
  if exists(select 1 from private.tc_web_apoio where cnpj = r.cnpj and user_id <> actor) then
    raise exception 'Esse CNPJ já está cadastrado.' using errcode = '23505'; end if;
  insert into public.profiles(id, full_name, signup_role) values (actor, left(btrim(p_data->>'name'),160), 'support')
    on conflict (id) do update set full_name = excluded.full_name, signup_role = 'support';
  insert into private.tc_web_apoio(user_id, company_name, cnpj, whatsapp, site, areas, cep, address, city, uf, lat, lng, scope, radius_km)
    values (actor, r.company_name, r.cnpj, r.whatsapp, r.site, r.areas, r.cep, r.address, r.city, r.uf, r.lat, r.lng, r.scope, r.radius_km)
    on conflict (user_id) do nothing;
  perform private.tc_apoio_avisa_admins('Nova empresa na Rede de Apoio', r.company_name || ' pediu para entrar. Confira o CNPJ.');
  return private.my_account_profile();
end $$;

-- A própria empresa: dados e status.
create or replace function public.app_support_status() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare actor uuid := private.confirmed_actor(); a private.tc_web_apoio;
begin
  select * into a from private.tc_web_apoio where user_id = actor;
  if a.user_id is null then return null; end if;
  return jsonb_build_object('company_name', a.company_name, 'cnpj', a.cnpj, 'whatsapp', a.whatsapp, 'site', a.site,
    'areas', to_jsonb(a.areas), 'cep', a.cep, 'address', a.address, 'city', a.city, 'uf', a.uf, 'lat', a.lat, 'lng', a.lng,
    'scope', a.scope, 'radius_km', a.radius_km, 'accepting', a.accepting, 'status', a.status, 'review_note', a.review_note,
    'created_at', (extract(epoch from a.created_at) * 1000)::bigint);
end $$;

-- Editar. Trocar o CNPJ, ou editar depois de recusada, volta para a verificação.
create or replace function public.app_support_save(p_data jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare actor uuid := private.confirmed_actor(); a private.tc_web_apoio; r private.tc_web_apoio; reverifica boolean;
begin
  select * into a from private.tc_web_apoio where user_id = actor for update;
  if a.user_id is null then raise exception 'Empresa não encontrada.' using errcode = 'P0001'; end if;
  r := private.tc_apoio_dados(p_data);
  if exists(select 1 from private.tc_web_apoio where cnpj = r.cnpj and user_id <> actor) then
    raise exception 'Esse CNPJ já está cadastrado.' using errcode = '23505'; end if;
  reverifica := a.status = 'rejected' or (a.status = 'approved' and r.cnpj <> a.cnpj);
  update private.tc_web_apoio set company_name = r.company_name, cnpj = r.cnpj, whatsapp = r.whatsapp, site = r.site,
    areas = r.areas, cep = r.cep, address = r.address, city = r.city, uf = r.uf, lat = r.lat, lng = r.lng,
    scope = r.scope, radius_km = r.radius_km, updated_at = now(),
    status = case when reverifica then 'pending' else status end,
    review_note = case when reverifica then null else review_note end
  where user_id = actor;
  if reverifica then
    perform private.tc_apoio_avisa_admins('Empresa para verificar de novo', r.company_name || ' mudou os dados.');
  end if;
  return public.app_support_status();
end $$;

-- A chave "aceitando novos clientes".
create or replace function public.app_support_accepting(p_on boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare actor uuid := private.confirmed_actor();
begin
  update private.tc_web_apoio set accepting = coalesce(p_on, false), updated_at = now() where user_id = actor;
  if not found then raise exception 'Empresa não encontrada.' using errcode = 'P0001'; end if;
  return public.app_support_status();
end $$;

-- Botão Ajuda do vendedor: empresas aprovadas, com a chave ligada, que atendem onde ele está.
create or replace function public.app_support_nearby(p_area text, p_lat double precision default null,
  p_lng double precision default null, p_city text default null, p_uf text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare actor uuid := private.confirmed_actor();
begin
  if not exists(select 1 from public.vendors where user_id = actor) then
    raise exception 'Só para quem vende.' using errcode = '42501'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', x.user_id, 'company_name', x.company_name, 'whatsapp', x.whatsapp,
      'areas', x.labels, 'city', x.city, 'uf', x.uf, 'scope', x.scope, 'radius_km', x.radius_km,
      'distance_km', round(x.dist::numeric, 1)) order by x.dist nulls last, x.company_name)
    from (
      select a.*, (select array_agg(l.label order by l.ordem) from private.tc_web_apoio_areas l where l.slug = any(a.areas)) labels,
        case when p_lat is null or p_lng is null then null else
          12742 * asin(sqrt(power(sin(radians(a.lat - p_lat) / 2), 2)
            + cos(radians(p_lat)) * cos(radians(a.lat)) * power(sin(radians(a.lng - p_lng) / 2), 2))) end dist
      from private.tc_web_apoio a
      where a.status = 'approved' and a.accepting and p_area = any(a.areas)
    ) x
    where x.scope = 'brasil'
       or (x.scope = 'estado' and upper(x.uf) = upper(coalesce(p_uf,'')))
       or (x.scope = 'cidade' and upper(x.uf) = upper(coalesce(p_uf,'')) and lower(x.city) = lower(btrim(coalesce(p_city,''))))
       or (x.scope = 'km' and x.dist is not null and x.dist <= x.radius_km)
    limit 20), '[]'::jsonb);
end $$;

-- Super Admin: listar, aprovar e recusar.
create or replace function public.app_admin_support(p_action text, p_data jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me jsonb := private.tc_web_actor(); target uuid; nome text;
begin
  if me->>'role' is distinct from 'admin' then raise exception 'Acesso restrito ao Super Admin.' using errcode = '42501'; end if;
  if p_action = 'list' then
    return coalesce((select jsonb_agg(jsonb_build_object('id', a.user_id, 'company_name', a.company_name, 'cnpj', a.cnpj,
      'whatsapp', a.whatsapp, 'site', a.site, 'areas', to_jsonb(a.areas), 'address', a.address, 'city', a.city, 'uf', a.uf,
      'scope', a.scope, 'radius_km', a.radius_km, 'accepting', a.accepting, 'status', a.status, 'review_note', a.review_note,
      'responsible', p.full_name, 'email', u.email, 'created_at', (extract(epoch from a.created_at) * 1000)::bigint)
      order by (a.status = 'pending') desc, a.created_at desc)
      from private.tc_web_apoio a join auth.users u on u.id = a.user_id left join public.profiles p on p.id = a.user_id), '[]'::jsonb);
  end if;
  if p_action in ('approve','reject') then
    target := (p_data->>'id')::uuid;
    update private.tc_web_apoio set status = case when p_action = 'approve' then 'approved' else 'rejected' end,
      review_note = case when p_action = 'reject' then left(nullif(btrim(coalesce(p_data->>'note','')), ''), 300) else null end,
      reviewed_by = (me->>'actor')::uuid, reviewed_at = now(), updated_at = now()
    where user_id = target returning company_name into nome;
    if nome is null then raise exception 'Empresa não encontrada.' using errcode = 'P0001'; end if;
    if p_action = 'approve' then
      perform private.tc_web_notify(target, 'apoio', 'Sua empresa entrou na Rede de Apoio!', 'Os vendedores já podem te encontrar.', 'empresa');
    else
      perform private.tc_web_notify(target, 'apoio', 'Não deu pra aprovar agora', coalesce(nullif(btrim(coalesce(p_data->>'note','')), ''), 'Fale com a gente para entender.'), 'empresa');
    end if;
    return 'true'::jsonb;
  end if;
  raise exception 'Ação inválida.' using errcode = '22023';
end $$;

revoke all on function private.tc_cnpj_ok(text), private.tc_apoio_dados(jsonb), private.tc_apoio_avisa_admins(text,text)
  from public, anon, authenticated;
revoke all on function public.app_support_areas(), public.app_onboarding(text,jsonb), public.app_support_status(),
  public.app_support_save(jsonb), public.app_support_accepting(boolean),
  public.app_support_nearby(text,double precision,double precision,text,text), public.app_admin_support(text,jsonb)
  from public, anon;
grant execute on function public.app_support_areas(), public.app_onboarding(text,jsonb), public.app_support_status(),
  public.app_support_save(jsonb), public.app_support_accepting(boolean),
  public.app_support_nearby(text,double precision,double precision,text,text), public.app_admin_support(text,jsonb)
  to authenticated;
