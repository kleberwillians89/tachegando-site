# Modelos de e-mail do Supabase (Auth)

O app confirma a conta e troca a senha com **código de 6 números** (`verifyOtp` em `homologacao-web/homologacao/app-entrar.js`), sem link. Estes modelos precisam estar no painel do Supabase do Tá Chegando (`vhnkezwjknwpddqhlnfk`), em **Authentication → Emails → Templates**:

| Modelo no painel | Assunto | Corpo (colar o HTML) |
|---|---|---|
| Confirm signup | Seu código do Tá Chegando | `confirmar-conta.html` |
| Reset password | Seu código para criar uma senha nova no Tá Chegando | `trocar-senha.html` |

Em **Authentication → Providers → Email**: tamanho do código (Email OTP Length) **6** e validade (Email OTP Expiration) **3600** segundos.

**Por enquanto os e-mails têm o código e, embaixo, o link** ("Abriu pelo computador?"). O app de produção (`tachegandoapp.com.br/app/`) ainda não tem a tela do código: ela entra quando o PR #2 for para a `main`. Depois disso, o link pode sair (ele abre o navegador, e o app instalado não fica sabendo da confirmação).

Aplicado no projeto em 19/12/2026 pela API de gerenciamento (`PATCH /v1/projects/vhnkezwjknwpddqhlnfk/config/auth`), junto com o tamanho do código em 6. Os arquivos aqui são exatamente o que está no ar.
