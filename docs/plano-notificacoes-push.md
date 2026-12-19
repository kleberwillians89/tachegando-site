# Plano: notificações push do Tá Chegando

Status: **proposta para aprovação do dono** (19/12/2026). Nada aqui foi aplicado no banco nem publicado.

## 1. Ponto de partida (o que já existe)

- **Sino de avisos dentro do app** (`app-avisos.js`) lendo `private.tc_web_notices` pela função `tc_web_notices()`.
- **Gatilhos que já criam avisos** (migração `20261208120000_tc_web_inbox_avisos.sql` e `20261210000000_cadastro_no_app.sql`), todos passando por `private.tc_web_notify(...)`:
  - novo chamado do cliente → vendedor;
  - mensagem do cliente → vendedor (agrupada por conversa);
  - vendedor respondeu / "está a caminho" → cliente;
  - novo vendedor cadastrado → Super Admins;
  - empresa da Rede de Apoio pediu entrada ou mudou dados → Super Admins;
  - acesso suspenso / reativado → o próprio usuário.
- **Marcos de jornada** (`tc_journey_milestones`: `signup_started`, `catalog`, `nearby`), **pedidos** (`tc_journey_requests`: pedido, combinado, recebido) e **eventos** (`tc_web_events`: `live_start`, `onboarding_done`, `pwa_install`...). São exatamente os dados de que as notificações de ciclo de vida precisam.
- **PWA** com `sw.js` (hoje só instala e mostra a tela offline) e `instalar-app.js`.

**Princípio do plano:** o push é só um novo jeito de entregar o aviso que já nasce no sino.
Todo push também aparece no sino; nem todo aviso do sino vira push (depende do tipo e das preferências).
Assim, quem não aceitou push continua vendo tudo dentro do app.

## 2. Como funciona (arquitetura)

```
evento no app ─► gatilho no banco ─► tc_web_notify() ─► aviso no sino (tc_web_notices)
                                                   └─► fila de push (tc_web_push_deliveries)
cron de hora em hora ─► tc_web_lifecycle_scan() ─► tc_web_notify()  (ciclo de vida)
admin envia ─► app_admin_push_send() ─► um aviso por destinatário + fila
fila ─► Edge Function "push-enviar" (Web Push + VAPID) ─► navegador / celular ─► sw.js mostra
toque na notificação ─► sw.js abre /app/?go=<tela> e marca "aberta"
```

- **Tecnologia:** Web Push padrão (VAPID), sem Firebase nem app nativo. Funciona no Android (Chrome, mesmo sem instalar), computador (Chrome, Edge, Firefox, Safari) e **iPhone só com o app instalado na tela de início (iOS 16.4+)**. No iPhone sem instalar, o app mostra "Instale o Tá Chegando para receber avisos" usando o `instalar-app.js` que já existe.
- **Envio:** Edge Function `supabase/functions/push-enviar` (Deno). É chamada pelo banco via `pg_net` logo depois de enfileirar e, de minuto em minuto, por `pg_cron` para tentar de novo o que falhou. Endereços que respondem 404/410 (inscrição morta) são apagados.
- **Chaves:** par VAPID novo; a chave privada fica só nos segredos da Edge Function; a pública vai na configuração do app.
- **Agrupamento no aparelho:** cada push leva `tag` = conversa/pedido. Várias mensagens da mesma conversa substituem a notificação anterior em vez de empilhar (igual ao sino, que já agrupa).

### 2.1 Banco (migrações novas, só aplicadas com o seu ok)

