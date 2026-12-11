create table if not exists private.tc_web_apoio_responsavel (
  user_id uuid primary key references private.tc_web_apoio(user_id) on delete cascade,
  cpf text not null check (cpf ~ '^[0-9]{11}$')
);

alter table private.tc_web_apoio_responsavel enable row level security;
revoke all on private.tc_web_apoio_responsavel from public, anon, authenticated;

alter table private.tc_web_apoio alter column cnpj drop not null;

create or replace function private.tc_apoio_dados(p jsonb) returns private.tc_web_apoio
language plpgsql stable set search_path = '' as $$
declare r private.tc_web_apoio; areas text[];
begin
  r.company_name := btrim(p->>'company_name');
  r.cnpj := nullif(regexp_replace(coalesce(p->>'cnpj',''), '[^0-9]', '', 'g'), '');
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
  if coalesce(r.company_name,'') = '' or (r.cnpj is not null and not private.tc_cnpj_ok(r.cnpj)) or r.whatsapp !~ '^[0-9]{10,11}$'
     or r.areas is null or exists(select 1 from unnest(r.areas) x where x not in (select slug from private.tc_web_apoio_areas where ativo))
     or coalesce(r.address,'') = '' or coalesce(r.city,'') = '' or coalesce(r.uf,'') !~ '^[A-Z]{2}$'
     or r.lat is null or r.lng is null or r.scope is null or r.scope not in ('km','cidade','estado','brasil')
     or (r.scope = 'km' and r.radius_km is null) then
    raise exception 'Dados da empresa incompletos.' using errcode = '22023';
  end if;
  return r;
end $$;

create or replace function public.app_onboarding(p_kind text, p_data jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare actor uuid := private.confirmed_actor(); cur text; has_vendor boolean; r private.tc_web_apoio;
  prods text[];
  cpf_value text := nullif(p_data->>'responsible_cpf', '');
  n integer;
  i integer;
  total integer;
  rest integer;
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
  if (r.cnpj is null) = (cpf_value is null) then
    raise exception 'Informe CPF ou CNPJ.' using errcode = '22023';
  end if;
  if cpf_value is not null then
    if cpf_value is null or cpf_value !~ '^[0-9]{11}$' or cpf_value ~ '^([0-9])\1+$' then
      raise exception 'CPF do responsável inválido.' using errcode = '22023';
    end if;
  
    for n in 9..10 loop
      total := 0;
      for i in 1..n loop
        total := total + substr(cpf_value, i, 1)::integer * (n + 2 - i);
      end loop;
      rest := total % 11;
      if substr(cpf_value, n + 1, 1)::integer <> (case when rest < 2 then 0 else 11 - rest end) then
        raise exception 'CPF do responsável inválido.' using errcode = '22023';
      end if;
    end loop;
  end if;
  if exists(select 1 from private.tc_web_apoio where cnpj = r.cnpj and user_id <> actor) then
    raise exception 'Esse CNPJ já está cadastrado.' using errcode = '23505'; end if;
  insert into public.profiles(id, full_name, signup_role) values (actor, left(btrim(p_data->>'name'),160), 'support')
    on conflict (id) do update set full_name = excluded.full_name, signup_role = 'support';
  insert into private.tc_web_apoio(user_id, company_name, cnpj, whatsapp, site, areas, cep, address, city, uf, lat, lng, scope, radius_km)
    values (actor, r.company_name, r.cnpj, r.whatsapp, r.site, r.areas, r.cep, r.address, r.city, r.uf, r.lat, r.lng, r.scope, r.radius_km)
    on conflict (user_id) do nothing;
  if cpf_value is not null and exists(select 1 from private.tc_web_apoio where user_id = actor and cnpj is null) then
    insert into private.tc_web_apoio_responsavel(user_id, cpf) values (actor, cpf_value)
      on conflict (user_id) do nothing;
  end if;
  perform private.tc_apoio_avisa_admins('Novo cadastro na Rede de Apoio', r.company_name || ' pediu para entrar. Confira o documento.');
  return private.my_account_profile();
end $$;

create or replace function public.app_support_save(p_data jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare actor uuid := private.confirmed_actor(); a private.tc_web_apoio; r private.tc_web_apoio; reverifica boolean;
begin
  select * into a from private.tc_web_apoio where user_id = actor for update;
  if a.user_id is null then raise exception 'Empresa não encontrada.' using errcode = 'P0001'; end if;
  r := private.tc_apoio_dados(p_data);
  if (a.cnpj is null) <> (r.cnpj is null) then
    raise exception 'Mantenha o tipo de documento do cadastro.' using errcode = '22023';
  end if;
  if exists(select 1 from private.tc_web_apoio where cnpj = r.cnpj and user_id <> actor) then
    raise exception 'Esse CNPJ já está cadastrado.' using errcode = '23505'; end if;
  reverifica := a.status = 'rejected' or (a.status = 'approved' and r.cnpj is distinct from a.cnpj);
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

create or replace function public.app_support_registration(p_data jsonb)
returns jsonb language sql security definer set search_path = '' as $$
  select public.app_onboarding('support', p_data)
$$;

revoke all on function public.app_support_registration(jsonb) from public, anon, authenticated;
grant execute on function public.app_support_registration(jsonb) to authenticated;
