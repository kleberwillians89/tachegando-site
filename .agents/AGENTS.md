# Tá Chegando: guia para quem (ou qual IA) mexe neste repositório

## Regras que valem sempre
- **Cobrança / Mercado Pago: sempre peça confirmação ao dono antes de qualquer passo que toque nisso.** Isso vale quando o assunto aparecer na conversa e quando formos conectar de verdade. Detalhes na seção "Assinatura" abaixo.
- **Banco (Supabase do Tá Chegando, projeto `vhnkezwjknwpddqhlnfk`):** mostre o SQL e espere o ok explícito antes de aplicar. Nunca mexa no projeto da Lution.
- `novo/` (`novo/app`, `novo/homologacao`, `novo/carregamento.css`) é saída do `bash build-web.sh`. Nunca commitar.
- **Cadastro e login ficam dentro do app** (`app-entrar.js`, `app-onboarding.js`, `app-tour.js`, `app-apoio.js`); `/cadastro` e `/entrar` do site só redirecionam para `/app/`. A migração `20261210000000_cadastro_no_app.sql` (Rede de Apoio e `app_onboarding`) só se aplica com o ok do dono.
- **Confirmação de e-mail e troca de senha são por código de 6 números digitado no app** (`verifyOtp` em `app-entrar.js`), nunca por link: o link abre o navegador e o app instalado não fica sabendo. Os modelos de e-mail do Supabase (Confirm signup, Reset password) precisam ter `{{ .Token }}`. Na tela do código, se a pessoa confirmou por um link antigo, o app entra sozinho ao voltar para a frente.
- Código-fonte do app: `homologacao-web/homologacao/` (HTML/CSS/JS puro, sem framework). `/app` é gerado dos mesmos arquivos.
- Falar com o dono em português.

## Testes
`cd homologacao-web/e2e && PW_CHROMIUM=/opt/pw-browsers/chromium npx playwright test --trace off` (servidor local: `python3 -m http.server 4173 --directory novo`). Rode `bash build-web.sh` antes.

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