| Migração | Conteúdo |
|---|---|
| `…_push_base.sql` | `private.tc_web_push_subs` (usuário, endpoint, chaves, plataforma, criada em, último envio ok, falhas). `private.tc_web_push_prefs` (categorias ligadas/desligadas, mostrar texto da mensagem na tela bloqueada). `private.tc_web_push_deliveries` (aviso, inscrição, status: na fila / enviado / falhou / aberto, horários, erro). Funções `app_push_subscribe`, `app_push_unsubscribe`, `app_push_prefs`, `app_push_opened`. Gatilho em `tc_web_notices` que enfileira conforme tipo, preferências e horário silencioso. Ligar e desligar ficam registrados na própria tabela de inscrições; os eventos do convite (`push_prompt`, `push_denied`) entram em `app_track` na fase 2. Interruptor `push_live` (começa desligado). **Rascunho pronto e testado num banco local: `supabase/rascunhos/20261219100000_push_base.sql`.** |
| `…_push_transacionais.sql` | Novos gatilhos da seção 3.1 marcados como "novo". |
| `…_push_ciclo_vida.sql` | `private.tc_web_lifecycle_sent` (usuário, regra, quando: evita repetir), `private.tc_web_lifecycle_scan()` e o agendamento no `pg_cron`. Regras ligadas/desligadas em `tc_web_config` (chave `push_rules`). |
| `…_push_admin.sql` | `private.tc_web_broadcasts` (autor, título, texto, público, destino, alcance, criado em) e as funções `app_admin_push_send`, `app_admin_push_overview`, `app_admin_push_history` (só Super Admin). |

Conferido em 19/12/2026 (só leitura): `pg_net` e `pg_cron` existem no projeto mas **não estão ligados**; o rascunho da fase 1 liga os dois. O Vault já está ligado e guarda o endereço e o segredo da Edge Function.

### 2.2 App

- **`app-push.js` (novo):** detecta suporte, pede permissão **no momento certo** (abaixo), inscreve, salva no servidor e renova a inscrição quando o navegador troca.
- **`sw.js`:** eventos `push` (mostra a notificação com ícone, selo e `tag`), `notificationclick` (abre ou foca o app na tela certa e registra "aberta") e `pushsubscriptionchange`.
- **Perfil → "Notificações":** interruptor geral + categorias (Chamados e mensagens · Pedidos · Dicas para vender mais · Novidades do Tá Chegando · Conta e segurança, que não desliga) + "mostrar o texto das mensagens na tela bloqueada".
- **Quando pedir permissão: tela própria, último passo do cadastro** (decisão do dono em 19/12/2026). Vale para vendedor, cliente e Rede de Apoio e **aparece mesmo se a pessoa pular as etapas anteriores**. É uma tela inteira que sobe de baixo. Em cima, uma animação com **3 notificações de exemplo** chegando uma de cada vez e repetindo (paradas para quem pede menos movimento no aparelho). Os exemplos mudam por tipo de conta:
  - vendedor: "Novo chamado de Ana" · "Ana enviou uma mensagem" · "Ana confirmou o recebimento";
  - cliente: "Tapioca da Zefa começou a rota" · "Açaí do Zé respondeu" · "Açaí do Zé está a caminho";
  - Rede de Apoio: "Sua empresa está na Rede de Apoio" e afins.
  - Botões: **Ativar notificações** (abre o pedido do navegador) e **Agora não**. Rodapé: "Dá para mudar quando quiser em Perfil › Notificações."
  - **iPhone sem o app instalado:** o iPhone só entrega notificação com o app na Tela de Início. No Safari, a mesma tela mostra os 3 passos para instalar (botão "Entendi"). O app detecta se foi aberto pelo ícone (`display-mode: standalone` / `navigator.standalone`, o mesmo teste de `instalar-app.js`) e, na primeira abertura pelo ícone, mostra a tela de ativar notificações.
  - **Android sem o app instalado:** a tela oferece "Instalar o app" (pedido nativo do Android, `beforeinstallprompt`). Instalado, o app abre na tela de ativar notificações. "Agora não, só ativar os avisos" vai direto para a tela de ativar (no Android o push chega mesmo pelo navegador). Sem o pedido nativo disponível (navegador embutido de outro app), a tela não aparece.
  - **Quem tocou "Agora não" ou recusou no navegador:** o app volta a oferecer (com a mesma tela, menor) depois de 14 dias, em momentos úteis: vendedor ao ficar ao vivo, cliente no primeiro chamado. Quem recusou no navegador vê como liberar nas configurações do aparelho.
  - Super Admin: oferecido no primeiro acesso ao painel, com exemplos próprios (seção 3.1, "Super Admin recebe").
  - Telas no board "Tá Chegando · Alterações para aprovar", página "Para aprovar".
  - Implementação: novo passo final em `app-onboarding.js` (fora da contagem "Passo X de Y", rótulo "Último passo"), mostrado depois de `ctx.salvar` e antes de `ctx.concluir`; o "Pular" das etapas leva até ele.
