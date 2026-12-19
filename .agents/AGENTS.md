# Tá Chegando: guia para quem (ou qual IA) mexe neste repositório

## Regras que valem sempre
- **Cobrança / Mercado Pago: sempre peça confirmação ao dono antes de qualquer passo que toque nisso.** Isso vale quando o assunto aparecer na conversa e quando formos conectar de verdade. Detalhes na seção "Assinatura" abaixo.
- **Banco (Supabase do Tá Chegando, projeto `vhnkezwjknwpddqhlnfk`):** mostre o SQL e espere o ok explícito antes de aplicar. Nunca mexa no projeto da Lution.
- `novo/` (`novo/app`, `novo/homologacao`, `novo/carregamento.css`) é saída do `bash build-web.sh`. Nunca commitar.
- **Cadastro e login ficam dentro do app** (`app-entrar.js`, `app-onboarding.js`, `app-tour.js`, `app-apoio.js`); `/cadastro` e `/entrar` do site só redirecionam para `/app/`. A migração `20261210000000_cadastro_no_app.sql` (Rede de Apoio e `app_onboarding`) só se aplica com o ok do dono.
- **Confirmação de e-mail e troca de senha são por código de 6 números digitado no app** (`verifyOtp` em `app-entrar.js`), nunca por link: o link abre o navegador e o app instalado não fica sabendo. Os modelos de e-mail do Supabase (Confirm signup, Reset password) precisam ter `{{ .Token }}`. Na tela do código, se a pessoa confirmou por um link antigo, o app entra sozinho ao voltar para a frente.
- Código-fonte do app: `homologacao-web/homologacao/` (HTML/CSS/JS puro, sem framework). `/app` é gerado dos mesmos arquivos.
- Falar com o dono em português.
- **Board de telas (artefato "Tá Chegando · Alterações para aprovar", slug `c93ffdff-95a6-4cd8-bc16-8923a6f34e92`):** novas telas nascem na página "Para aprovar". Quando o dono aprovar ou pedir para aplicar, mover as telas para a página "Aprovados", em uma seção por assunto, com título que traz a data de aprovação e aplicação (ex.: "· aprovado e aplicado em 15/12/2026").

## Painel dos sócios (Super Admin, tablet e computador)
- Telas de dados (`app-painel.js`): Visão geral, Crescimento, Uso da rede, Mapa e categorias. Perfil de teste mostra dados de exemplo; conta real lê `app_admin_metrics` e `app_admin_heat` (`app-real.js`, `admin.metrics()`).
- Migração `20261210010000_painel_socios.sql` **aplicada** em 09/12/2026: tabelas `private.tc_web_events`, `tc_web_daily_active`, `tc_web_heat` (minutos por quadra de ~500 m, sem usuário), gatilhos de registro, `app_track` (lista fechada de eventos) e as duas funções de leitura (só Super Admin). O histórico começa na aplicação; o passado só tem cadastros.
- O app registra etapas do cadastro, instalação e busca de apoio com `window.TCTrack` (`app-entrar.js`). Funis do cadastro: `app_admin_funnels` (migração `20261210020000_painel_funis.sql`, aplicada), vendedor em 3 passos (conta, cadastro concluído, primeiro dia ao vivo) e cliente em 2.
- Abas do Super Admin: Visão geral, Crescimento, Uso, Mapa, **Receita**, Usuários (6 no celular, com nomes curtos; os mesmos no tablet e no computador). Receita (`telaReceita` em `app-painel.js`) é só leitura: perfil de teste mostra as assinaturas simuladas (`demo-admin.js` chama `TCPainel.definirReceita`); conta real mostra "A cobrança ainda não está ligada" enquanto `billing_live` for `false`. Não toca em Mercado Pago nem no banco.
- Perfil do Super Admin: janela (modal) no computador/tablet; no celular abre pelo avatar do topo como tela com Voltar. Detalhe de usuário/apoio lê `app_admin_user` (migração `20261210030000_admin_detalhe_usuario.sql`, aplicada). Cores de aviso seguem o contexto via `data-tom` (success/warning/danger/info), não só o tomate da marca. No computador o carregamento usa o esqueleto `.boot-painel`.
- Layout: modo painel liga a partir de 768 px (menu só com ícones até 1099 px). A splash só aparece abaixo de 768 px (celular).

