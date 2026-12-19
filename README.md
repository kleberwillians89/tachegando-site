# TáChegando — Site independente

O diretório `novo/` contém o site institucional. O cadastro e o login acontecem dentro do app (`/app`); `/cadastro` e `/entrar` do site só redirecionam para lá. Ele é a raiz de publicação configurada na Vercel da Mugô.

Código originalmente disponibilizado para migração do site `lution-dev/site-tachegando`.

## Versão web de homologação

O diretório `homologacao-web/` é uma raiz estática independente. Para testá-la, execute `python3 -m http.server 4173 --directory homologacao-web` na raiz do repositório e abra `http://localhost:4173/homologacao/`. Use os botões de teste do vendedor e do cliente em duas abas do mesmo navegador. Para conferir as ações administrativas, selecione Super Admin em uma terceira aba.

- **Mapa** com Leaflet e OpenStreetMap, posição do vendedor, movimentação livre e trajeto percorrido em roxo.
- **Conversa** com solicitação de parada, emojis, compartilhamento de localização por ação do cliente e resposta rápida **Tô chegando**.
- **Produtos** no painel do vendedor: só nome e fotos opcionais (o app apresenta o vendedor ao cliente; preço, estoque e venda ficam fora do app).
- **Conversas e chamados com histórico**: cada par cliente–vendedor tem sua conversa, salva no navegador (aba Conversas do cliente, Chamados do vendedor, com não lidas). O cliente chama o vendedor selecionado; com 2 ou mais vendedores por perto aparece um painel arrastável sobre o mapa (carrossel e lista). No modo teste há 3 vendedores de demonstração, que só aparecem com o "Pães do Bairro" ao vivo e respondem sozinhos. Na conta real o Chamar fica desativado até existir o backend de conversas.
- **Perfil do vendedor** (nome e foto) editável em Perfil, refletido no mapa, na ficha do cliente e na barra do topo. **Tema** claro, escuro ou do dispositivo (Perfil). **Localização exata** é pedida ao entrar no mapa.
- **Super Admin** com presença, duração da sessão, último login, suspensão manual e reativação do vendedor.
- **Identidade do site** preservada, com animação contínua do símbolo e revisão dos textos institucionais.

As contas e comunicações deste diretório usam dados de teste no navegador. O piloto entre dispositivos depende da conexão ao Supabase e da validação das permissões por conta e perfil. O provedor Google precisa ser habilitado no projeto de autenticação que for usado pelo piloto.

## Interface do app (shell nativo)

A `/homologacao` usa um shell mobile first, com cara de app: top bar, tab bar por perfil (vira trilho lateral a partir de 861px), folha inferior (bottom sheet), toast e navegação por hash (`#/mapa`, `#/perfil`…). Estilo em `homologacao/app-shell.css` e navegação em `homologacao/app-shell.js` (`window.appShell`). Abas: **Cliente** Mapa · Buscar · Conversa · Perfil; **Vendedor** Rota · Chamados · Produtos · Perfil; **Super Admin** Visão geral · Usuários · Perfil. Os módulos de mapa, catálogo e admin continuam com a mesma lógica. Conversas (`demo-conversas.js`, `demo-chat.js`) e perfil (`demo-perfil.js`) usam um armazém local com o mesmo contrato do Supabase. O rascunho do banco está em `supabase/migrations/` e ainda não foi aplicado.

**Design system.** Tokens em `homologacao/ds-tokens.css`, em três camadas: primitivos da marca (`--tc-*`, as mesmas cores do site), semânticos (`--c-*`, os únicos que os componentes usam e que trocam no modo escuro) e escalas (tipo `--t-*`, espaço `--s-*`, raio `--r-*`, elevação `--e-*`, movimento, vidro). Regras: vidro só na camada funcional (barras, tab bar, controles do mapa, compositor do chat); uma ação primária em tomate por tela; status sempre com ícone + texto; contraste ≥ 4,5:1 no texto. Também há suporte a mais contraste, menos transparência, menos movimento e cores forçadas. A referência viva está em `/homologacao/design-system`, que usa os mesmos CSS do app.