- **Perfis de teste (`/homologacao`):** tudo simulado no navegador (mesmo padrão do `mock` da assinatura): botão "Ver notificação de exemplo" no Perfil e envio do admin gravado só no navegador.

## 3. Todos os cenários de notificação

Legenda de tom (igual ao sino): 🟢 boa notícia · 🟡 precisa de você · 🔴 urgente/problema · 🔵 informação.
"Existe" = o aviso já nasce no sino hoje; o plano só passa a entregar por push.

### 3.1 Quando alguém faz algo e isso chega para outra pessoa (transacionais)

Sempre enviados na hora, inclusive no horário silencioso (exceto onde indicado), porque a pessoa está esperando.

**Vendedor recebe**

| # | Quando | Exemplo | Tom | Abre | Situação |
|---|---|---|---|---|---|
| V1 | Cliente faz um chamado | "Novo chamado de Ana" · "Pediu para você passar." | 🟡 | Chamados | Existe |
| V2 | Cliente manda mensagem | "Ana enviou uma mensagem" · texto | 🔵 | Chamados | Existe (agrupa por conversa) |
| V3 | Chamado sem resposta há 5 min, vendedor ao vivo | "Ana ainda está esperando" · "Responda para não perder a venda." | 🟡 | Chamados | Novo |
| V4 | Cliente confirmou que recebeu | "Ana confirmou o recebimento" · "Venda registrada." | 🟢 | Chamados | Novo (`received_at`) |
| V5 | Chave Pix ou documento alterado | "Sua chave Pix foi alterada" · "Não foi você? Fale com o suporte." | 🔴 | Perfil | Novo (segurança, não desliga) |

**Cliente recebe**

| # | Quando | Exemplo | Tom | Abre | Situação |
|---|---|---|---|---|---|
| C1 | Vendedor respondeu | "Açaí do Zé respondeu" · "Tô chegando!" | 🔵 | Conversas | Existe |
| C2 | Vendedor marcou "a caminho" | "Açaí do Zé está a caminho" | 🟢 | Mapa | Existe |
| C3 | Vendedor combinou o pedido | "Açaí do Zé aceitou seu pedido" | 🟢 | Conversas | Novo (`arranged_at`) |
| C4 | Pedido combinado há 40 min sem confirmação | "Recebeu seu pedido do Açaí do Zé?" · "Confirme para ajudar o vendedor." | 🟡 | Conversas | Novo (respeita horário silencioso) |
| C5 | Vendedor com quem já conversou começou a rota | "Tapioca da Zefa começou a rota" · "Veja no mapa." | 🟢 | Mapa | Novo; no máx. 1 por vendedor por dia e 2 por dia no total; categoria "Pedidos" |
| C6 | Vendedor a menos de ~300 m do ponto do chamado | "Açaí do Zé está chegando" | 🟢 | Mapa | Fase 5: exige guardar o ponto do chamado (hoje a posição do cliente não é guardada) |

**Rede de Apoio recebe**

