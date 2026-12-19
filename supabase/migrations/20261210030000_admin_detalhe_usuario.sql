-- Super Admin: dados preenchidos no cadastro de uma conta (para ver antes de decidir ou suspender).
-- Só leitura e só para o Super Admin. Mostra o que a pessoa informou ao se cadastrar; não mostra senha, foto nem localização.
create or replace function public.app_admin_user(p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me jsonb := private.tc_web_actor(); result jsonb;
begin
  if me->>'role' is distinct from 'admin' then raise exception 'Acesso restrito ao Super Admin.' using errcode = '42501'; end if;
  select jsonb_build_object(
    'nome', p.full_name,
    'telefone', p.phone,
    'papel', p.signup_role,
    'cadastroEm', (extract(epoch from p.created_at) * 1000)::bigint,
    'negocio', (select jsonb_build_object(
        'nome', v.name, 'categoria', v.category, 'descricao', v.description,
        'transporte', vp.transport,
        'produtos', (select count(*) from public.products pr where pr.vendor_id = v.id))
      from public.vendors v left join public.app_vendor_profiles vp on vp.vendor_id = v.id
      where v.user_id = p.id limit 1),
    'apoio', (select jsonb_build_object('empresa', a.company_name, 'status', a.status)
      from private.tc_web_apoio a where a.user_id = p.id))
  into result
  from public.profiles p where p.id = p_id;
  return result;
end $$;

revoke all on function public.app_admin_user(uuid) from public, anon;
grant execute on function public.app_admin_user(uuid) to authenticated;