## App instalável (PWA) na /homologacao

Somente a `/homologacao` e a tela de entrada do app (`/app`) apontam para o manifesto; o resto do site não muda. Manifesto em `homologacao-web/homologacao/manifest.webmanifest` (`id` e `start_url` `/homologacao`, `scope` `/` para o login ficar dentro do app instalado, tela cheia), service worker mínimo em `homologacao/sw.js` (só tela offline, sem cache de dados) e o aviso de instalação em `homologacao/instalar-app.js` e `homologacao/instalar-app.css`.

- O aviso aparece no `/homologacao` (e, sem sessão, na tela de entrada dele) e na tela de entrada do app, no máximo 2 vezes por dispositivo (a 2ª após 7 dias) e nunca com o app já instalado. Android/Chrome usa o diálogo nativo; iOS e demais navegadores mostram o passo a passo.
- Os eventos de instalação saem por `window.TCPwaTrack` e pelo evento `tc:pwa-event`. A gravação no Supabase ainda depende da migração `pwa_install_events` e do envio desses eventos.
- A `/homologacao` é publicada com os perfis de teste (vendedor, cliente e Super Admin). Esse modo é local ao navegador e não usa dados reais.
- A `/homologacao` (antes `/app`) está ativa, mas **não é linkada em nenhum lugar do site** (nem "Entrar", nem rodapé, nem depois do login) e sai com `noindex`. O acesso é só pela URL. O caminho `/homologacao` fica livre para o aplicativo de verdade.
- `vercel.json` define os headers do manifesto e do `sw.js` (`Service-Worker-Allowed: /homologacao`). Arquivos novos do `/homologacao` devem ficar planos em `homologacao-web/homologacao/`, pois o `build-web.sh` copia sem subpastas.

## Testes e2e (Playwright)

Suíte em `homologacao-web/e2e/`, rodando contra o resultado do build (`novo/`) no modo de teste, sem dados reais:

```bash
cd homologacao-web/e2e && npm install && npm run e2e
```

Cobre cliente (busca, mensagem em rascunho, histórico após recarregar, sino, tema), vendedor (perfil editável, avisos, produto sem preço), admin, tema claro/escuro, contraste e PWA. `conta-real.spec.js` roda o app como **conta real** contra um servidor Supabase falso em memória (`specs/supabase-falso.js`), com o mesmo contrato das funções do banco; a lógica do banco em si foi testada em SQL. Em ambiente com Chromium pré-instalado, use `PW_CHROMIUM=/opt/pw-browsers/chromium`. Rode antes de cada deploy.

## Rotas: /app (de verdade) e /homologacao (teste)

- **`/app`** é o aplicativo real, só com conta de verdade (sem botões nem selo de teste). Quem entra pelo login do site cai aqui, na primeira aba do perfil (mapa para cliente e vendedor, Visão geral para o Super Admin). Sem sessão, volta ao login.
- **`/homologacao`** segue como versão de teste, com os três perfis de exemplo, sem link no site.
- O `/app` é gerado pelo `build-web.sh` a partir dos mesmos arquivos de `homologacao-web/homologacao/` (troca o caminho e desliga o modo de teste), então os dois não divergem.

## Contas reais x perfis de teste

Quem entra com e-mail e senha usa o banco real (projeto Supabase do Tá Chegando): conversas com histórico e não lidas, perfil (nome e foto), produtos com até 5 fotos, avisos do sino e Super Admin (`app-real.js`). Só os três botões de teste (Cliente, Vendedor, Super Admin) usam dados de exemplo salvos no navegador.