| # | Quando | Exemplo | Tom | Situação |
|---|---|---|---|---|
| R1 | Cadastro aprovado | "Sua empresa está na Rede de Apoio" | 🟢 | Novo |
| R2 | Cadastro recusado | "Precisamos de um ajuste no cadastro" · motivo (`review_note`) | 🟡 | Novo |

**Todo mundo (conta)**

| # | Quando | Exemplo | Tom | Situação |
|---|---|---|---|---|
| S1 | Acesso suspenso / reativado | "Acesso suspenso" · motivo | 🔴 / 🟢 | Existe |
| S2 | Assinatura: teste acaba em 3 dias e em 1 dia, pagamento recusado, pago, acesso bloqueado | "Seu teste grátis acaba amanhã" | 🟡/🔴/🟢 | **Só quando a cobrança for ligada, e com a sua confirmação** (depende de `billing_live` e do Mercado Pago) |

**Super Admin recebe** (seção ampliada e **aprovada** pelo dono em 19/12/2026)

Vale para todos os Super Admins. Cada admin escolhe o que recebe em Perfil › Notificações (abaixo). Agrupamento: se chegarem vários do mesmo tipo em 10 min, vira um só ("3 novos vendedores").

*Cadastros e Rede de Apoio* (categoria "Cadastros")

| # | Quando | Exemplo | Tom | Abre | Situação |
|---|---|---|---|---|---|
| AD1 | Novo vendedor cadastrado | "Novo vendedor: Açaí do Zé" · "Acabou de se cadastrar em Campinas." | 🔵 | Usuários (a ficha) | Existe |
| AD2 | Empresa da Rede de Apoio pediu entrada ou mudou dados | "Oficina Boa Vista pediu entrada" · "Confira e aprove." | 🟡 | Usuários › Rede de Apoio, em Em verificação | Existe |
| AD3 | Empresa esperando análise há mais de 48 h | "2 empresas esperando há mais de 48 h" | 🟡 | Usuários › Em verificação | Novo (cron, 1 por dia) |
| AD6 | Primeiro vendedor numa cidade nova | "Primeiro vendedor em Sorocaba!" | 🟢 | Mapa e categorias | Novo; **depois**: o cadastro do vendedor ainda não guarda cidade |
| AD7 | Vendedor ficou ao vivo pela primeira vez | "Tapioca da Zefa ficou ao vivo pela 1ª vez" | 🟢 | Jornadas | Novo (só no resumo do dia, se passar de 5 por dia) |

*Resumos* (categoria "Resumos")

| # | Quando | Exemplo | Tom | Abre | Situação |
|---|---|---|---|---|---|
| AD4 | Resumo do dia, 8h | "Ontem: 6 cadastros, 14 ao vivo, 32 chamados, 21 recebidos" | 🔵 | Visão geral | Novo, ligado por padrão |
| AD8 | Resumo da semana, segunda 9h | "Semana: +38 contas, 71% ficaram ao vivo, push ligado 64%" | 🔵 | Crescimento | Novo, desligado por padrão |
| AD9 | Marco da rede | "A rede passou de 100 vendedores" · "Recorde: 40 ao vivo agora" | 🟢 | Visão geral | Novo (cada marco 1 vez) |

*Atividade dos admins* (categoria "Admins"; registro entre os sócios)

| # | Quando | Exemplo | Tom | Abre | Situação |
|---|---|---|---|---|---|
| AD10 | Outro admin enviou uma notificação | "Rafael enviou para Vendedores" · título do envio | 🔵 | Notificações (histórico) | Novo; quem enviou não recebe |
| AD11 | Os 4 envios do dia acabaram | "Os 4 envios de hoje já foram usados" | 🟡 | Notificações | Novo (1 por dia) |
| AD12 | Outro admin suspendeu ou reativou uma conta | "Rafael suspendeu Açaí do Zé" · motivo | 🟡 | Usuários (a ficha) | Novo; quem fez não recebe |
| AD13 | Outro admin aprovou ou recusou uma empresa | "Rafael aprovou Oficina Boa Vista" | 🔵 | Usuários › Rede de Apoio | Novo; quem fez não recebe |

