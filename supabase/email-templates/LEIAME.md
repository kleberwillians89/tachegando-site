# Modelos de e-mail do Supabase (Auth)

O app confirma a conta e troca a senha com **código de 6 números** (`verifyOtp` em `homologacao-web/homologacao/app-entrar.js`), sem link. Estes modelos precisam estar no painel do Supabase do Tá Chegando (`vhnkezwjknwpddqhlnfk`), em **Authentication → Emails → Templates**:

| Modelo no painel | Assunto | Corpo (colar o HTML) |
|---|---|---|
| Confirm signup | Seu código do Tá Chegando | `confirmar-conta.html` |
| Reset password | Seu código para criar uma senha nova | `trocar-senha.html` |

Em **Authentication → Providers → Email**: tamanho do código (Email OTP Length) **6** e validade (Email OTP Expiration) **3600** segundos.

Não use `{{ .ConfirmationURL }}`: o link abre o navegador, e o app instalado não fica sabendo da confirmação.
