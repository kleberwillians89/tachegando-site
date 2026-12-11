-- Funis do cadastro para o painel dos sócios (somente Super Admin lê). Só adiciona uma função de leitura.
-- Conta cada pessoa que criou a conta dentro da janela (7, 30, 90 e 180 dias) e quantas chegaram a cada passo.
--   Vendedor: conta criada -> cadastro concluído (negócio criado) -> primeiro dia ao vivo
--   Cliente:  conta criada -> primeiro chamado
-- Usa só o histórico que já existe (tc_web_events): cadastros e negócios criados têm passado; ao vivo e chamados contam a partir da migração do painel.

create or replace function public.app_admin_funnels(p_to date default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me jsonb := private.tc_web_actor(); result jsonb;
begin
  if me->>'role' is distinct from 'admin' then raise exception 'Acesso restrito ao Super Admin.' using errcode = '42501'; end if;
  p_to := least(coalesce(p_to, current_date), current_date);
  with s as (
    select e.user_id, (e.at at time zone 'America/Sao_Paulo')::date as dia, (e.meta->>'signup_role' = 'vendor') as vendedor
    from private.tc_web_events e where e.kind = 'signup' and e.user_id is not null),
  u as (
    select s.*,
      exists (select 1 from private.tc_web_events x where x.user_id = s.user_id and x.kind = 'vendor_created') as cadastrou,
      exists (select 1 from private.tc_web_events x where x.user_id = s.user_id and x.kind = 'live_start') as ao_vivo,
      exists (select 1 from private.tc_web_events x where x.user_id = s.user_id and x.kind = 'call') as chamou
    from s),
  j as (select unnest(array[7, 30, 90, 180]) as w)
  select jsonb_object_agg(q.w::text, q.r) into result from (
    select j.w, jsonb_build_object(
      'vendedor', jsonb_build_array(
        count(*) filter (where u.vendedor),
        count(*) filter (where u.vendedor and u.cadastrou),
        count(*) filter (where u.vendedor and u.cadastrou and u.ao_vivo)),
      'cliente', jsonb_build_array(
        count(*) filter (where not u.vendedor),
        count(*) filter (where not u.vendedor and u.chamou))) as r
    from j left join u on u.dia > p_to - j.w and u.dia <= p_to
    group by j.w) q;
  return result;
end $$;

revoke all on function public.app_admin_funnels(date) from public, anon;
grant execute on function public.app_admin_funnels(date) to authenticated;
