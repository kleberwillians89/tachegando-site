create table if not exists private.tc_web_vendor_pix (
  vendor_id uuid primary key references public.vendors(id) on delete cascade,
  code text not null check (octet_length(code) between 40 and 512),
  updated_at timestamptz not null default now()
);
alter table private.tc_web_vendor_pix enable row level security;

create or replace function public.app_vendor_pix(p_action text, p_code text default null)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_vendor uuid;
  v_code text;
begin
  select id into v_vendor from public.vendors where user_id = auth.uid() order by id limit 1;
  if v_vendor is null then
    raise exception 'Acesso restrito ao vendedor' using errcode = '42501';
  end if;

  case p_action
    when 'read' then
      select code into v_code from private.tc_web_vendor_pix where vendor_id = v_vendor;
      return v_code;
    when 'save' then
      if p_code is null or octet_length(p_code) not between 40 and 512
        or p_code !~ '^000201.*6304[[:xdigit:]]{4}$' then
        raise exception 'Código Pix inválido' using errcode = '22023';
      end if;
      insert into private.tc_web_vendor_pix(vendor_id, code) values (v_vendor, p_code)
        on conflict (vendor_id) do update set code = excluded.code, updated_at = now();
      return p_code;
    when 'remove' then
      delete from private.tc_web_vendor_pix where vendor_id = v_vendor;
      return null;
    else
      raise exception 'Ação inválida' using errcode = '22023';
  end case;
end $$;

revoke all on function public.app_vendor_pix(text, text) from public, anon;
grant execute on function public.app_vendor_pix(text, text) to authenticated;