O banco é versionado em `supabase/migrations/`: `20261208120000_tc_web_inbox_avisos.sql` (caixa de conversas, histórico, nome, avisos e gatilhos) e `20261208130000_tc_web_thread_expiracao_foto.sql` (expiração da localização e foto do vendedor). Ambas já aplicadas no projeto do Tá Chegando.

## Animações e micro-interações

- `homologacao-web/homologacao/motion-mini.js`: build enxuto do [Motion](https://motion.dev) 15.0.2 (MIT), com `animate` (versão mini, sobre a animação nativa do navegador), `spring` e `stagger`. Pesa cerca de 6 KB comprimido, em vez dos ~71 KB da biblioteca completa.
- `homologacao-web/homologacao/app-motion.js`: as interações do app. Toque com mola nos botões, pílula que desliza nas abas e nos seletores, sino que balança com aviso novo, mensagens novas entrando na conversa, onda ao ficar online, check desenhado no pagamento confirmado e barra dos dias grátis enchendo.
- Regras: só anima em resposta a uma ação ou a uma mudança que importa. Com "reduzir movimento" ligado no sistema, nada anima. Se a lib não carregar, o app funciona igual.
- Para gerar o build de novo, numa pasta temporária:
  ```bash
  npm i motion@15.0.2 esbuild
  printf 'export { animate } from "motion/mini";\nexport { stagger, spring } from "motion";\n' > entry.js
  npx esbuild entry.js --bundle --minify --format=iife --global-name=Motion --outfile=motion-mini.js
  ```

## Ajuste de foto

`homologacao/app-recorte.js` (`TCRecorte.abrir`) enquadra a foto antes de usar, sem biblioteca: arrastar, pinça, roda do mouse e zoom de 1x a 3x, com a imagem sempre cobrindo o quadro. Perfil usa recorte redondo (256 px); fotos de produto usam 4:3 (lado maior 960 px), uma por vez, e cancelar pula só aquela. O cliente também edita nome e foto. Na conta real a foto do cliente depende de `supabase/migrations/20261209010000_foto_cliente.sql` (já aplicado).

## Cobrança em conta real (desligada)

O cartão do plano só aparece para contas reais quando o interruptor `billing_live` (tabela `private.tc_web_config`) estiver ligado, junto com o Mercado Pago. Até lá o app não mostra nada e ninguém é bloqueado. Antes de ligar, **sempre confirmar com o dono**. O passo a passo está em `.agents/AGENTS.md` (o `CLAUDE.md` aponta para ele) e o SQL em `supabase/migrations/20261209020000_assinatura_leitura.sql` (aplicado, interruptor desligado).

## Assinatura do vendedor (protótipo)

Plano único para vendedores: **R$ 49,90/mês, taxa fixa, sem comissão por venda**, com **15 dias grátis** e pagamento por **Pix ou cartão**. Clientes não pagam nada.

- **Régua** (`homologacao/app-assinatura.js`, função `estado`): teste → em dia → atrasado (avisos) → **2 dias sem pagar: "em até 24h você perde o acesso"** → **3 dias: acesso pausado**. Pausado = o vendedor entra, mas só vê o Perfil e o pagamento; não fica online, não aparece no mapa, não responde chamados nem edita produtos. Pagou, libera na hora. Não é a suspensão do admin (essa derruba a sessão).
- **Telas** (`app-assinatura-ui.js`): faixa de aviso, Plano com comparador, Pagamento (Pix com QR e copia e cola; cartão com validação), Minha assinatura (histórico, trocar forma de pagamento, cancelar), tela de acesso pausado e avisos no sino.
- **Hoje é simulado**: o "gateway" é o `mock` do mesmo arquivo, guardado no navegador, e só roda nos perfis de teste (`/homologacao`). Em Perfil há o grupo "Simular assinatura (só no teste)" para pular para qualquer ponto da linha do tempo. Cartões de teste: `4242 4242 4242 4242` aprova e `4000 0000 0000 0002` é recusado. **Contas reais (`/app`) não têm cobrança**: nenhum vendedor real é bloqueado.
- **Mercado Pago (próximo passo)**: o contrato do `mock` (`pagarPix`, `pagarCartao`, `trocarCartao`, `cancelar`, `reativar`, `historico`) é o que o adaptador real vai implementar. Rascunhos, nada aplicado nem publicado: `supabase/rascunhos/20261209000000_assinaturas.sql` (tabelas, régua no servidor, bloqueio em `tc_web_pilot`, avisos) e os esqueletos `supabase/functions/mp-assinatura` e `mp-webhook`. Cartão: Preapproval com teste grátis de 15 dias. Pix: pagamento avulso a cada ciclo (o Mercado Pago não tem Pix recorrente). O número do cartão nunca passa por aqui (Card Payment Brick) e o `MP_ACCESS_TOKEN` fica só como secret da função.
- **Vendedores atuais**: ganham os 15 dias a partir do dia em que a cobrança ligar (não da data de cadastro).
- **Textos públicos** (Termos, `vendedores.html`, `llms.txt`) ainda dizem que o preço não foi definido. Atualizar junto com o lançamento, com revisão do jurídico.

## Notificações push (próximo passo)

Hoje os avisos ficam no sino do app. A ideia é que **todos** virem notificação push (chamados, mensagens, vendedor por perto, cadastro, suspensão e a régua da assinatura), sem mudar as telas:

- Todo aviso já nasce em `private.tc_web_notify(user, kind, title, body, go, ref)`. A mesma função passa a gravar também numa fila (`private.tc_web_push_outbox`), e uma Edge Function envia.
- **Web Push** no PWA `/app`: chaves VAPID, inscrição pelo `sw.js` (eventos `push` e `notificationclick`, abrindo o destino `go`). No iPhone só funciona com o app instalado na tela inicial (iOS 16.4 ou mais), o que reforça o fluxo "Instalar app". Para o app nativo, reaproveitar as tabelas `private.push_*` que já existem no banco.
- Pedir permissão com uma folha explicando o motivo, como na localização, nunca ao abrir o app. Preferências por tipo no Perfil; avisos de pagamento e bloqueio não podem ser desligados.
- Os avisos de cobrança já usam `kind` com prefixo `billing_*` para entrar nesse mesmo caminho.

## GPS com a tela bloqueada

O código do aplicativo do vendedor está no [repositório do app](https://github.com/EriclesSantos/app-tachegando/tree/entrega/gps-tela-bloqueada). O vendedor inicia a jornada no app e o GPS passa a ser transmitido em segundo plano no Android. O iPhone requer compilação e teste pelo Xcode. A validação de rua deve confirmar que o cliente continua recebendo posições com a tela do vendedor bloqueada e que **Parar GPS** encerra o compartilhamento.

## Cadastro dentro do app
Fluxo em `homologacao-web/homologacao/` (HTML/CSS/JS puro): `app-entrar.js` (entrar, criar conta, Google, confirmar e-mail e trocar a senha com código de 6 números digitado no próprio app), `app-onboarding.js` (escolha do perfil: vender, comprar ou Rede de Apoio, e as etapas de cada um), `app-tour.js` (tour pelas abas, uma vez por conta; "Rever o tour" no Perfil) e `app-apoio.js` (Rede de Apoio: status da candidatura, aba "Minha empresa" com a chave "aceitando novos clientes", botão **Ajuda** do vendedor com empresas mais perto por GPS e WhatsApp, fila de aprovação do Super Admin).
Banco: migração `supabase/migrations/20261210000000_cadastro_no_app.sql` (tabelas privadas da Rede de Apoio, `app_onboarding`, `app_support_*`, `app_admin_support`). **Só aplicar com o ok explícito do dono.** A lista de áreas (`private.tc_web_apoio_areas`) é provisória e se troca no banco, sem publicar o app. No Supabase Auth, `https://tachegandoapp.com.br/app/**` precisa estar nas Redirect URLs.