*Alertas do sistema* (categoria "Alertas"; **não desliga**)

| # | Quando | Exemplo | Tom | Abre | Situação |
|---|---|---|---|---|---|
| AD5 | Falhas de envio de push acima de 20% no dia | "Push com 24% de falhas hoje" · "Veja em Notificações." | 🔴 | Notificações | Novo (1 por dia) |
| AD14 | Envio de push parado: fila com avisos há mais de 15 min | "As notificações pararam de sair" | 🔴 | Notificações | Novo (1 a cada 6 h enquanto durar) |
| AD15 | Muitos cadastros recusados ou erros no cadastro no dia (acima do normal) | "Cadastro com erros acima do normal hoje" | 🔴 | Jornadas | Novo (1 por dia) |

**Como o Super Admin ativa e escolhe**
- **Oferta:** no primeiro acesso ao painel (celular, tablet ou computador), a mesma tela de "último passo", com exemplos do admin: "Novo vendedor: Açaí do Zé", "Oficina Boa Vista pediu entrada", "Ontem: 6 cadastros, 14 ao vivo". Quem tocar "Agora não" vê de novo depois de 14 dias.
- **Perfil › Notificações do admin:** interruptor geral + Cadastros · Resumos · Admins · Alertas (não desliga) · Novidades. Tudo ligado por padrão, menos o resumo da semana (AD8).
- **Hoje (a corrigir):** o app trata o admin como "Rede de Apoio" na tela de ativar e no Perfil › Notificações (textos e categorias errados). Corrige junto com a fase 3.

### 3.2 Ciclo de vida (quando a pessoa NÃO faz algo)

Rodam no cron de hora em hora. Regras gerais:

- Só fora do **horário silencioso: 21h às 6h (horário de Brasília)**; o que cair nele espera as 6h. (Transacionais chegam a qualquer hora; envios dos admins só saem a partir das 6h.)
- **Limites por tipo de aviso** (decisão do dono: seguir o que outros apps já fazem), na seção 3.3.
- Cada regra dispara **uma vez por janela** (registrada em `tc_web_lifecycle_sent`) e **para assim que a pessoa faz a ação**.
- Categoria "Dicas para vender mais"/"Novidades": a pessoa pode desligar.
- Quem nunca aceitou push só vê isso no sino (e, numa fase futura, por e-mail; a pasta `emails/` já existe).

**Vendedor**

| # | Situação | Quando | Exemplo |
|---|---|---|---|
| LV1 | Começou o cadastro e não terminou | 2 h e 24 h depois | "Falta pouco para você aparecer no mapa" |
| LV2 | Cadastro pronto, **nenhum produto** | 24 h e 72 h depois | "Cadastre o que você vende" · "Clientes escolhem pelo cardápio." |
| LV3 | Tem produto, **nunca ficou ao vivo** | 24 h, 3 e 7 dias depois | "Fique ao vivo e apareça para quem está perto" |
| LV4 | Sem foto de perfil | 48 h depois do cadastro | "Uma foto ajuda o cliente a reconhecer você" |
| LV5 | Já ficou ao vivo, **sumiu** | 7 e 14 dias sem ficar ao vivo | "Sentimos sua falta no mapa" (com "X clientes procuraram perto de você" quando houver dado) |
| LV6 | Primeiro chamado / primeira venda recebida | na hora | "Seu primeiro chamado! 🎉" (comemoração) |
| LV7 | Resumo da semana | segunda, 9h, se teve atividade | "Semana: 12 chamados, 9 vendas, 14 h ao vivo" |
| LV8 | Costuma sair num horário e hoje não saiu | 30 min depois do horário habitual | Fase 5 (usa `tc_vendor_route_history`) |

**Cliente**

