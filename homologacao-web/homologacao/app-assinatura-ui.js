/* Telas da assinatura do vendedor: faixa de aviso, acesso pausado, plano, pagamento (Pix e cartão),
 * minha assinatura e o simulador da equipe. A régua e o "gateway" estão em app-assinatura.js. */
(() => {
    const el = id => document.getElementById(id);
    const A = window.TCAssinatura;
    let current = null;      // estado atual (para os bloqueios dos outros módulos)

    const text = (tag, value, className = "") => {
        const node = document.createElement(tag);
        node.textContent = value;
        if (className) node.className = className;
        return node;
    };
    const plural = (n, one, many) => n + " " + (n === 1 ? one : many);
    const metodoNome = sub => sub.method === "card" && sub.card ? sub.card.brand + " final " + sub.card.last4 : sub.method === "pix" ? "Pix" : "Nenhuma ainda";
    const dataConta = new Intl.DateTimeFormat("pt-BR", {
        day: "2-digit", month: "2-digit", year: "numeric", timeZone: "America/Sao_Paulo",
    });

    function paintAccount(sub, st) {
        const status = el("profileAccountStatus");
        status.dataset.active = String(!st.bloqueado);
        status.textContent = st.bloqueado ? "Pausada" : "Ativa";
        const renewal = el("profileAccountRenewal");
        if (!Number.isFinite(st.venceEm) || st.venceEm <= 0) {
            renewal.textContent = "Sem vencimento informado";
            return;
        }
        const date = dataConta.format(st.venceEm);
        const prefix = sub.paidUntil
            ? (st.cancelando || st.code === "cancelado" ? "Fim do acesso em " : st.atraso ? "Venceu em " : "Vence em ")
            : (st.atraso ? "Teste encerrado em " : "Teste até ");
        const days = st.dias > 0 ? " · " + (st.dias === 1 ? "Falta 1 dia" : "Faltam " + st.dias + " dias") : "";
        renewal.textContent = prefix + date + days;
    }

    // `realApi`: assinatura de conta real (só existe quando a cobrança está ligada no servidor). Sem ela, o teste usa o simulador.
    function start(session, realApi) {
        const shell = window.appShell;
        const api = realApi ?? A.mock(session.user.id);
        const events = new AbortController();
        const listen = (node, event, callback) => node.addEventListener(event, callback, { signal: events.signal });
        let sub = null;
        let st = null;
        let payWatch = null;      // id do último pagamento quando abrimos o pagamento; mudou = pagou
        let pixTimer;
        let mode = "pagar";       // "pagar" ou "trocar" (só cartão)
        let busy = false;
        let lastAviso = "";

        // ---------- texto de cada estado ----------
        // Cartão fixo no Perfil (nunca fixo sobre o mapa).
        function faixa() {
            const diaFim = A.dia(st.venceEm || 0);
            const vendas = "100% das vendas ficam com você";
            switch (st.code) {
                case "teste": return { tom: "info", icone: "i-presente", titulo: "Você está no teste grátis", texto: "Aproveite tudo sem pagar nada. Depois, só R$ 49,90 por mês e " + vendas + ".", botao: "Conhecer o plano", acao: openPlano, progresso: st.dias / A.TRIAL_DIAS };
                case "teste_acabando": return { tom: "alerta", icone: "i-relogio", titulo: st.dias <= 1 ? "Último dia de teste grátis" : "Seu teste acaba em " + st.dias + " dias", texto: "Assine agora e continue no mapa sem pausa. Os dias grátis que faltam não se perdem.", botao: "Assinar por R$ 49,90", acao: openPlano, progresso: st.dias / A.TRIAL_DIAS };
                case "vencendo": return { tom: "alerta", icone: "i-pix", titulo: "Sua mensalidade vence em " + plural(st.dias, "dia", "dias"), texto: "Pague o Pix agora e fique tranquilo até o próximo mês.", botao: "Pagar com Pix", acao: () => openPagamento() };
                case "atrasado": return { tom: "atraso", icone: "i-alerta", titulo: "Pagamento pendente", texto: "Venceu em " + diaFim + ". Pague hoje para continuar aparecendo para os clientes.", botao: "Pagar agora", acao: () => openPagamento() };
                case "ultimo_aviso": return { tom: "erro", icone: "i-alerta", titulo: "Em até " + st.horasParaBloquear + "h seu acesso será pausado", texto: "Pague agora e continue vendendo sem interrupção.", botao: "Pagar agora", acao: () => openPagamento() };
                case "ativo": return st.cancelando ? { tom: "info", icone: "i-relogio", titulo: "Assinatura cancelada", texto: "Seu acesso vai até " + diaFim + ". Mudou de ideia? Volte com um toque.", botao: "Reativar assinatura", acao: reativar } : null;
                case "bloqueado": return { tom: "erro", icone: "i-cadeado", titulo: "Seu acesso está pausado", texto: "Você não aparece no mapa até o pagamento cair. Pagou, libera na hora.", botao: "Pagar agora · R$ 49,90", acao: () => el("bloqueioPagar").click() };
                case "cancelado": return { tom: "erro", icone: "i-cadeado", titulo: "Assinatura cancelada", texto: "O período pago terminou. Assine de novo para voltar ao mapa.", botao: "Assinar de novo · R$ 49,90", acao: () => el("bloqueioPagar").click() };
                default: return null;
            }
        }
        function avisos() {
            const dia = A.dia(st.venceEm || 0);
            const list = [];
            const tomDe = id => /^(atrasado|ultimo|bloqueado|cancelado|recusado)/.test(id) ? "danger" : /^(acabando|vencendo)/.test(id) ? "warning" : /^pago/.test(id) ? "success" : "info";
            const regularizar = realApi
                ? { label: "Falar com o suporte pelo WhatsApp", href: el("assinaturaSuporte").href }
                : { label: "Simular regularização", open: () => openPagamento() };
            const push = (id, icon, title, body, at = Date.now(), action) => list.push({
                id: "bill-" + id, tom: tomDe(id), icon, title, text: body, at, go: "perfil", action,
            });
            if (sub.paidUntil && !st.cancelando && st.dias > 0 && st.dias <= A.AVISO_VENCIMENTO_DIAS) {
                push("vencendo-" + st.venceEm, "i-relogio", "Sua mensalidade vence em " + plural(st.dias, "dia", "dias"),
                    "Vencimento em " + dataConta.format(st.venceEm) + ".", undefined, regularizar);
            }
            switch (st.code) {
                case "teste": push("teste-" + dia, "i-relogio", "Teste grátis até " + dia, "Depois, R$ 49,90 por mês, sem comissão por venda."); break;
                case "teste_acabando": push("acabando-" + st.dias, "i-relogio", st.dias <= 1 ? "Seu teste termina hoje" : "Seu teste termina em " + st.dias + " dias", "Assine para continuar aparecendo no mapa."); break;
                case "atrasado": push("atrasado-" + st.venceEm, "i-alerta", "Pagamento pendente", "Regularize sua mensalidade para continuar usando o app.", st.venceEm, regularizar); break;
                case "ultimo_aviso": push("ultimo-" + st.venceEm, "i-alerta", "Em até " + st.horasParaBloquear + "h você perde o acesso", "Regularize sua mensalidade para continuar usando o app.", undefined, regularizar); break;
                case "bloqueado": push("bloqueado-" + st.venceEm, "i-cadeado", "Acesso pausado", "Regularize sua mensalidade para voltar ao mapa.", st.venceEm + A.BLOQUEIO_HORAS * 3_600_000, regularizar); break;
                case "cancelado": push("cancelado-" + dia, "i-cadeado", "Assinatura cancelada", "Assine de novo quando quiser voltar.", st.venceEm); break;
            }
            const last = sub.payments[0];
            if (last && Date.now() - last.at < 3 * 86_400_000) push("pago-" + last.id, "i-check", "Pagamento confirmado", "Próxima cobrança em " + A.dia(sub.paidUntil) + ".", last.at);
            if (sub.declinedAt && Date.now() - sub.declinedAt < 3 * 86_400_000) push("recusado-" + sub.declinedAt, "i-alerta", "Cartão recusado", "O banco recusou o cartão. Tente outro ou pague com Pix.", sub.declinedAt);
            return list;
        }

        // ---------- pintura ----------
        function repaint() {
            if (!st) return;
            const f = faixa();
            const bar = el("faixaAssinatura");
            bar.hidden = !f;
            if (f) {
                bar.dataset.tom = f.tom;
                el("faixaIcone").setAttribute("href", "#" + f.icone);
                el("faixaTitulo").textContent = f.titulo;
                el("faixaTexto").textContent = f.texto;
                el("faixaBarra").hidden = f.progresso == null;
                if (f.progresso != null) {
                    el("faixaProgresso").style.width = Math.max(4, Math.min(100, f.progresso * 100)) + "%";
                    el("faixaDias").textContent = plural(st.dias, "dia grátis restante", "dias grátis restantes") + " de " + A.TRIAL_DIAS;
                }
                el("faixaBotao").textContent = f.botao;
                el("faixaBotao").onclick = f.acao;
            }
            el("acessoPausado").hidden = !(st.bloqueado && shell.view !== "perfil");
            el("dashboard").toggleAttribute("data-bloqueado", st.bloqueado);
        }
        function paint(next) {
            sub = next;
            const before = current?.code;
            st = A.estado(sub);
            current = st;
            document.body.dataset.assinatura = st.code;
            paintAccount(sub, st);
            const valor = {
                teste: "Teste · " + plural(st.dias ?? 0, "dia", "dias"), teste_acabando: "Teste · " + plural(st.dias ?? 0, "dia", "dias"),
                ativo: st.cancelando ? "Cancelada" : "Em dia", vencendo: "Vence em " + plural(st.dias ?? 0, "dia", "dias"),
                atrasado: "Pendente", ultimo_aviso: "Pendente", bloqueado: "Pausada", cancelado: "Cancelada",
            }[st.code];
            el("profileSubValue").textContent = valor;
            if (st.bloqueado) {
                const cancelado = st.code === "cancelado";
                el("bloqueioTitulo").textContent = cancelado ? "Sua assinatura foi cancelada" : "Seu acesso está pausado";
                el("bloqueioTexto").textContent = cancelado
                    ? "O período que você pagou terminou. Assine de novo para voltar ao mapa, receber chamados e editar seus produtos."
                    : "Não conseguimos confirmar o pagamento de R$ 49,90. Por enquanto você não aparece no mapa, não recebe chamados e não edita produtos. Pagou, libera na hora.";
                el("bloqueioPagar").textContent = cancelado ? "Assinar de novo · R$ 49,90" : "Pagar agora · R$ 49,90";
            }
            repaint();
            // Avisos do sino (mesmo formato dos avisos do app).
            const list = avisos();
            const signature = JSON.stringify(list.map(item => [item.id, item.title, item.text]));
            if (signature !== lastAviso) { lastAviso = signature; document.dispatchEvent(new CustomEvent("tc:avisos-extra", { detail: list })); }
            // O bloqueio entrou agora: os módulos de rota e conversa param.
            if (before !== st.code) document.dispatchEvent(new CustomEvent("tc:assinatura", { detail: { code: st.code, bloqueado: st.bloqueado } }));
            if (payWatch !== null && sub.payments[0] && sub.payments[0].id !== payWatch) paid(sub.payments[0]);
            avisoFinal();
            if (shell.sheet.current === "assinatura") renderAssinatura();
        }

        // ---------- plano ----------
        function comparar() {
            const value = Number(String(el("planoVendas").value).replace(/\D/g, ""));
            const out = el("planoComparacao");
            if (!value) { out.textContent = "Digite um valor para comparar com uma comissão de 20% por venda (exemplo)."; return; }
            const comissao = value * 0.2 * 100;
            const diff = comissao - A.PRECO_CENTAVOS;
            out.textContent = diff > 0
                ? "Vendendo " + A.brl(value * 100) + ", uma comissão de 20% custaria " + A.brl(comissao) + ". Aqui são " + A.brl(A.PRECO_CENTAVOS) + ": sobram " + A.brl(diff) + " no seu bolso."
                : "Vendendo " + A.brl(value * 100) + ", uma comissão de 20% custaria " + A.brl(comissao) + ". A taxa fixa compensa a partir de " + A.brl(A.PRECO_CENTAVOS * 5) + " por mês.";
        }
        // Mini LP em tela cheia. Tem entrada no histórico para o botão voltar do celular fechar só ela.
        let lpAberta = false;
        let afterLp = null;
        function openPlano() {
            if (lpAberta) return;
            el("planoVendas").value = "";
            comparar();
            const trial = st.code === "teste" || st.code === "teste_acabando";
            el("lpSub").textContent = trial ? "15 dias grátis. Sem comissão por venda." : "Sem comissão por venda. Cancele quando quiser.";
            el("planoNota").textContent = trial
                ? "Você não perde nenhum dia: o teste vai até " + A.dia(st.venceEm) + " e a cobrança só começa depois."
                : "";
            el("planoAssinar").textContent = st.bloqueado ? "Assinar de novo por R$ 49,90/mês" : "Assinar por R$ 49,90/mês";
            shell.sheet.close();
            // Espera a folha terminar de voltar no histórico antes de empilhar a LP.
            shell.sheet.afterClose(() => {
                lpAberta = true;
                history.pushState({ lp: true }, "", location.href);
                el("planoLp").hidden = false;
                el("planoLp").querySelector(".lp-rolagem").scrollTop = 0;
                el("lpAgoraNao").focus({ preventScroll: true });
            });
        }
        function finishLp() {
            lpAberta = false;
            el("planoLp").hidden = true;
            const next = afterLp;
            afterLp = null;
            next?.();
        }
        // after: o que fazer quando a LP já tiver saído do histórico (evita corrida com a folha de pagamento).
        function closeLp(after) {
            if (!lpAberta) { after?.(); return; }
            afterLp = after ?? null;
            if (history.state?.lp) history.back(); else finishLp();
        }
        function assinarDaLp() { closeLp(() => abrirPagamento()); }

        // Aviso em folha, só quando falta menos de 24h (último dia do teste ou aviso final). Uma vez por situação.
        const mostrados = new Set();
        function avisoFinal() {
            const ultimoDiaTeste = st.code === "teste_acabando" && st.dias <= 1;
            if (!(st.code === "ultimo_aviso" || ultimoDiaTeste)) return;
            const id = st.code + ":" + st.venceEm;
            if (mostrados.has(id) || sessionStorage.getItem("tc_ass_aviso_" + id)) return;
            if (shell.sheet.current !== null || lpAberta || el("dashboard").hidden) return;
            mostrados.add(id);
            try { sessionStorage.setItem("tc_ass_aviso_" + id, "1"); } catch {}
            const pane = document.querySelector('[data-pane="aviso-assinatura"]');
            pane.dataset.tom = st.code === "ultimo_aviso" ? "erro" : "alerta";
            if (st.code === "ultimo_aviso") {
                el("avisoTitulo").textContent = "Em até " + st.horasParaBloquear + "h seu acesso será pausado";
                el("avisoTexto").textContent = "Seu pagamento está pendente. Pague agora para continuar aparecendo no mapa e recebendo chamados.";
                el("avisoAcao").textContent = "Pagar agora";
                avisoAcao = () => openPagamento();
            } else {
                el("avisoTitulo").textContent = "Seu teste grátis termina hoje";
                el("avisoTexto").textContent = "Assine para continuar aparecendo no mapa e recebendo chamados. São R$ 49,90 por mês, sem comissão por venda.";
                el("avisoAcao").textContent = "Ver plano";
                avisoAcao = openPlano;
            }
            shell.sheet.open("aviso-assinatura", st.code === "ultimo_aviso" ? "Pagamento pendente" : "Teste grátis");
        }
        let avisoAcao = () => {};

        // ---------- pagamento ----------
        function setMetodo(metodo) {
            for (const button of el("payMethod").children) button.setAttribute("aria-checked", String(button.dataset.metodo === metodo));
            el("payPix").hidden = metodo !== "pix";
            el("payCard").hidden = metodo !== "card";
            el("cardPagar").textContent = mode === "trocar" ? "Salvar cartão" : "Pagar R$ 49,90";
        }
        function resetPix() {
            clearInterval(pixTimer);
            el("payPixCaixa").hidden = true;
            el("payPixGerar").hidden = false;
            el("payPixQr").replaceChildren();
        }
        function openPagamento(how = "pagar", metodo = "pix") { closeLp(() => abrirPagamento(how, metodo)); }
        function abrirPagamento(how = "pagar", metodo = "pix") {
            mode = how;
            payWatch = how === "pagar" ? (sub.payments[0]?.id ?? "") : null;
            resetPix();
            el("payCard").reset();
            // Teste: o cartão que aprova já vem preenchido (pagamento simulado).
            if (document.body.matches("[data-demo-access=enabled]")) {
                el("cardNumber").value = A.CARTAO_OK;
                el("cardExpiry").value = "12/" + String((new Date().getFullYear() + 3) % 100).padStart(2, "0");
                el("cardCvv").value = "123";
                el("cardName").value = "Maria da Silva";
                el("cardCpf").value = "529.982.247-25";
            }
            el("cardErro").hidden = true;
            el("payMethod").hidden = how === "trocar";
            el("payPixTexto").textContent = "Pague pelo app do seu banco. A confirmação chega sozinha, em segundos.";
            setMetodo(how === "trocar" ? "card" : metodo);
            shell.sheet.open("pagamento", how === "trocar" ? "Trocar cartão" : "Pagamento");
        }
        async function gerarPix() {
            if (busy) return;
            busy = true;
            el("payPixGerar").disabled = true;
            try {
                const pix = await api.pagarPix();
                el("payPixQr").innerHTML = pix.qr;
                el("payPixCodigo").value = pix.code;
                el("payPixCaixa").hidden = false;
                el("payPixGerar").hidden = true;
                const tick = () => {
                    const left = Math.max(0, pix.expiresAt - Date.now());
                    el("payPixEspera").textContent = left
                        ? "Aguardando o pagamento… expira em " + String(Math.floor(left / 60000)).padStart(2, "0") + ":" + String(Math.floor(left / 1000) % 60).padStart(2, "0")
                        : "Este Pix expirou. Gere outro.";
                };
                tick();
                clearInterval(pixTimer);
                pixTimer = setInterval(tick, 1000);
            } catch (error) { shell.toast(error.message, true); }
            finally { busy = false; el("payPixGerar").disabled = false; }
        }
        async function copiarPix() {
            try { await navigator.clipboard.writeText(el("payPixCodigo").value); shell.toast("Código copiado."); }
            catch { el("payPixCodigo").select(); shell.toast("Selecione e copie o código."); }
        }
        function paid(payment) {
            payWatch = null;
            resetPix();
            el("pagoValor").textContent = A.brl(payment.amountCents);
            el("pagoMetodo").textContent = metodoNome(payment);
            el("pagoProxima").textContent = A.dia(payment.validUntil || sub.paidUntil);
            // Fecha a folha de pagamento e mostra a tela cheia de aprovado (com o próprio passo no histórico).
            shell.sheet.close("pagamento");
            shell.sheet.afterClose(() => {
                history.pushState({ pago: true }, "", location.href);
                pagoAberto = true;
                el("pagoTela").hidden = false;
                el("pagoOk").focus({ preventScroll: true });
            });
        }
        let pagoAberto = false;
        function fecharPago(viaHistorico = false) {
            if (!pagoAberto) return;
            pagoAberto = false;
            el("pagoTela").hidden = true;
            if (!viaHistorico && history.state?.pago) history.back();
        }
        async function pagarCartao(event) {
            event.preventDefault();
            if (busy) return;
            const card = { number: el("cardNumber").value, expiry: el("cardExpiry").value, cvv: el("cardCvv").value, name: el("cardName").value, cpf: el("cardCpf").value };
            const erro = el("cardErro");
            erro.hidden = true;
            busy = true;
            el("cardPagar").disabled = true;
            el("cardPagar").setAttribute("aria-busy", "true");
            try {
                if (mode === "trocar") {
                    await api.trocarCartao(card);
                    shell.sheet.close("pagamento");
                    shell.toast("Cartão atualizado.");
                } else {
                    const payment = await api.pagarCartao(card);
                    if (payWatch !== null) paid(payment);
                }
            } catch (error) {
                erro.textContent = error.message;
                erro.hidden = false;
            } finally { busy = false; el("cardPagar").disabled = false; el("cardPagar").removeAttribute("aria-busy"); }
        }

        // ---------- minha assinatura ----------
        function renderAssinatura() {
            const selo = el("assinSelo");
            const tom = { ativo: "ok", teste: "ok", teste_acabando: "alerta", vencendo: "alerta", atrasado: "alerta", ultimo_aviso: "erro", bloqueado: "erro", cancelado: "erro" }[st.code];
            selo.className = "selo " + tom;
            selo.textContent = { teste: "Teste grátis", teste_acabando: "Teste acabando", ativo: st.cancelando ? "Cancelada" : "Em dia", vencendo: "Vence em breve", atrasado: "Pagamento pendente", ultimo_aviso: "Último aviso", bloqueado: "Acesso pausado", cancelado: "Cancelada" }[st.code];
            const titulo = { teste: "Faltam " + plural(st.dias ?? 0, "dia", "dias") + " de teste", teste_acabando: "Faltam " + plural(st.dias ?? 0, "dia", "dias") + " de teste",
                ativo: st.cancelando ? "Acesso até " + A.dia(st.venceEm || 0) : "Próxima cobrança em " + A.dia(st.venceEm || 0), vencendo: "Vence em " + A.dia(st.venceEm || 0),
                atrasado: "Pendente desde " + A.dia(st.venceEm || 0), ultimo_aviso: "Em até " + st.horasParaBloquear + "h o acesso é pausado", bloqueado: "Acesso pausado", cancelado: "Assinatura cancelada" }[st.code];
            el("assinTitulo").textContent = titulo;
            el("assinTexto").textContent = (st.code === "teste" || st.code === "teste_acabando")
                ? "Depois do teste: R$ 49,90 por mês, sem comissão por venda."
                : "R$ 49,90 por mês, sem comissão por venda.";
            const actions = el("assinAcoes");
            const button = (label, kind, action) => { const b = text("button", label, "btn " + kind + " cheio"); b.type = "button"; b.addEventListener("click", action); return b; };
            const buttons = [];
            if (st.code === "teste" || st.code === "teste_acabando") buttons.push(button("Assinar agora", "brand", openPlano));
            else if (st.bloqueado) buttons.push(button(st.code === "cancelado" ? "Assinar de novo" : "Pagar agora", "brand", () => openPagamento()));
            else if (st.cancelando) buttons.push(button("Reativar assinatura", "brand", reativar));
            else if (st.atraso || st.code === "vencendo") buttons.push(button("Pagar agora", "brand", () => openPagamento()));
            if (sub.paidUntil && !st.bloqueado) buttons.push(button("Trocar forma de pagamento", "claro", () => openPagamento("trocar")));
            actions.replaceChildren(...buttons);
            el("assinMetodo").textContent = metodoNome(sub);
            const history = sub.payments.map(payment => {
                const li = document.createElement("li");
                const left = document.createElement("div");
                left.append(text("b", A.brl(payment.amountCents)), text("small", new Date(payment.at).toLocaleDateString("pt-BR") + " · " + (payment.method === "pix" ? "Pix" : (payment.card?.brand ?? "Cartão") + " final " + (payment.card?.last4 ?? ""))));
                li.append(left, text("span", "Pago", "selo ok"));
                return li;
            });
            if (!history.length) history.push(text("li", "Nenhum pagamento ainda.", "pagamentos-vazio"));
            el("assinHistorico").replaceChildren(...history);
            el("assinCancelar").hidden = !(sub.paidUntil > Date.now() && !sub.cancelAt);
        }
        function openAssinatura() { renderAssinatura(); shell.sheet.open("assinatura", "Minha assinatura"); }
        async function cancelar() {
            const ok = await shell.confirm({ title: "Cancelar assinatura?", text: "Você continua com acesso até " + A.dia(sub.paidUntil) + ", que é o fim do período já pago. Depois disso o app fica pausado.", ok: "Cancelar assinatura" });
            if (!ok) return;
            try { await api.cancelar(); shell.toast("Assinatura cancelada."); } catch (error) { shell.toast(error.message, true); }
        }
        async function reativar() {
            try { await api.reativar(); shell.sheet.close("assinatura"); shell.toast("Assinatura reativada."); } catch (error) { shell.toast(error.message, true); }
        }

        // ---------- ligações ----------
        el("profileBilling").hidden = false;
        el("profileSim").hidden = !document.body.matches("[data-demo-access=enabled]");
        listen(el("profileSub"), "click", openAssinatura);
        listen(el("planoVendas"), "input", comparar);
        listen(el("planoAssinar"), "click", assinarDaLp);
        listen(el("lpFechar"), "click", () => closeLp());
        listen(el("lpAgoraNao"), "click", () => closeLp());
        listen(el("avisoAcao"), "click", () => avisoAcao());
        listen(window, "popstate", () => { if (lpAberta && !history.state?.lp) finishLp(); });
        listen(window, "popstate", () => { if (pagoAberto && !history.state?.pago) fecharPago(true); });
        listen(el("pagoOk"), "click", () => fecharPago());
        listen(document, "keydown", event => { if (event.key === "Escape" && pagoAberto) fecharPago(); });
        listen(document, "keydown", event => { if (event.key === "Escape" && lpAberta && shell.sheet.current === null) closeLp(); });
        listen(el("payMethod"), "click", event => { const b = event.target.closest("[data-metodo]"); if (b) setMetodo(b.dataset.metodo); });
        listen(el("payPixGerar"), "click", gerarPix);
        listen(el("payPixCopiar"), "click", copiarPix);
        listen(el("payPixSimular"), "click", () => api.simularPixPago().catch(error => shell.toast(error.message, true)));
        listen(el("payCard"), "submit", pagarCartao);
        listen(el("assinCancelar"), "click", cancelar);
        listen(el("bloqueioPagar"), "click", () => openPagamento());
        listen(el("bloqueioPerfil"), "click", () => shell.go("perfil"));
        listen(el("profileSim"), "click", async event => {
            const b = event.target.closest("[data-sim]");
            if (!b) return;
            try {
                await api.simular(b.dataset.sim);
                shell.toast("Simulação aplicada.");
                // Mostra o resultado: o Bloqueado vai para a Rota (tela de acesso pausado); os demais sobem até o cartão.
                if (b.dataset.sim === "bloqueado") shell.go("mapa");
                else {
                    const reduzir = matchMedia("(prefers-reduced-motion: reduce)").matches;
                    document.querySelector('.tela[data-view="perfil"]')?.scrollTo({ top: 0, behavior: reduzir ? "auto" : "smooth" });
                }
            } catch (error) { shell.toast(error.message, true); }
        });
        listen(document, "app:sheetclose", event => {
            if (event.detail.pane === "pagamento") { payWatch = null; resetPix(); }
        });
        // Máscaras: cartão, validade e CPF.
        listen(el("cardNumber"), "input", event => { event.target.value = event.target.value.replace(/\D/g, "").slice(0, 19).replace(/(.{4})/g, "$1 ").trim(); });
        listen(el("cardExpiry"), "input", event => { const d = event.target.value.replace(/\D/g, "").slice(0, 4); event.target.value = d.length > 2 ? d.slice(0, 2) + "/" + d.slice(2) : d; });
        listen(el("cardCvv"), "input", event => { event.target.value = event.target.value.replace(/\D/g, "").slice(0, 4); });
        listen(el("cardCpf"), "input", event => {
            const d = event.target.value.replace(/\D/g, "").slice(0, 11);
            event.target.value = d.replace(/^(\d{3})(\d)/, "$1.$2").replace(/^(\d{3})\.(\d{3})(\d)/, "$1.$2.$3").replace(/\.(\d{3})(\d)/, ".$1-$2");
        });
        const offView = shell.onView(repaint);
        const unwatch = api.watch(paint);

        return () => {
            events.abort();
            offView();
            unwatch();
            clearInterval(pixTimer);
            api.dispose();
            current = null;
            delete document.body.dataset.assinatura;
            if (lpAberta) { afterLp = null; finishLp(); }
            el("faixaAssinatura").hidden = true;
            el("acessoPausado").hidden = true;
            el("profileBilling").hidden = true;
            el("profileSim").hidden = true;
                el("dashboard").removeAttribute("data-bloqueado");
            document.dispatchEvent(new CustomEvent("tc:avisos-extra", { detail: [] }));
            for (const pane of ["aviso-assinatura", "pagamento", "assinatura"]) shell.sheet.close(pane);
            fecharPago();
        };
    }

    window.TCAssinaturaUi = {
        start,
        // Os outros módulos (rota, conversa, produtos) perguntam antes de agir.
        bloqueado: () => Boolean(current?.bloqueado),
        aviso() { window.appShell.toast("Seu acesso está pausado. Pague a assinatura para continuar.", true); },
    };
})();
