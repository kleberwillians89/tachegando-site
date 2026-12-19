-- Corrige V5 (Pix/documento alterado): a função única referenciava colunas da outra tabela. APLICADA em 19/12/2026.
create or replace function private.tc_web_notice_on_vendor_pix() returns trigger
language plpgsql security definer set search_path = '' as $$
declare vendor_user uuid;
begin
  if new.code is distinct from old.code then
    select user_id into vendor_user from public.vendors where id = new.vendor_id;
    perform private.tc_web_notify(vendor_user, 'security', 'Sua chave Pix foi alterada', 'Não foi você? Fale com o suporte.', 'perfil');
  end if;
  return new;
end $$;

create or replace function private.tc_web_notice_on_vendor_document() returns trigger
language plpgsql security definer set search_path = '' as $$
declare vendor_user uuid;
begin
  if new.document is distinct from old.document or new.person_type is distinct from old.person_type then
    select user_id into vendor_user from public.vendors where id = new.vendor_id;
    perform private.tc_web_notify(vendor_user, 'security', 'Seu CPF/CNPJ foi alterado', 'Não foi você? Fale com o suporte.', 'perfil');
  end if;
  return new;
end $$;

drop trigger if exists tc_web_notice_on_pix on private.tc_web_vendor_pix;
create trigger tc_web_notice_on_pix after update on private.tc_web_vendor_pix
  for each row execute function private.tc_web_notice_on_vendor_pix();
drop trigger if exists tc_web_notice_on_document on private.tc_web_vendor_document;
create trigger tc_web_notice_on_document after update on private.tc_web_vendor_document
  for each row execute function private.tc_web_notice_on_vendor_document();
drop function if exists private.tc_web_notice_on_vendor_secret();
revoke all on function private.tc_web_notice_on_vendor_pix(), private.tc_web_notice_on_vendor_document() from public, anon, authenticated;