| # | Situação | Quando | Exemplo |
|---|---|---|---|
| LC1 | Cadastrou e nunca viu vendedor por perto (`nearby`) | 48 h | "Veja quem está passando perto de você agora" (só se houver vendedor ao vivo na cidade) |
| LC2 | Viu vendedor perto e nunca chamou | 3 dias | "É só tocar em Chamar que o vendedor vem até você" |
| LC3 | Inativo | 14 e 30 dias | "Tem vendedor ao vivo perto de você" (só se houver) |

**Rede de Apoio**

| # | Situação | Quando |
|---|---|---|
| LR1 | Cadastro recusado e não corrigido | 3 dias depois |
| LR2 | Aprovada e sem nenhuma visita de vendedor | 14 dias (dica de áreas) |

**Fora do push (só dentro do app, porque dependem do aparelho):** localização exata desligada, app não instalado, permissão de notificação nunca dada. Continuam como avisos do sino/telas do app.

### 3.3 Limites por tipo (padrão de mercado)

| Tipo | Limite | Horário |
|---|---|---|
| Transacionais (chamado, mensagem, a caminho, pedido, conta) | Sem limite, mas agrupadas: mensagens da mesma conversa substituem a notificação anterior. Lembrete de chamado sem resposta (V3): 1 por chamado. | Qualquer hora |
| Vendedor que você chamou saiu (C5) | 1 por vendedor por dia e 2 por dia no total | Qualquer hora (só existe enquanto ele está ao vivo) |
| Primeiros passos (LV1–LV4, LC1, LC2) | Cada regra só nas vezes da tabela; somando tudo, no máximo 1 por dia | 6h às 21h |
| Volte ao app (LV5, LC3) | No máximo 1 por semana | 6h às 21h |
| Resumos (LV7 semanal, AD4 diário, AD8 semanal do admin) | Fixos: 1 por semana / 1 por dia, só se houve movimento | Segunda 9h / 8h |
| Avisos para o Super Admin (AD1–AD3, AD6–AD13) | Agrupados em 10 min; AD3, AD11 1 por dia | 6h às 21h (o que cair fora espera as 6h; AD1 e AD2 a qualquer hora) |
| Alertas do sistema (AD5, AD14, AD15) | AD5 e AD15 1 por dia; AD14 1 a cada 6 h | Qualquer hora |
| Envios dos admins | 4 por dia somando todos os admins (Todos + os 3 tipos de conta); a mesma pessoa recebe no máximo 1 por dia e 3 por semana (acima disso, vai só para o sino) | 6h às 21h |
| Teto geral do que não é transacional | 1 por dia e 4 por semana por pessoa (resumos e admins incluídos) | — |
| Pausa automática | 3 lembretes seguidos sem abrir: "Dicas" pausa por 30 dias para aquela pessoa | — |

## 4. Painel do Super Admin: aba "Notificações"

Nova aba **Notificações** (ícone sino). No computador e tablet entra no menu lateral depois de Usuários. **No celular** (decisão do dono): a barra de baixo fica com 5 telas (Geral, Crescimento, Mapa, Jornadas, Usuários) e um **menu hambúrguer** no canto esquerdo do topo abre, pela lateral esquerda, o resto: Uso da rede e Notificações. O avatar vai para a direita, ao lado do sino, e continua abrindo o Perfil. Perfil de teste mostra dados de exemplo (via `demo-admin.js`); conta real lê `app_admin_push_overview`.

### 4.1 Visão geral (topo)
Período 7 / 30 / 90 dias, igual às outras abas.
- **Cartões:** pessoas com push ligado (% do total, separado por vendedor / cliente / Rede de Apoio), enviadas, entregues, abertas (% de abertura), desligaram no período.
- **Gráfico por dia:** enviadas × abertas.
- **Por aparelho:** Android, iPhone (instalado), computador.
- **Funil de permissão:** viu o convite → aceitou → recusou (eventos `push_on`, `push_denied`).

