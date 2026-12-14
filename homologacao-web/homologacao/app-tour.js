// Tour rápido pelas abas, uma vez por conta, depois do cadastro (flag localStorage "tc_tour:<id>" = "pendente").
(() => {
    "use strict";
    const PASSOS = {
        consumer: [
            ["mapa", "Mapa", "Aqui aparece quem está vendendo perto de você, agora."],
            ["buscar", "Buscar", "Procure pelo que quer: pão, fruta, doce…"],
            ["conversas", "Conversas", "Pediu pra um vendedor passar? A conversa fica aqui."],
            ["perfil", "Perfil", "Seu nome, sua foto e o tema do app."],
        ],
        vendor: [
            ["mapa", "Rota", "Fique online pra aparecer no mapa de quem está perto."],
            ["chamados", "Chamados", "Quando alguém pedir pra você parar, chega aqui."],
            ["produtos", "Produtos", "Mostre o que você vende. Só nome e foto."],
            ["perfil", "Perfil", "Seus dados e sua foto."],
        ],
    };
    const chave = id => "tc_tour:" + id;
    const reduz = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
    let ativo = null;

    function fechar(marcar) {
        if (!ativo) return;
        const { raiz, id } = ativo;
        ativo = null;
        document.removeEventListener("keydown", ativo_esc, true);
        raiz.remove();
        if (marcar) { try { localStorage.setItem(chave(id), "feito"); } catch { /* sem armazenamento */ } }
        
    }
    function ativo_esc(e) { if (e.key === "Escape") { e.stopPropagation(); fechar(true); } }

    function el(tag, cls, texto) {
        const n = document.createElement(tag);
        if (cls) n.className = cls;
        if (texto != null) n.textContent = texto;
        return n;
    }

    function iniciar(role, id) {
        const passos = PASSOS[role];
        if (!passos || ativo || !window.appShell) return;
        const raiz = el("div", "tour");
        raiz.setAttribute("role", "dialog");
        raiz.setAttribute("aria-modal", "true");
        raiz.setAttribute("aria-label", "Tour rápido do app");
        const foco = el("div", "tour-foco");
        foco.setAttribute("aria-hidden", "true");
        const cartao = el("div", "tour-cartao");
        raiz.append(foco, cartao);
        document.body.append(raiz);
        ativo = { raiz, id };
        document.addEventListener("keydown", ativo_esc, true);
        let i = 0;

        const pintar = () => {
            const fim = i >= passos.length;
            cartao.replaceChildren();
            cartao.classList.toggle("tour-fim", fim);
            if (fim) {
                foco.style.opacity = "0";
                window.appShell.go("mapa");
                const sel = el("span", "tour-check");
                sel.append(window.appShell.icon("i-check"));
                const b = el("button", "btn brand", "Começar");
                b.type = "button";
                b.addEventListener("click", () => fechar(true));
                cartao.append(sel, el("h2", "tour-titulo", "Tudo pronto!"), el("p", "tour-texto", "Agora é com você. Qualquer dúvida, o tour fica no seu Perfil."), b);
                b.focus();
                return;
            }
            const [view, nome, texto] = passos[i];
            window.appShell.go(view);
            const aba = document.getElementById("tabbar").querySelector(`[data-tab="${view}"]`);
            if (aba) {
                const r = aba.getBoundingClientRect();
                const pad = 4;
                Object.assign(foco.style, {
                    opacity: "1", left: r.left - pad + "px", top: r.top - pad + "px",
                    width: r.width + pad * 2 + "px", height: r.height + pad * 2 + "px",
                });
            }
            const pontos = el("div", "tour-pontos");
            pontos.setAttribute("aria-hidden", "true");
            passos.forEach((_, n) => pontos.append(el("span", n === i ? "on" : "")));
            const pular = el("button", "tour-pular", "Pular");
            pular.type = "button";
            pular.addEventListener("click", () => fechar(true));
            const prox = el("button", "btn brand", i === passos.length - 1 ? "Finalizar" : "Próximo");
            prox.type = "button";
            prox.addEventListener("click", () => { i += 1; pintar(); });
            const linha = el("div", "tour-acoes");
            linha.append(pular, prox);
            cartao.append(pontos, el("h2", "tour-titulo", nome), el("p", "tour-texto", texto), linha);
            cartao.setAttribute("aria-live", "polite");
            prox.focus({ preventScroll: true });
        };
        pintar();
        addEventListener("resize", () => { if (ativo && i < passos.length) pintar(); }, { once: true });
    }

    function iniciarSePendente(role, id) {
        if (!PASSOS[role] || !id) return;
        let v = null;
        try { v = localStorage.getItem(chave(id)); } catch { /* sem armazenamento */ }
        if (v === "pendente") setTimeout(() => iniciar(role, id), reduz() ? 0 : 350);
    }

    // "Rever o tour" no Perfil.
    function botaoRever(role, id) {
        if (!PASSOS[role]) return;
        const alvo = document.getElementById("profileHelp");
        if (!alvo || document.getElementById("reverTour")) return;
        const b = el("button", "linha");
        b.id = "reverTour";
        b.type = "button";
        const ico = el("span", "linha-ico");
        ico.innerHTML = '<svg><use href="#i-play"/></svg>';
        const tx = el("span", "linha-tx", "Rever o tour");
        const seta = document.createElementNS("http://www.w3.org/2000/svg", "svg");
        seta.setAttribute("class", "linha-seta");
        const uso = document.createElementNS("http://www.w3.org/2000/svg", "use");
        uso.setAttribute("href", "#i-seta");
        seta.append(uso);
        b.append(ico, tx, seta);
        b.addEventListener("click", () => { window.appShell.go("mapa"); iniciar(role, id); });
        alvo.prepend(b);
    }

    window.TCTour = { iniciar, iniciarSePendente, botaoRever, fechar: () => fechar(false) };
})();
