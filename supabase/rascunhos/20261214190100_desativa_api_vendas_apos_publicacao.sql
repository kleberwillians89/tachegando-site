-- Aplicar separadamente, depois de verificar que os domínios oficiais servem a interface de Jornadas.
-- Encerra novos registros do módulo retirado da interface e preserva seu histórico.
do $$
begin
  if to_regprocedure('public.app_vendor_sales(text,jsonb)') is not null then
    revoke execute on function public.app_vendor_sales(text,jsonb) from public, anon, authenticated;
  end if;
end $$;