### 4.2 Por cenário
Tabela com cada regra da seção 3 (V1…LR2): ligada/desligada, enviadas, % abertura e **conversão** (fez a ação esperada em até 72 h, ex.: cadastrou produto depois do LV2, ficou ao vivo depois do LV3). Interruptor para pausar uma regra (gravado em `push_rules`), com confirmação.

### 4.3 Enviar notificação
- **Título:** 1 a 45 caracteres. **Texto:** 1 a 120 caracteres. Contador ao vivo; botão travado fora do limite. (São os tamanhos que aparecem inteiros na maioria dos celulares.)
- **Público:** Todos · Vendedores · Clientes · Rede de Apoio (e, numa fase seguinte, por cidade/UF).
- **Ao tocar, abre:** Mapa · Perfil · Conversas/Chamados · Início.
- **Prévia** de como fica no Android e no iPhone.
- **"Testar em mim"** (envia só para o próprio aparelho). **Todos os Super Admins podem enviar** (decisão do dono).
- **Confirmação** mostrando o alcance: "Vai chegar a 132 pessoas com push ligado e aparecer no sino de 410."
- **Limites:** no máximo 4 envios por dia somando todos os admins (pensando em Todos + vendedores, clientes e Rede de Apoio); cada pessoa recebe no máximo 1 por dia e 3 por semana (o resto vai só para o sino); não envia entre 21h e 6h (recusado, com aviso). Respeita quem desligou "Novidades".
- Cada envio também vira aviso no sino (tipo `admin`), para quem não tem push.

### 4.4 Histórico (de todos os admins)
Lista do mais recente para o mais antigo: data e hora, **quem enviou**, público, título, texto, alcance, entregues, abertas. Somente leitura: envio não se apaga nem se edita (registro para os sócios). Filtro por admin e por público.

## 5. Privacidade e cuidados

- O push leva o mínimo: título, texto curto e a tela de destino. Com "mostrar texto das mensagens" desligado, a mensagem aparece como "Nova mensagem de Ana".
- Consentimento registrado (quando ligou/desligou); desligar é sempre de um toque, em Perfil → Notificações.
- Notificações de conta e segurança (S1, V5, e S2 quando existir) não podem ser desligadas, mas também não são propaganda.
- Nenhuma posição do cliente passa a ser guardada para o push (o C6 fica para decisão futura justamente por isso).
- Nada de cobrança/Mercado Pago entra antes da sua confirmação (S2 depende disso).

## 6. Fases

| Fase | Entrega | Depende de |
|---|---|---|
| 0 | Decisões (seção 7, respondidas em 19/12/2026) e telas no board "Para aprovar": ativar notificações no fim do cadastro, Perfil → Notificações, menu hambúrguer do admin, aba Notificações e envio (celular e computador). **Feito; aguardando aprovação.** | — |
| 1 | Base: chaves VAPID, migração `push_base`, Edge Function `push-enviar`, `sw.js`, `app-push.js`, Perfil → Notificações. Passam a ir por push os avisos que **já existem** (V1, V2, C1, C2, S1, AD1, AD2) | Seu ok no SQL e na Edge Function |
| 2 | Aba Notificações do admin: visão geral, envio, histórico | Fase 1 |
| 3 | Transacionais novos: V3, V4, V5, C3, C4, C5, R1, R2. **Admin:** tela de ativar e Perfil › Notificações próprios (corrige o admin tratado como Rede de Apoio), AD3, AD5, AD6, AD10–AD14 | Fase 1; telas do admin aprovadas no board |
| 4 | Ciclo de vida (cron) com limites e conversão por regra; resumos LV7, AD4, AD8; AD7, AD9, AD15 — **feita em 19/12/2026** (sem LV4, LC1, LC2, LR2: falta dado; conversão por regra ainda não medida, só envio e abertura) | Fase 1 e 2 |
| 5 | S2 (assinatura, com sua confirmação), C6, LV8, e-mail para quem não tem push | Cobrança ligada; decisão sobre localização |

