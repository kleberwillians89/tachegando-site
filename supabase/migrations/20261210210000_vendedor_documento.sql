create table if not exists private.tc_web_vendor_document (
  vendor_id uuid primary key references public.vendors(id) on delete cascade,
  person_type text not null,
  document text not null,
  constraint tc_web_vendor_document_format check (
    (person_type = 'pf' and document ~ '^[0-9]{11}$')
    or (person_type = 'pj' and document ~ '^[A-Z0-9]{12}[0-9]{2}$')
  )
);

alter table private.tc_web_vendor_document enable row level security;
revoke all on private.tc_web_vendor_document from public, anon, authenticated;

create or replace function public.app_vendor_registration(p_data jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := private.confirmed_actor();
  person text := p_data->>'person_type';
  doc text := p_data->>'document';
  result jsonb;
  vendor uuid;
  n integer;
  i integer;
  total integer;
  rest integer;
begin
  if person is null or person not in ('pf', 'pj') or doc is null
    or (person = 'pf' and doc !~ '^[0-9]{11}$')
    or (person = 'pj' and doc !~ '^[A-Z0-9]{12}[0-9]{2}$')
    or doc ~ '^([0-9])\1+$' then
    raise exception 'CPF ou CNPJ inválido.' using errcode = '22023';
  end if;

  for n in (length(doc) - 2)..(length(doc) - 1) loop
    total := 0;
    for i in 1..n loop
      total := total + (ascii(substr(doc, i, 1)) - 48) *
        case when person = 'pf' then n + 2 - i else (n - i) % 8 + 2 end;
    end loop;
    rest := total % 11;
    if substr(doc, n + 1, 1)::integer <> (case when rest < 2 then 0 else 11 - rest end) then
      raise exception 'CPF ou CNPJ inválido.' using errcode = '22023';
    end if;
  end loop;

  result := public.app_onboarding('vendor', p_data - 'document' - 'person_type');
  select id into strict vendor from public.vendors where user_id = actor;
  insert into private.tc_web_vendor_document(vendor_id, person_type, document)
    values (vendor, person, doc)
    on conflict (vendor_id) do nothing;
  return result;
end $$;

revoke all on function public.app_vendor_registration(jsonb) from public, anon, authenticated;
grant execute on function public.app_vendor_registration(jsonb) to authenticated;
