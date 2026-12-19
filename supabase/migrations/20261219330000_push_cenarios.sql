-- "Por cenário" com dados reais e interruptor por regra (só Super Admin). APLICADA em 19/12/2026.
create or replace function private.tc_web_push_cenarios(p_de timestamptz) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', upper(c.id), 'nome', c.nome, 'para', c.para, 'quando', c.quando,
    'enviadas', (select count(*) from private.tc_web_lifecycle_sent s where s.rule = c.id and s.sent_at >= p_de),
    'abertas', coalesce((select round(100.0 * count(*) filter (where d.status = 'opened') / nullif(count(*), 0))
                         from private.tc_web_push_deliveries d where d.kind = c.kind and d.status in ('sent','opened') and d.sent_at >= p_de), 0),
    'resultado', null,
    'ligado', coalesce((select r.enabled from private.tc_web_push_rules r where r.id = c.id), true)
  ) order by c.ordem), '[]'::jsonb)
  from (values
    (1, 'lv1', 'life_lv1', 'Cadastro de vendedor não terminado', 'Vendedor', '2 h e 24 h'),
    (2, 'lv2', 'life_lv2', 'Cadastro pronto, nenhum produto', 'Vendedor', '24 h e 72 h'),
    (3, 'lv3', 'life_lv3', 'Tem produto, nunca ficou ao vivo', 'Vendedor', '24 h, 3 e 7 dias'),
    (4, 'lv5', 'life_lv5', 'Ficou ao vivo e sumiu', 'Vendedor', '7 e 14 dias'),
    (5, 'lv6', 'life_lv6', 'Primeiro chamado', 'Vendedor', 'Na hora'),
    (6, 'lv7', 'life_lv7', 'Resumo da semana', 'Vendedor', 'Segunda 9h'),
    (7, 'lc3', 'life_lc3', 'Cliente inativo', 'Cliente', '14 e 30 dias'),
    (8, 'lr1', 'life_lr1', 'Cadastro recusado e não corrigido', 'Rede de Apoio', '3 dias'),
    (9, 'ad4', 'admin_resumo', 'Resumo do dia', 'Admin', 'Todo dia 8h'),
    (10, 'ad8', 'admin_semana', 'Resumo da semana', 'Admin', 'Segunda 9h'),
    (11, 'ad9', 'admin_resumo', 'Marco da rede', 'Admin', 'Na hora'),
    (12, 'ad15', 'alert', 'Muitos cadastros recusados', 'Admin', '1 por dia')
  ) as c(ordem, id, kind, nome, para, quando)
$$;

create or replace function public.app_admin_push_rule(p_id text, p_enabled boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if (private.tc_web_actor())->>'role' is distinct from 'admin' then raise exception 'Acesso restrito ao Super Admin.' using errcode = '42501'; end if;
  update private.tc_web_push_rules set enabled = coalesce(p_enabled, true), updated_by = auth.uid(), updated_at = now() where id = lower(p_id);
  if not found then raise exception 'Regra desconhecida.' using errcode = '22023'; end if;
end $$;
revoke all on function public.app_admin_push_rule(text, boolean) from public, anon;
grant execute on function public.app_admin_push_rule(text, boolean) to authenticated;

do $$
declare def text;
begin
  def := pg_get_functiondef('public.app_admin_push_overview(int)'::regprocedure);
  def := replace(def, '''cenarios'', ''[]''::jsonb', '''cenarios'', private.tc_web_push_cenarios(de)');
  execute def;
end $$;
