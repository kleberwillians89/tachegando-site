-- Notificação do Super Admin (aba Notificações › Nova notificação) sai a qualquer hora.
-- Antes: o servidor recusava fora de 6h–21h e a fila segurava o push até as 6h.
-- Continuam valendo: 4 envios por dia (somando os admins), teto por pessoa (1/dia e 3/semana) e a escolha "Novidades" de cada pessoa.
-- Aplicada em 31/12/2026 com o ok do dono.

-- 1) O servidor deixa de recusar por horário (só a linha da hora sai de public.app_admin_push_send).
do $$
declare def text;
begin
  def := pg_get_functiondef('public.app_admin_push_send(text,text,text,text)'::regprocedure);
  def := replace(def, E'  if hora < 6 or hora >= 21 then raise exception ''Os admins só enviam entre 6h e 21h.''; end if;\n', '');
  if def like '%Os admins só enviam%' then raise exception 'trecho do horário não encontrado'; end if;
  execute def;
end $$;

-- 2) A fila não segura o aviso do admin no horário silencioso (o resto do silêncio continua igual).
create or replace function private.tc_web_push_transactional(p_kind text) returns boolean
language sql immutable set search_path = '' as $$
  select p_kind in ('call','message','call_wait','arranged','received','route','access','signup','apoio','security','alert','admin')
$$;