## Notificações push (fase 1 pronta em 19/12/2026; plano em `docs/plano-notificacoes-push.md`)
- App: `app-push.js` e `app-push.css`. Tela inteira de "último passo" no fim do cadastro (`TCPush.ultimoPasso`, chamada em `app-onboarding.js` antes de `ctx.concluir`) e Perfil › Notificações (`TCPush.conectar`, linha `profileNotif` e folha `notificacoes`). `sw.js` trata `push`, `notificationclick` e `pushsubscriptionchange`.
- Perfis de teste: permissão do navegador de verdade, inscrição e preferências só no navegador. Conta real: usa `TCRealConfig.vapidPublicKey` (em `novo/js/config-real.js`) e só mostra a tela se `app_push_prefs` responder.
- Banco: migração `20261219100000_push_base.sql` **aplicada** em 19/12/2026 (`pg_net`, `pg_cron`, tabelas `tc_web_push_*`, funções `app_push_*`, gatilho em `tc_web_notices`, job `tc-push-sweep`). Interruptor `private.tc_web_config('push_live')`, **desligado**: só ligar com o ok do dono, depois de testar o envio.
- Edge Function `push-enviar` publicada (sem verificação de JWT, autentica por `Authorization: Bearer PUSH_SECRET`). Segredos da função: `VAPID_PRIVATE_KEY` e `PUSH_SECRET`. No Vault: `push_function_url` e `push_function_secret` (mesmo valor do `PUSH_SECRET`). Chave VAPID pública fica no código da função e no `config-real.js`.
- Fase 2 (Super Admin): `app-notificacoes.js` e `app-notificacoes.css`. Celular: tabbar com 5 abas (Geral, Crescimento, Mapa, Jornadas, Usuários), menu no canto esquerdo do topo (Uso da rede e Notificações) e avatar ao lado do sino. Computador/tablet: aba Notificações na sidebar. A aba mostra números, push por tipo, histórico dos envios de todos os admins e "Nova notificação" (título ≤ 45, texto ≤ 120, 4 envios por dia somando os admins, 6h–21h). Perfis de teste: dados de exemplo e envio guardado só no navegador (`tc_notif_demo_envios`). Conta real: `backend.admin.push` (`app-real.js`) chama `app_admin_push_overview/history/send`, da migração `supabase/migrations/20261219200000_push_admin.sql` (**aplicada** em 19/12/2026; tabela `tc_web_push_admin_sends`, teto por pessoa de 1 push de admin/dia e 3/semana). Fora de 6h–21h o envio é recusado. Ainda não foi testada com um Super Admin logado de verdade. `push_live` continua desligado.
- Fase 3 (avisos novos na hora e notificações do Super Admin): migração `supabase/migrations/20261219300000_push_fase3.sql` **aplicada** em 19/12/2026 (gatilhos C3, V4, V5, C5, AD10–AD13; função `tc_web_push_lembretes` a cada 5 min no job `tc-push-lembretes` para V3, C4, AD3, AD5, AD14; horário silencioso 21h–6h na fila; categorias do admin cadastros/resumos/resumos_semana/admins/alertas/novidades). As telas próprias do admin (ativar e Perfil › Notificações) estão no app. O selo do último passo é a rota da marca com "quase lá". `push_live` continua desligado. Faltam os resumos do dia e da semana (fase 4).

## Testes
`cd homologacao-web/e2e && PW_CHROMIUM=/opt/pw-browsers/chromium npx playwright test --trace off` (servidor local: `python3 -m http.server 4173 --directory novo`). Rode `bash build-web.sh` antes. A suíte roda com 3 trabalhadores (cerca de 2 min); para uma mudança pequena, rode só os arquivos da área (`npx playwright test --trace off specs/arquivo.spec.js`) e deixe a suíte completa para antes de publicar. Não rode `build-web.sh` com a suíte em andamento.

## Assinatura do vendedor (R$ 49,90/mês, 15 dias grátis)
Estado atual:
- **Perfis de teste (`/homologacao`):** tudo simulado no navegador (`app-assinatura.js`, função `mock`).
- **Contas reais:** o cartão do plano **só aparece quando o interruptor do servidor está ligado** (`private.tc_web_config`, chave `billing_live`, padrão `false`; já criado no banco, migração `20261209020000_assinatura_leitura.sql`). Desligado, o app não mostra nada e ninguém é bloqueado. O app descobre isso por `app_get_billing()` (`app-real.js`, função `billing`; se vier `{live:false}` ou der erro, não mostra nada).
- Ligado, o app mostra o teste grátis, os dias e o histórico lidos do servidor. **Pagar, trocar cartão e cancelar ainda respondem "o pagamento ainda está sendo ligado"**: isso é o Mercado Pago, que ainda não foi conectado (funções em `supabase/functions/mp-assinatura` e `mp-webhook`).
- Bloqueio por falta de pagamento no servidor (`tc_web_assert_billing`, régua de 48h/72h) existe só no rascunho `supabase/rascunhos/20261209000000_assinaturas.sql`. Não aplicado.

Para ligar a cobrança de verdade, **peça confirmação ao dono e só então faça, nesta ordem**:
1. Mercado Pago conectado e testado (credenciais, Pix, cartão, webhook).
2. Aplicar o rascunho de bloqueio e ligar a trava em `tc_web_pilot` (com o ok).
3. Vendedores atuais ganham 15 dias a partir do lançamento (o app já inicia o teste na primeira leitura depois que liga).
4. `update private.tc_web_config set value = 'true'::jsonb where key = 'billing_live';`
5. Trocar os métodos `soon` de `billing()` em `app-real.js` pelas chamadas reais ao Mercado Pago.
