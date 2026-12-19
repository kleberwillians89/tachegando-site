/*
 * Notificações push (Web Push, sem app nativo).
 *  - TCPush.ultimoPasso(): tela inteira que fecha o cadastro (vendedor, cliente e Rede de Apoio).
 *  - TCPush.conectar(): linha "Notificações" do Perfil e a folha com as categorias.
 * Perfis de teste (/homologacao): permissão do navegador de verdade, mas inscrição e preferências só no navegador.
 * Conta real (/app): inscreve com a chave VAPID pública (TCRealConfig.vapidPublicKey) e grava por app_push_*.
 * Sem a chave, ou com o interruptor do servidor desligado, a conta real não pede nada.
 */
(() => {
    const el = id => document.getElementById(id);
    const store = {
        get(k) { try { return localStorage.getItem(k); } catch { return null; } },
        set(k, v) { try { localStorage.setItem(k, v); } catch { /* sem armazenamento */ } },
    };
    const DIAS14 = 14 * 864e5;
    const CATEGORIAS = [
        ["chamados", "Chamados e mensagens", "Quando alguém chamar ou responder."],
        ["pedidos", "Pedidos", "Combinados e recebimentos confirmados."],
        ["rota", "Rota e proximidade", "Vendedor a caminho ou por perto."],
        ["dicas", "Dicas para vender mais", "Lembretes e resumo da semana."],
        ["novidades", "Novidades do Tá Chegando", "Avisos da equipe, poucas vezes por semana."],
    ];
    const CATEGORIAS_ADMIN = [
        ["cadastros", "Cadastros", "Novo vendedor, empresa pedindo entrada ou esperando análise há mais de 48 h, primeiro vendedor numa cidade nova."],
        ["resumos", "Resumo do dia", "Às 8h: cadastros, ao vivo, chamados e recebidos de ontem. Inclui os marcos da rede."],
        ["resumos_semana", "Resumo da semana", "Segunda, 9h: crescimento e uso da semana."],
        ["admins", "Atividade dos admins", "Quando outro admin enviar uma notificação, suspender uma conta ou analisar uma empresa."],
        ["novidades", "Novidades do Tá Chegando", "Recados da equipe."],
        ["alertas", "Alertas do sistema", "Push falhando ou parado e erros no cadastro acima do normal. Sempre ligado.", true],
    ];
    const EXEMPLOS = {
        vendor: [["Novo chamado de Ana", "Pediu para você passar."], ["Ana enviou uma mensagem", "“Tem tapioca de queijo hoje?”"], ["Ana confirmou o recebimento", "Venda registrada. Bom trabalho!"]],
        consumer: [["Tapioca da Zefa começou a rota", "Está a poucos minutos de você."], ["Açaí do Zé respondeu", "“Tô chegando!”"], ["Açaí do Zé está a caminho", "Acompanhe pelo mapa."]],
        admin: [["Novo vendedor: Açaí do Zé", "Acabou de se cadastrar em Campinas."], ["Oficina Boa Vista pediu entrada", "Confira e aprove na Rede de Apoio."], ["Ontem na rede", "6 cadastros, 14 ao vivo, 32 chamados, 21 recebidos."]],
        support: [["Sua empresa está na Rede de Apoio", "Vendedores já podem encontrar você."], ["Vendedor pediu apoio", "Veja quem está perto da sua empresa."], ["Novidade para a Rede", "Confira o que mudou no Tá Chegando."]],
    };
    const TITULOS = {
        vendor: ["Saiba na hora quando chamarem você", "Avisamos de chamados, mensagens e vendas confirmadas, mesmo com o app fechado."],
        consumer: ["Saiba quando o vendedor estiver chegando", "Avisamos quando ele responder, sair para a rota e estiver a caminho de você."],
        admin: ["Acompanhe a rede de onde estiver", "Avisamos de novos cadastros, empresas esperando análise, o resumo do dia e alertas do sistema, mesmo com o app fechado."],
        support: ["Saiba quando a Rede de Apoio precisar de você", "Avisamos de pedidos de apoio e novidades da sua empresa, mesmo com o app fechado."],
    };

    // ---------- ambiente ----------
    const ua = navigator.userAgent || "";
    const ios = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    const android = /Android/i.test(ua);
    const embutido = /; wv\)|FBAN|FBAV|Instagram|WhatsApp|Line\/|TikTok|Snapchat|Twitter|MicroMessenger/i.test(ua);
    const instalado = () => matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
    const suporte = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
    const permissao = () => ("Notification" in window ? Notification.permission : "denied");
    let instalacao = null; // beforeinstallprompt, guardado para o botão "Instalar o app"
    window.addEventListener("beforeinstallprompt", e => { e.preventDefault(); instalacao = e; });
    window.addEventListener("appinstalled", () => { instalacao = null; });

    // ---------- estado por conta ----------
    function ler(id) {
        try { return { desligadas: [], mostrarTexto: true, ligado: false, ...JSON.parse(store.get("tc_push:" + id) || "{}") }; } catch { return { desligadas: [], mostrarTexto: true, ligado: false }; }
    }
    function gravar(id, estado) { store.set("tc_push:" + id, JSON.stringify(estado)); }

    function chave64(b64) {
        const base = (b64 + "=".repeat((4 - b64.length % 4) % 4)).replace(/-/g, "+").replace(/_/g, "/");
        return Uint8Array.from(atob(base), c => c.charCodeAt(0));
    }
    function buffer64(buf) {
        return btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    }
    async function registro() {
        return (await navigator.serviceWorker.getRegistration(location.pathname.startsWith("/app") ? "/app" : "/homologacao"))
            || (await navigator.serviceWorker.ready);
    }

    // Pode pedir? Conta real precisa de chave pública e do interruptor ligado no servidor (app_push_prefs responde).
    function chavePublica() { return window.TCRealConfig?.vapidPublicKey || ""; }
    async function disponivelReal(client) {
        if (!chavePublica()) return false;
        try { const { data, error } = await client.rpc("app_push_prefs", { p_data: null }); return !error && !!data; } catch { return false; }
    }

    // Pede a permissão e inscreve. Devolve "ativo" | "negado" | "falhou".
    async function ativar(ctx) {
        if (!suporte()) return "falhou";
        let resultado;
        try { resultado = await Notification.requestPermission(); } catch { return "falhou"; }
        if (resultado !== "granted") return "negado";
        const estado = ler(ctx.user.id);
        if (ctx.client) {
            try {
                const reg = await registro();
                let sub = await reg.pushManager.getSubscription();
                if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: chave64(chavePublica()) });
                const { error } = await ctx.client.rpc("app_push_subscribe", {
                    p_endpoint: sub.endpoint, p_p256dh: buffer64(sub.getKey("p256dh")), p_auth: buffer64(sub.getKey("auth")),
                    p_platform: ios ? "ios" : android ? "android" : "desktop",
                });
                if (error) throw error;
            } catch { return "falhou"; }
        }
        estado.ligado = true;
        gravar(ctx.user.id, estado);
        return "ativo";
    }
    async function desativar(ctx) {
        const estado = ler(ctx.user.id);
        estado.ligado = false;
        gravar(ctx.user.id, estado);
        if (!ctx.client || !suporte()) return;
        try {
            const sub = await (await registro()).pushManager.getSubscription();
            if (sub) { await ctx.client.rpc("app_push_unsubscribe", { p_endpoint: sub.endpoint }); await sub.unsubscribe(); }
        } catch { /* o servidor limpa sozinho quando o endereço expira */ }
    }
    async function gravarPrefs(ctx, estado) {
        gravar(ctx.user.id, estado);
        if (!ctx.client) return;
        try {
            await ctx.client.rpc("app_push_prefs", { p_data: { off: estado.desligadas, show_text: estado.mostrarTexto } });
        } catch { /* fica salvo no aparelho e vai na próxima */ }
    }
    async function exemplo(tipo) {
        const [titulo, texto] = (EXEMPLOS[tipo] ?? EXEMPLOS.consumer)[0];
        try {
            const reg = await registro();
            await reg.showNotification(titulo, { body: texto, icon: "/icon-192.png", badge: "/icon-192.png", tag: "tc-exemplo", data: { url: "/homologacao" } });
        } catch { /* sem permissão ou sem service worker */ }
    }

    // ---------- tela inteira do último passo ----------
    const ICONE_PINO = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 21s-7-6.2-7-11.5A7 7 0 0119 9.5C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/></svg>';
    const ICONE_SINO = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 8a6 6 0 0112 0c0 7 3 8 3 8H3s3-1 3-8"/><path d="M10 20a2 2 0 004 0"/></svg>';
    const ICONE_OK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12l5 5L20 7"/></svg>';
    const SELO = '<span class="push-selo" role="img" aria-label="Último passo do cadastro"><svg width="64" height="18" viewBox="0 0 92 26" fill="none" aria-hidden="true"><path d="M5 20 C20 20 24 6 40 8 S62 20 76 11" stroke="#FFF7EF" stroke-width="2" stroke-linecap="round" stroke-dasharray="1 5"/><circle cx="5" cy="20" r="3" fill="#FFF7EF"/><circle cx="40" cy="8" r="3" fill="#FFF7EF"/><circle cx="58" cy="17" r="3" fill="#FFF7EF"/><path d="M83 3a6 6 0 016 6c0 5-6 12-6 12s-6-7-6-12a6 6 0 016-6z" fill="#BB4938"/><circle cx="83" cy="9" r="2.2" fill="#FFF7EF"/></svg><span>quase lá</span></span>';
    const esc = t => String(t).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

    // Qual variante da tela? "ativar" | "ios-instalar" | "android-instalar" | null (não mostra).
    async function variante(ctx) {
        if (!suporte() && !(ios && !instalado())) return null;
        if (ctx.client && !(await disponivelReal(ctx.client)) ) return null;
        if (permissao() === "granted") return null;
        if (ios && !instalado()) return "ios-instalar";
        if (!ios && !suporte()) return null;
        if (android && !instalado() && !embutido && instalacao) return "android-instalar";
        if (embutido) return null;
        return "ativar";
    }

    function ultimoPasso(ctx) {
        return new Promise(async resolve => {
            let v;
            try { v = ctx.forcar ?? await variante(ctx); } catch { v = null; }
            if (!v) { resolve(); return; }
            const tipo = EXEMPLOS[ctx.kind] ? ctx.kind : "consumer";
            const [h1, lede] = TITULOS[tipo];
            const cards = EXEMPLOS[tipo].map(([t, x], i) =>
                `<li class="push-card push-c${i + 1}"><span class="push-card-ico">${ICONE_PINO}</span><span class="push-card-tx"><span class="push-card-topo"><span>Tá Chegando</span><span>agora</span></span><b>${esc(t)}</b><span>${esc(x)}</span></span></li>`).join("");
            const raiz = document.createElement("section");
            raiz.className = "push-tela";
            raiz.setAttribute("role", "dialog");
            raiz.setAttribute("aria-modal", "true");
            raiz.setAttribute("aria-labelledby", "pushTitulo");
            const ios1 = v === "ios-instalar";
            const and1 = v === "android-instalar";
            const titulo = ios1 ? "No iPhone, instale o app para receber avisos" : and1 ? "Instale o app e receba os avisos na hora" : h1;
            const texto = ios1 ? "A Apple só entrega notificações de apps na Tela de Início." : and1 ? "Um toque e o Tá Chegando fica na tela do seu celular, como um app." : lede;
            let corpo = "";
            if (ios1) corpo = '<ol class="push-passos">' + ["Toque em <b>Compartilhar</b> no Safari", "Escolha <b>Adicionar à Tela de Início</b>", "Abra o Tá Chegando pelo ícone e ative"].map((t, i) => `<li><span class="push-num">${i + 1}</span><span>${t}</span></li>`).join("") + "</ol>";
            if (and1) corpo = '<ul class="push-passos">' + ["Abre pelo ícone, sem a barra do navegador", "Avisos com o nome Tá Chegando", "Mais rápido para ficar ao vivo ou chamar"].map(t => `<li><span class="push-ok">${ICONE_OK}</span><span>${t}</span></li>`).join("") + "</ul>";
            const prim = ios1 ? "Entendi" : and1 ? "Instalar o app" : "Ativar notificações";
            const sec = ios1 ? "Agora não" : and1 ? "Agora não, só ativar os avisos" : "Agora não";
            raiz.innerHTML =
                `<div class="push-janela"><div class="push-topo"><span class="push-marca">tá chegando</span>${tipo === "admin" ? "" : SELO}` +
                `<ul class="push-lista" aria-label="Exemplos de notificações">${cards}</ul></div>` +
                `<div class="push-folha"><h1 id="pushTitulo">${esc(titulo)}</h1><p class="push-lede">${tipo === "admin" && !ios1 && !and1 ? esc(texto).replace("com o app fechado", 'com o <span class="so-cel">app</span><span class="so-pc">painel</span> fechado') : esc(texto)}</p>${corpo}${tipo === "admin" && !ios1 && !and1 ? '<ul class="push-dicas"><li>Neste computador e no celular, cada um ativa no seu aparelho.</li><li>Você escolhe o que recebe em Perfil › Notificações.</li></ul>' : ""}<div class="push-vao"></div>` +
                `<p class="push-erro" role="alert" hidden></p>` +
                `<button type="button" class="btn brand cheio" id="pushPrim">${ios1 || and1 ? "" : ICONE_SINO}${prim}</button>` +
                `<button type="button" class="btn claro cheio push-sec" id="pushSec">${sec}</button>` +
                `<p class="push-rodape">Dá para mudar quando quiser em Perfil › Notificações.</p></div></div>`;
            document.body.appendChild(raiz);
            const prim$ = raiz.querySelector("#pushPrim");
            const sec$ = raiz.querySelector("#pushSec");
            const erro = raiz.querySelector(".push-erro");
            prim$.focus({ preventScroll: true });
            const estado = () => ler(ctx.user.id);
            let acabou = false;
            const fim = (marca) => {
                if (acabou) return;
                acabou = true;
                if (marca) { const e = estado(); e.pediuEm = Date.now(); gravar(ctx.user.id, e); }
                raiz.classList.add("saindo");
                setTimeout(() => { raiz.remove(); resolve(); }, 220);
            };
            window.TCTrack?.("push_tela", { step: v });
            prim$.addEventListener("click", async () => {
                if (ios1) { fim(true); return; }
                if (and1 && instalacao) {
                    const evento = instalacao; instalacao = null;
                    try { await evento.prompt(); await evento.userChoice; } catch { /* segue */ }
                    fim(true);
                    return;
                }
                prim$.disabled = true;
                const r = await ativar(ctx);
                if (r === "ativo") { window.TCTrack?.("push_ativado"); fim(false); return; }
                prim$.disabled = false;
                erro.hidden = false;
                erro.textContent = r === "negado" ? "O navegador não liberou. Dá para ativar depois em Perfil › Notificações." : "Não deu para ativar agora. Tente de novo em Perfil › Notificações.";
                if (r === "negado") fim(true);
            });
            sec$.addEventListener("click", async () => {
                if (and1) {
                    // "só ativar os avisos": no Android o push chega pelo navegador também.
                    const r = await ativar(ctx);
                    fim(r !== "ativo");
                    return;
                }
                fim(true);
            });
        });
    }

    // Celular que abriu pelo ícone, ou computador (navegador): se ainda não foi oferecido, mostra a tela de ativar.
    // No celular pelo navegador não oferece sozinho: lá o caminho é instalar o app primeiro.
    async function oferecerNoIcone(ctx) {
        if (!instalado() && (ios || android)) return;
        const e = ler(ctx.user.id);
        if (e.ligado || e.pediuEm || permissao() !== "default") return;
        await ultimoPasso(ctx);
    }
    // Volta a oferecer depois de 14 dias, em momento útil (vendedor ao ficar ao vivo, cliente no primeiro chamado).
    async function oferecerDeNovo(ctx) {
        const e = ler(ctx.user.id);
        if (e.ligado || permissao() !== "default" || (e.pediuEm && Date.now() - e.pediuEm < DIAS14)) return;
        await ultimoPasso(ctx);
    }

    // ---------- Perfil › Notificações ----------
    function conectar(ctx) {
        const linha = el("profileNotif");
        const valor = el("profileNotifValue");
        const painel = document.querySelector('[data-pane="notificacoes"]');
        if (!linha || !painel) return () => {};
        const geral = el("pushGeral");
        const lista = el("pushCategorias");
        const texto = el("pushTexto");
        const aviso = el("pushAviso");
        const teste = el("pushTeste");
        const controle = new AbortController();
        const on = (alvo, ev, fn) => alvo.addEventListener(ev, fn, { signal: controle.signal });
        let ocupado = false;
        const ok = suporte();
        if (ctx.tipo === "admin" && !store.get("tc_push:" + ctx.user.id)) gravarPrefs(ctx, { ...ler(ctx.user.id), desligadas: ["resumos_semana"] }); // resumo da semana começa desligado (também no servidor)

        const nota = painel.querySelector(".push-aviso:not(#pushAviso)");
        if (nota && ctx.tipo === "admin") nota.textContent = "Resumos e atividade dos admins não chegam entre 21h e 6h. Novos cadastros e alertas do sistema chegam a qualquer hora. Vários avisos do mesmo tipo em 10 min viram um só.";
        const cats = ctx.tipo === "admin" ? CATEGORIAS_ADMIN : CATEGORIAS;
        lista.innerHTML = cats.map(([id, nome, desc, fixa]) =>
            `<label class="linha push-linha"><span class="linha-tx"><b>${nome}</b><small>${desc}</small></span><input type="checkbox" role="switch" data-cat="${id}"${fixa ? " data-fixa" : ""}></label>`).join("");
        const interruptores = [...lista.querySelectorAll("input:not([data-fixa])")];
        const fixos = [...lista.querySelectorAll("input[data-fixa]")];

        function pintar() {
            const e = ler(ctx.user.id);
            const p = permissao();
            const ativo = ok && e.ligado && p === "granted";
            geral.checked = ativo;
            geral.disabled = !ok || p === "denied" || ocupado;
            valor.textContent = !ok ? "" : ativo ? "Ativadas" : "Desativadas";
            for (const i of interruptores) { i.checked = !e.desligadas.includes(i.dataset.cat); i.disabled = !ativo; }
            for (const i of fixos) { i.checked = true; i.disabled = true; }
            texto.checked = e.mostrarTexto; texto.disabled = !ativo;
            teste.hidden = !ativo;
            aviso.textContent = !ok
                ? (ios && !instalado() ? "No iPhone, instale o app na Tela de Início para receber avisos." : "Este navegador não recebe notificações.")
                : p === "denied" ? "As notificações estão bloqueadas neste aparelho. Libere nas configurações do navegador (ícone de cadeado ao lado do endereço) e volte aqui."
                : "";
            aviso.hidden = !aviso.textContent;
        }
        on(linha, "click", () => { pintar(); window.appShell.sheet.open("notificacoes", "Notificações"); });
        on(geral, "change", async () => {
            ocupado = true; geral.disabled = true;
            if (geral.checked) {
                const r = await ativar(ctx);
                if (r !== "ativo") aviso.textContent = r === "negado" ? "O navegador não liberou as notificações." : "Não deu para ativar agora. Tente de novo.", aviso.hidden = false;
            } else await desativar(ctx);
            ocupado = false; pintar();
        });
        on(lista, "change", async e => {
            const estado = ler(ctx.user.id);
            estado.desligadas = interruptores.filter(i => !i.checked).map(i => i.dataset.cat);
            await gravarPrefs(ctx, estado);
        });
        on(texto, "change", async () => { const estado = ler(ctx.user.id); estado.mostrarTexto = texto.checked; await gravarPrefs(ctx, estado); });
        on(teste, "click", () => exemplo(ctx.tipo));
        document.addEventListener("visibilitychange", pintar, { signal: controle.signal });
        pintar();
        // Mensagens do service worker: toque registrado e inscrição trocada pelo navegador.
        if ("serviceWorker" in navigator) {
            on(navigator.serviceWorker, "message", async e => {
                if (e.data?.tipo === "push-aberta" && ctx.client) { try { await ctx.client.rpc("app_push_opened", { p_delivery: e.data.delivery }); } catch { /* métrica */ } }
                if (e.data?.tipo === "push-reinscrever" && ler(ctx.user.id).ligado && permissao() === "granted") await ativar(ctx);
            });
        }
        // Toque na notificação com o app fechado: o endereço traz ?ir=tela.
        const destino = new URLSearchParams(location.search).get("ir");
        if (destino) {
            history.replaceState(history.state, "", location.pathname);
            setTimeout(() => { try { window.appShell.go(destino); } catch { /* tela inexistente: fica onde está */ } }, 400);
        }
        return () => { controle.abort(); lista.innerHTML = ""; };
    }

    window.TCPush = { ultimoPasso, conectar, oferecerNoIcone, oferecerDeNovo, suporte };
})();
