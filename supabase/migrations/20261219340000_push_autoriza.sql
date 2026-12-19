-- O segredo do envio de push passa a viver só no Vault (push_function_secret) e é conferido por esta função.
-- A Edge Function push-enviar chama app_push_autoriza com o Bearer recebido; não usa mais PUSH_SECRET. APLICADA em 19/12/2026 (segredo girado no mesmo dia).
create or replace function public.app_push_autoriza(p_secret text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(length(p_secret) >= 32 and exists (
    select 1 from vault.decrypted_secrets s where s.name = 'push_function_secret' and s.decrypted_secret = p_secret), false)
$$;
revoke all on function public.app_push_autoriza(text) from public, anon, authenticated;
grant execute on function public.app_push_autoriza(text) to service_role;
