/* Micro-interações do app: respostas curtas e com mola ao que a pessoa faz.
 * Usa o build enxuto do Motion (motion-mini.js, ~6 KB) sobre a animação nativa do navegador.
 * Regras: só anima em resposta a uma ação ou a uma mudança que importa; nada fica em loop;
 * com "reduzir movimento" no sistema, nada anima (o estado final aparece direto).
 * Se a lib não carregar, o app funciona igual, só sem as animações. */
(() => {
    const M = window.Motion;
    const reduz = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
    const pode = () => !!M && !reduz();
    const el = id => document.getElementById(id);

    // Molas do app: "firme" para indicadores, "viva" para toques e confirmações.
    const MOLA = {
        firme: { type: M?.spring, visualDuration: 0.32, bounce: 0.18 },
        viva: { type: M?.spring, visualDuration: 0.38, bounce: 0.42 },
        suave: { type: M?.spring, visualDuration: 0.45, bounce: 0.08 },
    };
    function anima(node, keyframes, opts = MOLA.firme) {
        if (!node || !pode()) return null;
        try { return M.animate(node, keyframes, opts); } catch { return null; }
    }

    // Vibração curta (Android); o iPhone ignora.
    function toque(ms = 8) { try { if (!reduz()) navigator.vibrate?.(ms); } catch {} }

    // ---------- toque: aperta e volta com mola ----------
    // Cada tipo afunda um pouco diferente: botão inteiro mais, linha de lista quase nada.
    const TOCAVEIS = [
        [".icone-btn, .enviar, .vcartao-msg, .topbar-avatar", 0.9],
        [".btn, .filtro, .chip-mapa", 0.96],
        ["button.cartao, .perfil-teste", 0.98],
        [".linha, .lp-faq summary", 0.985],
    ];
    const SELETOR = TOCAVEIS.map(([sel]) => sel).join(", ");
    let apertado = null;
    function soltar() {
        const item = apertado;
        apertado = null;
        if (!item) return;
        const [node, escala] = item;
        node.style.transition = "none";
        node.style.transform = "";
        anima(node, { transform: [`scale(${escala})`, "scale(1)"] }, MOLA.viva);
        requestAnimationFrame(() => { node.style.transition = ""; });
    }
    document.addEventListener("pointerdown", event => {
        if (event.button > 0 || !pode()) return;
        const node = event.target.closest(SELETOR);
        if (!node || node.disabled || node.getAttribute("aria-disabled") === "true") return;
        const escala = TOCAVEIS.find(([sel]) => node.matches(sel))[1];
        apertado = [node, escala];
        node.style.transition = "transform 90ms ease-out";
        node.style.transform = `scale(${escala})`;
    }, { passive: true });
    for (const type of ["pointerup", "pointercancel", "dragstart"]) document.addEventListener(type, soltar, { passive: true });

    // ---------- pílula deslizante: abas e seletores ----------
    // Uma pílula só, que desliza até a opção escolhida (em vez de a cor "pular" de um botão para outro).
    function pilula(container, seletorAtivo, classe) {
        let node = container.querySelector(":scope > ." + classe);
        if (!node) {
            node = document.createElement("span");
            node.className = classe;
            node.setAttribute("aria-hidden", "true");
            container.prepend(node);
        }
        container.dataset.pilula = "";
        let ultimo = null;
        function posicao() {
            const ativo = container.querySelector(seletorAtivo);
            if (!ativo || !ativo.offsetWidth) { node.style.opacity = "0"; return null; }
            return { x: ativo.offsetLeft, y: ativo.offsetTop, w: ativo.offsetWidth, h: ativo.offsetHeight, ativo };
        }
        function aplicar(p) {
            node.style.opacity = "1";
            node.style.width = p.w + "px";
            node.style.height = p.h + "px";
            node.style.transform = `translate(${p.x}px, ${p.y}px)`;
        }
        function atualizar(animar = true) {
            const p = posicao();
            if (!p) { ultimo = null; return; }
            const antes = ultimo;
            ultimo = p;
            if (!animar || !antes || !pode() || antes.ativo === p.ativo) { aplicar(p); return; }
            aplicar(p);
            anima(node, {
                transform: [`translate(${antes.x}px, ${antes.y}px)`, `translate(${p.x}px, ${p.y}px)`],
                width: [antes.w + "px", p.w + "px"],
            }, MOLA.firme);
            return p.ativo;
        }
        new ResizeObserver(() => atualizar(false)).observe(container);
        return atualizar;
    }

    // Abas: a pílula segue a aba atual; o ícone dá um pulinho ao ser escolhido.
    const tabbar = el("tabbar");
    if (tabbar) {
        let atualizarAbas = null;
        let abaAtual = null;
        const sincronizar = () => {
            if (!tabbar.querySelector(".tab")) return;
            if (!tabbar.querySelector(":scope > .tab-pilula")) atualizarAbas = pilula(tabbar, '.tab[aria-current="page"]', "tab-pilula");
            atualizarAbas?.();
            const ativa = tabbar.querySelector('.tab[aria-current="page"]');
            if (ativa && abaAtual && ativa !== abaAtual) {
                anima(ativa.querySelector("svg"), { transform: ["scale(0.8) translateY(2px)", "scale(1) translateY(0)"] }, MOLA.viva);
                toque(6);
            }
            abaAtual = ativa;
        };
        new MutationObserver(sincronizar).observe(tabbar, { childList: true, subtree: true, attributes: true, attributeFilter: ["aria-current"] });
        sincronizar();
    }

    // Seletores (Pix/Cartão, Aparência): mesma pílula, dentro do controle.
    for (const seg of document.querySelectorAll(".segmentado")) {
        const atualizar = pilula(seg, '[aria-checked="true"]', "seg-pilula");
        new MutationObserver(() => atualizar()).observe(seg, { subtree: true, attributes: true, attributeFilter: ["aria-checked"] });
        atualizar(false);
    }

    // ---------- contadores: sino e abas ----------
    // O número "pula" quando muda; se aumentou, o sino balança uma vez.
    function observarNumero(node, aoAumentar) {
        if (!node) return;
        let antes = parseInt(node.textContent, 10) || 0;
        new MutationObserver(() => {
            const agora = parseInt(node.textContent, 10) || 0;
            if (node.hidden || !agora || agora === antes) { antes = agora; return; }
            anima(node, { transform: ["scale(0.4)", "scale(1)"] }, MOLA.viva);
            if (agora > antes) aoAumentar?.();
            antes = agora;
        }).observe(node, { childList: true, characterData: true, subtree: true, attributes: true, attributeFilter: ["hidden"] });
    }
    observarNumero(el("topBellBadge"), () => {
        anima(el("topBell")?.querySelector("svg"), { transform: ["rotate(0deg)", "rotate(16deg)", "rotate(-12deg)", "rotate(7deg)", "rotate(0deg)"] }, { duration: 0.6, ease: "easeOut" });
    });
    if (tabbar) {
        new MutationObserver(records => {
            for (const r of records) for (const node of r.addedNodes) {
                if (node.nodeType === 1 && node.classList.contains("badge")) anima(node, { transform: ["scale(0.4)", "scale(1)"] }, MOLA.viva);
            }
        }).observe(tabbar, { childList: true, subtree: true });
    }

    // ---------- conversa: só as mensagens novas entram ----------
    const log = el("chatMessages");
    if (log) {
        let chave = "";
        let total = 0;
        new MutationObserver(() => {
            const linhas = log.querySelectorAll(".chat-line");
            const agora = el("chatTitle")?.textContent || "";
            const novas = chave === agora ? linhas.length - total : 0;
            chave = agora;
            total = linhas.length;
            if (novas <= 0 || novas > 3) return;
            for (const linha of [...linhas].slice(-novas)) {
                const minha = linha.dataset.own === "true";
                linha.style.transformOrigin = minha ? "100% 100%" : "0% 100%";
                anima(linha, { opacity: [0, 1], transform: ["translateY(10px) scale(0.92)", "translateY(0) scale(1)"] }, MOLA.viva);
            }
        }).observe(log, { childList: true });
    }

    // ---------- ficar online: o momento principal do vendedor ----------
    // Ao entrar na rota, o ponto de status acende com uma onda e o cartão responde.
    const jornada = el("sellerControls");
    if (jornada) {
        let estado = jornada.dataset.state;
        new MutationObserver(() => {
            const novo = jornada.dataset.state;
            if (novo === estado) return;
            const ligou = novo === "live" && estado !== "live";
            estado = novo;
            if (!ligou) return;
            toque(14);
            const ponto = jornada.querySelector(".ponto-status");
            anima(ponto, { transform: ["scale(0.3)", "scale(1)"] }, MOLA.viva);
            if (ponto && pode()) {
                const onda = document.createElement("span");
                onda.className = "onda-online";
                ponto.append(onda);
                anima(onda, { opacity: [0.55, 0], transform: ["scale(1)", "scale(5)"] }, { duration: 0.8, ease: "easeOut" })
                    ?.finished.finally(() => onda.remove());
                if (!M) onda.remove();
            }
            anima(jornada, { transform: ["translateY(0)", "translateY(-6px)", "translateY(0)"] }, { duration: 0.42, ease: "easeOut" });
        }).observe(jornada, { attributes: true, attributeFilter: ["data-state"] });
    }

    // ---------- folha: ao soltar o arraste sem fechar, volta com mola ----------
    const painel = document.querySelector("#sheet .folha-painel");
    if (painel) {
        painel.addEventListener("pointerup", () => {
            const m = /translateY\(([\d.]+)px\)/.exec(painel.style.transform || "");
            if (m && Number(m[1]) > 4) anima(painel, { transform: [`translateY(${m[1]}px)`, "translateY(0px)"] }, MOLA.viva);
        }, true);
    }

    // ---------- pagamento aprovado: o momento de comemorar ----------
    // Cerca de 3 s: a tela fica verde a partir do centro, o selo entra com mola, o check se desenha,
    // duas ondas saem do selo e o resumo sobe. Uma sequência só, que termina sozinha.
    const pago = el("pagoTela");
    if (pago) {
        new MutationObserver(() => {
            if (pago.hidden) return;
            toque(20);
            if (!pode()) return;
            const selo = pago.querySelector(".pago-selo");
            const check = selo.querySelector("path");
            anima(pago, { clipPath: ["circle(0% at 50% 40%)", "circle(150% at 50% 40%)"] }, { duration: 1.1, ease: [0.3, 0.7, 0.2, 1] });
            anima(selo, { transform: ["scale(0) rotate(-30deg)", "scale(1) rotate(0deg)"] }, { type: M.spring, visualDuration: 0.75, bounce: 0.45, delay: 0.45 });
            check.style.strokeDasharray = "22";
            check.style.strokeDashoffset = "22";
            anima(check, { strokeDashoffset: [22, 0] }, { duration: 0.7, delay: 1.05, ease: "easeOut" })
                ?.finished.finally(() => { check.style.strokeDasharray = ""; check.style.strokeDashoffset = ""; });
            const ondas = [...selo.querySelectorAll(".pago-onda")];
            anima(ondas, { opacity: [0.9, 0], transform: ["scale(1)", "scale(2.2)"] }, { duration: 1.8, ease: "easeOut", delay: M.stagger(0.45, { startDelay: 1.3 }) });
            const textos = [...pago.querySelectorAll(".pago-topo h2, .pago-valor, .pago-sub")];
            anima(textos, { opacity: [0, 1], transform: ["translateY(14px)", "translateY(0)"] }, { type: M.spring, visualDuration: 0.7, bounce: 0.1, delay: M.stagger(0.22, { startDelay: 1.5 }) });
            anima(pago.querySelector(".pago-base"), { transform: ["translateY(100%)", "translateY(0)"] }, { type: M.spring, visualDuration: 0.8, bounce: 0.08, delay: 2.2 });
        }).observe(pago, { attributes: true, attributeFilter: ["hidden"] });
    }

    // ---------- tela do plano: sobe de baixo, o hero aparece em sequência e os benefícios entram em cascata ----------
    const lp = el("planoLp");
    if (lp) {
        new MutationObserver(() => {
            if (lp.hidden || !pode()) return;
            anima(lp, { transform: ["translateY(100%)", "translateY(0)"] }, { type: M.spring, visualDuration: 0.55, bounce: 0.06 });
            const hero = [...lp.querySelectorAll(".lp-hero h2, .lp-preco, .lp-sub")];
            anima(hero, { opacity: [0, 1], transform: ["translateY(16px)", "translateY(0)"] }, { type: M.spring, visualDuration: 0.6, bounce: 0.08, delay: M.stagger(0.09, { startDelay: 0.22 }) });
            const itens = [...lp.querySelectorAll(".lp-beneficios li")];
            anima(itens, { opacity: [0, 1], transform: ["translateY(18px)", "translateY(0)"] }, { type: M.spring, visualDuration: 0.55, bounce: 0.06, delay: M.stagger(0.07, { startDelay: 0.5 }) });
            anima(lp.querySelector(".lp-rodape"), { transform: ["translateY(100%)", "translateY(0)"] }, { type: M.spring, visualDuration: 0.6, bounce: 0.06, delay: 0.45 });
        }).observe(lp, { attributes: true, attributeFilter: ["hidden"] });
    }

    // ---------- mapa do cliente: painel de vendedores ----------
    // Só reage à mudança de estado do painel (nunca a cada atualização da lista): a lista abre em cascata,
    // o carrossel volta deslizando e o painel sobe quando aparece.
    const painelVend = el("vendorPanel");
    if (painelVend) {
        let estado = painelVend.dataset.state;
        let visivel = !painelVend.hidden;
        new MutationObserver(() => {
            const agora = painelVend.dataset.state;
            const apareceu = !painelVend.hidden && !visivel;
            visivel = !painelVend.hidden;
            const mudou = agora !== estado;
            estado = agora;
            if (painelVend.hidden) return;
            if (apareceu) {
                anima(painelVend, { opacity: [0, 1], transform: ["translateY(28px)", "translateY(0)"] }, MOLA.firme);
                return;
            }
            if (!mudou) return;
            if (agora === "max") {
                const linhas = [...painelVend.querySelectorAll(".painel-lista .vlinha")].slice(0, 6);
                anima(linhas, { opacity: [0, 1], transform: ["translateY(14px)", "translateY(0)"] }, { ...MOLA.viva, delay: M?.stagger(0.05) });
            } else if (agora === "mid") {
                const cartoes = [...painelVend.querySelectorAll(".painel-carrossel .vcartao")].slice(0, 4);
                anima(cartoes, { opacity: [0, 1], transform: ["translateX(24px)", "translateX(0)"] }, { ...MOLA.suave, delay: M?.stagger(0.05) });
            }
        }).observe(painelVend, { attributes: true, attributeFilter: ["data-state", "hidden"] });
    }

    // ---------- aba Buscar: a lista de vendedores entra em cascata ao abrir a aba ----------
    // A lista é redesenhada a cada atualização do mapa, então anima só na entrada na aba, nunca no redesenho.
    window.appShell?.onView?.(view => {
        if (view !== "buscar") return;
        const cartoes = [...document.querySelectorAll("#vendorList .cartao")].slice(0, 6);
        anima(cartoes, { opacity: [0, 1], transform: ["translateY(14px)", "translateY(0)"] }, { ...MOLA.viva, delay: M?.stagger(0.05) });
    });

    // ---------- Perfil: a barra dos dias grátis enche ao abrir ----------
    const barra = el("faixaProgresso");
    window.appShell?.onView?.(view => {
        if (view !== "perfil" || !barra || el("faixaBarra")?.hidden) return;
        anima(barra, { transform: ["scaleX(0)", "scaleX(1)"] }, { ...MOLA.suave, delay: 0.1 });
    });

    window.TCMotion = { anima, toque, mola: MOLA, pode };
})();