**Testes:** `specs/push.spec.js` (permissão concedida com `context.grantPermissions(['notifications'])`, inscrição simulada, clique abre a tela certa, preferências) e `specs/admin-notificacoes.spec.js` (limites de caracteres, alcance, histórico com vários admins, celular/tablet/computador). Suíte completa antes de publicar.

## 7. Decisões do dono (19/12/2026)

1. **Horário silencioso:** 21h–8h, exceto transacionais (qualquer hora). Ciclo de vida pode sair a partir das 6h.
2. **Limites:** dependem do tipo, seguindo o padrão de outros apps (seção 3.3).
3. **Envio do admin:** título 45 / texto 120, máx. **4 por dia** somando todos (Todos + 3 tipos de conta; ajustado em 19/12/2026), no máximo 1 por pessoa por dia; **todos os Super Admins podem enviar**.
4. **Texto da mensagem na tela bloqueada:** ligado por padrão.
5. **C5 (vendedor que você chamou saiu para a rota):** ligado por padrão.
6. **Celular do admin:** 5 telas na barra de baixo e o resto no menu hambúrguer (lateral esquerda).
7. **Seguir:** telas da fase 0 no board e SQL da fase 1 preparado para revisão.
8. **Pedido de permissão:** último passo do cadastro, tela inteira com animação de 3 notificações de exemplo, mesmo para quem pulou etapas.

## 8. Andamento (19/12/2026)
- **Fase 0 (telas)** aprovada pelo dono. **Fase 1** pronta: tela de último passo, Perfil › Notificações, service worker, migração aplicada (com `push_live` desligado), Edge Function publicada, chave VAPID pública no app.
- Falta para ligar: guardar `push_function_url` e `push_function_secret` no Vault, testar o envio com uma conta do dono e só então ligar `push_live` (com o ok do dono).
- **Fase 2** (admin) pronta no app e no banco: migração `supabase/migrations/20261219200000_push_admin.sql` aplicada em 19/12/2026 com o ok do dono. Falta testar o envio com um Super Admin logado de verdade. "Por cenário" aparece vazio na conta real até as fases 3 e 4 (avisos automáticos).
- Próximas: fase 3 (transacionais novos e notificações do admin), fase 4 (ciclo de vida e resumos) e fase 5 (assinatura, proximidade, e-mail).
- 19/12/2026: seção "Super Admin recebe" ampliada (AD6–AD15, categorias e Perfil › Notificações do admin) e aprovada. Telas do admin (ativar no celular e no computador, Perfil › Notificações) no board, página "Para aprovar".
- **Fase 3:** pronta em 19/12/2026. SQL `supabase/migrations/20261219300000_push_fase3.sql` **aplicado** (V3, V4, V5, C3, C4, C5, AD3, AD5, AD10–AD14, categorias do admin, horário silencioso na fila; R1 e R2 já existiam) e telas do admin (ativar e Perfil › Notificações) no app. `push_live` segue desligado.
- **Fase 4b e 5 (19/12/2026):** aplicadas LC1, LC2, LR2, LV4, LV8, conversão em 72 h por regra e S2 dormente (travado por `billing_live`). Segredo do envio girado e validado pelo banco. **Adiados por decisão do dono:** C6 (guardar o ponto do chamado) e e-mail (provedor). Falta o teste com aparelho real: ativar em `/app` com conta real, conferir `tc_web_push_subs` e só então, com ok explícito, ligar `push_live`.
- **19/12/2026:** inscrição real recebida (iPhone, Apple Web Push), envio de teste entregue e `push_live` **ligado** com o ok do dono.
- **19/12/2026:** Super Admin real ativou no Chrome do computador (janela central de ativar, como no board) e recebeu push de teste. iPhone e computador funcionando. Falta usar "Nova notificação" na aba.
