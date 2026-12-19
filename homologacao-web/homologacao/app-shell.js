/* Tá Chegando · app shell: abas por perfil, navegação por hash, folha inferior, confirmação e toast.
 * Os módulos (mapa, conversa, catálogo, admin) continuam donos da lógica; o shell só cuida da navegação. */
(() => {
    const el = id => document.getElementById(id);
    const ROLES = {
        consumer: {
            label: "Cliente",
            home: "mapa",
            tabs: [["mapa", "Mapa", "i-mapa"], ["buscar", "Buscar", "i-buscar"], ["conversas", "Conversas", "i-chat"], ["perfil", "Perfil", "i-usuario"]],
            titles: { mapa: "Por perto", buscar: "Buscar", conversas: "Conversas", conversa: "Conversa", perfil: "Perfil" },
            parents: { conversa: "conversas" },
            inbox: "conversas",
        },
        vendor: {
            label: "Vendedor",
            home: "mapa",
            tabs: [["mapa", "Rota", "i-rota"], ["chamados", "Chamados", "i-sino"], ["produtos", "Produtos", "i-caixa"], ["perfil", "Perfil", "i-usuario"]],
            titles: { mapa: "Sua rota", chamados: "Chamados", produtos: "Produtos", conversa: "Conversa", perfil: "Perfil" },
            parents: { conversa: "chamados" },
            inbox: "chamados",
        },
        support: {
            label: "Rede de Apoio",
            home: "empresa",
            tabs: [["empresa", "Minha empresa", "i-loja"], ["perfil", "Perfil", "i-usuario"]],
            titles: { empresa: "Minha empresa", perfil: "Perfil" },
            parents: {},
        },
        admin: {
            label: "Super Admin",
            home: "inicio",
            // Celular: as mesmas cinco telas do computador, com nomes curtos; o Perfil abre pelo avatar do topo.
            tabs: [["inicio", "Geral", "i-grafico"], ["crescimento", "Crescimento", "i-tendencia"], ["rede", "Mapa", "i-mapa"], ["jornadas", "Jornadas", "i-rota"], ["usuarios", "Usuários", "i-usuarios"]],   // "Uso da rede" e "Notificações" abrem pelo menu do topo (TCNotif)
            deskTabs: [["inicio", "Visão geral", "i-grafico"], ["crescimento", "Crescimento", "i-tendencia"], ["uso", "Uso da rede", "i-atividade"], ["rede", "Mapa e categorias", "i-mapa"], ["jornadas", "Jornadas", "i-rota"], ["usuarios", "Usuários", "i-usuarios"], ["notificacoes", "Notificações", "i-sino"]],   // Perfil abre como janela pelo avatar
            titles: { inicio: "Visão geral", crescimento: "Crescimento", uso: "Uso da rede", rede: "Mapa e categorias", jornadas: "Jornadas", usuarios: "Usuários", notificacoes: "Notificações", perfil: "Perfil" },
            subs: {
                inicio: "A rede agora e o resumo do período.", crescimento: "Quem está entrando e se chega a usar.", uso: "Quanto a rede é usada, todo dia.",
                rede: "Onde, em quê e com quem a rede circula.", jornadas: "Acompanhe os marcos de cada perfil, do cadastro ao recebimento.", usuarios: "Contas, acessos e a fila da Rede de Apoio.", notificacoes: "Quem recebe push e o que os admins enviaram.", perfil: "Sua conta e preferências.",
            },
            parents: {},
        },
    };

    // Painel no computador (só Super Admin, tela larga): sidebar recolhível, cabeçalho de página, conteúdo largo.
    const deskQuery = matchMedia("(min-width: 768px)");   // tablet e computador; celular segue com a barra de baixo
    const narrowQuery = matchMedia("(max-width: 1099px)"); // tablet: menu sempre recolhido, mais espaço pro conteúdo
    const SB_KEY = "tc_admin_sidebar";
    let sbMin = false;
    try { sbMin = localStorage.getItem(SB_KEY) === "min"; } catch { /* ok */ }
    const isDesk = () => role === "admin" && deskQuery.matches;
    const effMin = () => sbMin || narrowQuery.matches;

    // Título da aba: o de antes de entrar (index.html) volta ao sair; na tela inicial vale só a marca.
    const baseTitle = document.title;
    let role = null;
    let identity = { name: "", photo: "" };
    const peers = {};
    const contexts = {};

    function themeColor() {
        const inApp = !el("dashboard").hidden;
        el("themeColor").content = window.TCTema.escuro ? "#171416" : inApp ? "#FBF3EA" : "#BB4938";
    }
    document.addEventListener("tc:tema", themeColor);

    // A barra do topo ganha uma linha fina quando o conteúdo rola por baixo dela.
    function updateScroll(section) {
        if (!section || section.dataset.view !== current) return;
        shell().toggleAttribute("data-scrolled", section.scrollTop > 4);
    }

    // Avatar de reserva, sem foto: vendedor = cabana da marca; demais perfis = pessoa simples.
    // Uma cor por nome (mesma paleta da marca) e sempre um ícone, nunca iniciais.
    const avatarColors = ["#BB4938", "#173F3C", "#2F7D5B", "#5B4A8A", "#B5651D"];
    const cabana = '<path d="M10 -197.33 H550 a40 40 0 0 1 40 40 V-137.33 a103.33 103.33 0 0 1 -206.67 0 a103.33 103.33 0 0 1 -206.67 0 a103.33 103.33 0 0 1 -206.67 0 V-157.33 a40 40 0 0 1 40 -40 Z"/>'
        + '<path d="M40 0 H520 A40 40 0 0 1 560 40 V160 A40 40 0 0 1 520 200 H40 A40 40 0 0 1 0 160 V40 A40 40 0 0 1 40 0 Z"/>';
    const pessoa = '<g transform="translate(0 -5.5)"><circle cx="64" cy="50" r="17"/><path d="M28 106 C28 86 44 77 64 77 C84 77 100 86 100 106 Z"/></g>';
    function avatarFallback(name = "", kind = "user") {
        let hash = 0;
        for (const char of String(name)) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
        const glyph = kind === "vendor" ? '<g transform="translate(64 66) scale(0.14) translate(-280 -1.5)">' + cabana + "</g>" : pessoa;
        const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128"><rect width="128" height="128" fill="'
            + avatarColors[hash % avatarColors.length] + '"/><g fill="#FFF7EF">' + glyph + "</g></svg>";
        return "data:image/svg+xml;utf8," + encodeURIComponent(svg);
    }

    // Foto (ou avatar de reserva) dentro de um avatar.
    function paintFace(node, name, photo, kind = "user") {
        if (!node) return;
        const image = document.createElement("img");
        image.alt = "";
        image.src = photo || avatarFallback(name, kind);
        node.replaceChildren(image);
    }
    const firstName = name => name.trim().split(/\s+/)[0] || "";
    for (const section of document.querySelectorAll(".telas > [data-view]")) {
        section.addEventListener("scroll", () => updateScroll(section), { passive: true });
    }

    // Toque com resposta tátil discreta (Android) nas ações principais.
    document.addEventListener("click", event => {
        if (event.target.closest(".btn.brand, .fab, .tab, .pilula.brand, .enviar")) navigator.vibrate?.(8);
    }, { passive: true });

    // Interlocutor de uma tela empilhada (conversa): nome, papel e foto na barra do topo.
    function setPeer(view, peer) {
        if (peer) peers[view] = peer;
        else delete peers[view];
        if (current === view) paintTopbar();
    }
    // Linha de contexto de uma tela raiz (ex.: "Você está ao vivo" na rota do vendedor).
    function setContext(view, text) {
        if (text) contexts[view] = text;
        else delete contexts[view];
        if (current === view) paintTopbar();
    }
    function setIdentity(patch) {
        identity = { ...identity, ...patch };
        paintFace(el("profileInitials"), identity.name, identity.photo, role === "vendor" ? "vendor" : "user");
        el("profileName").textContent = identity.name;
        el("profileEditValue").textContent = identity.name;
        if (el("sbFace")) { paintFace(el("sbFace"), identity.name, identity.photo, "user"); el("sbQuem").textContent = identity.name || "Sua conta"; }
        paintTopbar();
    }
    let current = null;
    const badges = {};
    const viewListeners = new Set();

    const shell = () => el("dashboard");
    const views = () => [...document.querySelectorAll(".telas > [data-view]")];
    const allowed = view => !!role && (ROLES[role].titles[view] !== undefined);

    function icon(id) {
        const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
        svg.setAttribute("aria-hidden", "true");
        const use = document.createElementNS("http://www.w3.org/2000/svg", "use");
        use.setAttribute("href", "#" + id);
        svg.append(use);
        return svg;
    }

    function initials(name = "") {
        const parts = name.trim().split(/\s+/).filter(word => word && !/^d[aeo]s?$/i.test(word));
        return (parts.slice(0, 2).map(p => p[0]).join("") || "?").toUpperCase();
    }

    function renderTabs() {
        const nav = el("tabbar");
        const lista = isDesk() && ROLES[role].deskTabs ? ROLES[role].deskTabs : ROLES[role].tabs;
        nav.replaceChildren(...lista.map(([view, label, ic]) => {
            const a = document.createElement("a");
            a.className = "tab";
            a.href = "#/" + view;
            a.dataset.tab = view;
            const text = document.createElement("span");
            text.textContent = label;
            a.append(icon(ic), text);
            return a;
        }));
        for (const view of Object.keys(badges)) setBadge(view, badges[view]);
        if (isDesk()) decorateSidebar(nav);
    }

    // Sidebar do painel: logo no topo, rótulos (dica quando recolhida), usuário e botão de recolher no pé.
    function decorateSidebar(nav) {
        const brand = document.createElement("div");
        brand.className = "sb-marca";
        const logo = document.createElement("img");
        logo.className = "sb-logo";
        logo.alt = "Tá Chegando";
        const cor = () => (window.TCTema?.escuro ? "creme" : "tomate");
        logo.src = "/marca/logo/logo-compacta-" + cor() + ".svg";
        logo.width = 150; logo.height = 30;
        const simbolo = document.createElement("img");
        simbolo.className = "sb-simbolo";
        simbolo.alt = "Tá Chegando";
        simbolo.src = "/marca/simbolo-" + cor() + ".svg";
        simbolo.width = 32; simbolo.height = 32;
        // A logo acompanha o tema escolhido depois de montada (e não só o da hora em que a barra nasceu).
        const aplicarTema = () => {
            if (!logo.isConnected && brand.dataset.vivo) { document.removeEventListener("tc:tema", aplicarTema); return; }
            logo.src = "/marca/logo/logo-compacta-" + cor() + ".svg";
            simbolo.src = "/marca/simbolo-" + cor() + ".svg";
        };
        document.addEventListener("tc:tema", aplicarTema);
        aplicarTema();
        brand.dataset.vivo = "1";
        brand.append(logo, simbolo);
        for (const tab of nav.querySelectorAll(".tab")) { tab.dataset.dica = tab.textContent; tab.setAttribute("aria-label", tab.textContent); }
        // Rodapé: avatar + nome e, embaixo, o selo do papel.
        const rodape = document.createElement("div");
        rodape.className = "sb-rodape";
        const eu = document.createElement("a");
        eu.className = "sb-eu";
        eu.href = "#/perfil";
        eu.dataset.dica = "Meu perfil";
        eu.setAttribute("aria-label", "Abrir meu perfil");
        const face = document.createElement("span");
        face.className = "vend-avatar sm";
        face.id = "sbFace";
        const quem = document.createElement("span");
        quem.className = "sb-quem";
        const nome = document.createElement("b");
        nome.id = "sbQuem";
        nome.textContent = identity.name || "Sua conta";
        const selo = document.createElement("span");
        selo.className = "sb-selo";
        selo.textContent = ROLES[role].label;
        quem.append(nome);
        if (role !== "admin") quem.append(selo);
        else {   // o Super Admin já sabe quem é: no lugar do selo do papel, o e-mail da conta
            const mail = document.createElement("span");
            mail.className = "sb-email";
            mail.id = "sbEmail";
            mail.textContent = el("profileEmail").textContent;
            quem.append(mail);
        }
        eu.append(face, quem);
        rodape.append(eu);
        // Recolher: sem botão fixo; uma aba discreta na borda da sidebar aparece ao passar o mouse (ou Ctrl+B).
        const botao = document.createElement("button");
        botao.type = "button";
        botao.className = "sb-borda";
        botao.id = "sbRecolher";
        botao.setAttribute("aria-controls", "tabbar");
        botao.addEventListener("click", () => setSidebar(!sbMin));
        botao.append(icon("i-seta"));
        nav.prepend(brand);
        brand.append(botao);
        nav.append(rodape);
        paintFace(face, identity.name, identity.photo, "user");
        paintSidebarToggle();
    }

    function paintSidebarToggle() {
        const botao = el("sbRecolher");
        if (!botao) return;
        botao.setAttribute("aria-expanded", String(!sbMin));
        botao.setAttribute("aria-label", sbMin ? "Abrir menu" : "Recolher menu");
        botao.dataset.dica = sbMin ? "Abrir menu (Ctrl+B)" : "Recolher menu (Ctrl+B)";
    }

    function setSidebar(min) {
        if (narrowQuery.matches) return;
        sbMin = min;
        document.documentElement.toggleAttribute("data-sb-min", sbMin);
        try { localStorage.setItem(SB_KEY, sbMin ? "min" : "max"); } catch { /* ok */ }
        paintSidebarToggle();
        // A pílula que desliza sob a aba ativa mede posições: recalcula depois da transição de largura.
        setTimeout(() => window.dispatchEvent(new Event("resize")), 260);
    }

    function applyDesk() {
        const on = isDesk();
        const root = document.documentElement;
        if (root.hasAttribute("data-desk") === on && !on) return;
        root.toggleAttribute("data-desk", on);
        root.toggleAttribute("data-sb-min", on && effMin());
        if (!role) return;
        renderTabs();
        if (current && !allowed(current)) go(ROLES[role].home, { replace: true });
        else if (current) show(current, { animate: false });
        if (!on) fecharPerfil();
        document.dispatchEvent(new CustomEvent("tc:desk", { detail: { on } }));
    }
    deskQuery.addEventListener("change", applyDesk);
    narrowQuery.addEventListener("change", () => {
        if (!isDesk()) return;
        document.documentElement.toggleAttribute("data-sb-min", effMin());
        setTimeout(() => window.dispatchEvent(new Event("resize")), 260);
    });
    document.addEventListener("keydown", event => {
        if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "b" && isDesk()) {
            event.preventDefault();
            setSidebar(!sbMin);
        }
    });

    function viewFromHash() {
        const name = location.hash.replace(/^#\/?/, "");
        return allowed(name) ? name : ROLES[role].home;
    }

    // No painel (tablet/computador) o Perfil é uma janela sobre a última tela aberta, não uma aba.
    let under = null;
    const isModal = view => view === "perfil" && isDesk();
    // Admin no celular: Perfil não é aba (abre pelo avatar); é uma tela empilhada com "Voltar" para a tela de baixo.
    const perfilEmPilha = () => role && current === "perfil" && !isDesk() && !ROLES[role].tabs.some(tab => tab[0] === "perfil");
    function show(view, { animate = true } = {}) {
        if (!role) return;
        const config = ROLES[role];
        const previous = current;
        if (view !== "perfil") under = view;
        else if (!under || under === "perfil") under = config.home;
        current = view;
        shell().dataset.view = view;
        const modal = isModal(view);
        for (const section of views()) {
            const active = section.dataset.view === view || (modal && section.dataset.view === under);
            section.hidden = !active;
            if (active && animate && previous !== view) {
                section.classList.remove("entrando");
                void section.offsetWidth;
                section.classList.add("entrando");
            }
        }
        const tabView = modal ? under : config.parents[view] || (view === "perfil" && perfilEmPilha() ? under : view);
        shell().toggleAttribute("data-modal", modal);
        if (modal) abrirPerfil(); else fecharPerfil();
        for (const tab of el("tabbar").children) {
            if (tab.dataset.tab === tabView) tab.setAttribute("aria-current", "page");
            else tab.removeAttribute("aria-current");
        }
        paintTopbar();
        if (isDesk()) introduzir(modal ? under : view);
        const section = views().find(node => node.dataset.view === view);
        shell().toggleAttribute("data-scrolled", Boolean(section && section.scrollTop > 4));
        updateScroll(section);
        viewListeners.forEach(listener => listener(view, previous));
    }

    // Barra do topo: avatar + "Olá, nome" / contexto nas telas raiz; interlocutor nas telas empilhadas.
    function paintTopbar() {
        if (!role || !current) return;
        const config = ROLES[role];
        const pushed = Boolean(config.parents[current]) || perfilEmPilha();
        const peer = peers[current];
        const base = isModal(current) ? under ?? config.home : current;
        el("appBack").hidden = !pushed;
        shell().toggleAttribute("data-pushed", pushed);
        const face = el("topAvatarFace");
        el("topAvatar").disabled = pushed;
        el("topAvatar").hidden = current === "perfil";
        if (pushed && peer) {
            paintFace(face, peer.name, peer.photo, peer.kind);
            el("appSub").textContent = peer.sub || "";
            el("appTitle").textContent = peer.name;
        } else {
            // "Olá, nome" só na tela inicial; nas demais, só o nome da aba (sem repetir o título do conteúdo).
            const home = current === config.home && !isDesk();
            paintFace(face, identity.name, identity.photo, role === "vendor" ? "vendor" : "user");
            // Na tela inicial (mapa/rota), só a saudação; nas demais, só o nome da aba.
            el("appSub").textContent = "";   // a descrição da página fica na própria página (introduzir)
            el("appTitle").textContent = home && identity.name ? "Olá, " + firstName(identity.name) : config.titles[base];
        }
        el("appSub").hidden = !el("appSub").textContent;
        el("topAvatar").setAttribute("aria-label", pushed ? "" : "Abrir meu perfil");
        // Sino de avisos nas telas principais; fora na conversa (empilhada) e em Perfil (já é configuração).
        el("topBell").hidden = pushed || (current === "perfil" && !isDesk());
        // Super Admin: "Super Admin | página" (todas as abas, inclusive a Visão geral). Demais papéis: "página | Tá Chegando".
        document.title = role === "admin" ? "Super Admin | " + (pushed && peer ? peer.name : config.titles[base])
            : pushed && peer ? peer.name + " | Tá Chegando" : base === config.home ? "Tá Chegando" : config.titles[base] + " | Tá Chegando";
    }

    // Descrição da página: no painel ela mora na página (a barra do topo fica só com o título).
    function introduzir(view) {
        const secao = views().find(node => node.dataset.view === view);
        const texto = ROLES[role].subs?.[view];
        if (!secao || !texto || !secao.classList.contains("tela-lista") || view === "perfil") return;
        let p = secao.querySelector(":scope > .pg-intro");
        if (!p) { p = document.createElement("p"); p.className = "pg-intro"; secao.prepend(p); }
        p.textContent = texto;
    }

    // Janela do perfil: foco dentro, Esc e clique fora fecham, e o foco volta para quem abriu.
    let perfilAnterior = null;
    function abrirPerfil() {
        const secao = views().find(node => node.dataset.view === "perfil");
        if (!secao || secao.dataset.janela === "aberta") return;
        secao.dataset.janela = "aberta";
        secao.setAttribute("role", "dialog");
        secao.setAttribute("aria-modal", "true");
        perfilAnterior = document.activeElement;
        requestAnimationFrame(() => el("perfilFechar")?.focus({ preventScroll: true }));
    }
    function fecharPerfil() {
        const secao = views().find(node => node.dataset.view === "perfil");
        if (!secao || secao.dataset.janela !== "aberta") return;
        delete secao.dataset.janela;
        secao.removeAttribute("role");
        secao.removeAttribute("aria-modal");
        if (perfilAnterior?.isConnected) perfilAnterior.focus({ preventScroll: true });
        perfilAnterior = null;
    }
    const fecharJanela = () => { if (role && isModal(current)) go(under || ROLES[role].home); };
    document.addEventListener("keydown", event => {
        if (event.key === "Escape" && role && isModal(current) && !el("sheet").classList.contains("aberta")) { event.preventDefault(); fecharJanela(); }
    });
    document.addEventListener("click", event => {
        if (!role || !isModal(current)) return;
        if (event.target.closest("#perfilFechar") || event.target.matches('.tela[data-view="perfil"]')) fecharJanela();
    });

    function go(view, { replace = false } = {}) {
        if (!allowed(view)) return;
        const hash = "#/" + view;
        if (location.hash === hash) { show(view); return; }
        if (replace) { history.replaceState(history.state, "", hash); show(view); }
        else location.hash = hash;
    }

    function setBadge(view, count) {
        badges[view] = count;
        const tab = el("tabbar").querySelector(`[data-tab="${view}"]`);
        if (!tab) return;
        let badge = tab.querySelector(".badge");
        if (!count) { badge?.remove(); tab.removeAttribute("aria-description"); return; }
        if (!badge) {
            badge = document.createElement("span");
            badge.className = "badge";
            badge.dataset.tom = view === "conversas" ? "success" : "warning";
            badge.setAttribute("aria-hidden", "true");
            tab.append(badge);
        }
        badge.textContent = count > 9 ? "9+" : String(count);
        tab.setAttribute("aria-description", count === 1 ? "1 novidade" : count + " novidades");
    }

    // Contador do sino de avisos.
    function setBell(count, tom) {
        const bell = el("topBellBadge");
        bell.dataset.tom = tom || "info";
        bell.hidden = !count;
        bell.textContent = count > 9 ? "9+" : String(count);
        el("topBell").setAttribute("aria-label", count ? "Avisos, " + count + (count === 1 ? " novo" : " novos") : "Avisos");
    }

    function mount(nextRole, info) {
        role = ROLES[nextRole] ? nextRole : "consumer";
        try { localStorage.setItem("tc_papel", role); } catch { /* ok */ }
        const config = ROLES[role];
        shell().dataset.role = role;
        el("profileEmail").textContent = info.email || "";
        if (el("sbEmail")) el("sbEmail").textContent = info.email || "";
        // Vendedor, cliente e Super Admin editam nome e foto (a Rede de Apoio edita os dados da empresa no próprio fluxo).
        el("profileBusiness").hidden = !(role === "vendor" || role === "consumer" || role === "admin");
        el("profileEditHead").hidden = el("profileBusiness").hidden;
        el("profileForm").dataset.papel = role;
        el("profileLocation").hidden = role === "admin";
        el("profileRole").textContent = config.label;
        el("profileRole").hidden = role === "admin";   // o Super Admin já sabe quem é: sem selo do papel no cabeçalho do perfil
        themeColor();
        renderAccount(info);
        document.documentElement.toggleAttribute("data-desk", isDesk());
        document.documentElement.toggleAttribute("data-sb-min", isDesk() && effMin());
        renderTabs();
        identity = { name: "", photo: "" };
        setIdentity({ name: info.name || "Sua conta", photo: info.photo || "" });
        const start = viewFromHash();
        history.replaceState(null, "", "#/" + start);
        show(start, { animate: false });
    }

    function renderAccount(info) {
        const rows = [
            ["i-usuario", "Tipo de conta", ROLES[role].label],
            ["i-check", "Situação", "Ativa", "profileAccountStatus"],
            ["i-cadeado", "Dados", info.demo ? "Teste neste navegador" : "Conta Tá Chegando"],
        ];
        if (role === "vendor") rows.push(["i-relogio", "Mensalidade", "Sem vencimento informado", "profileAccountRenewal"]);
        el("profileAccount").replaceChildren(...rows.map(([ic, label, value, id]) => {
            const row = document.createElement("div");
            row.className = "linha";
            const box = document.createElement("span");
            box.className = "linha-ico";
            box.append(icon(ic));
            const text = document.createElement("span");
            text.className = "linha-tx";
            text.textContent = label;
            const val = document.createElement("span");
            val.className = "linha-valor";
            val.textContent = value;
            if (id) val.id = id;
            if (id === "profileAccountStatus") val.dataset.active = "true";
            row.append(box, text, val);
            return row;
        }));
    }

    function unmount() {
        sheet.close();
        role = null;
        current = null;
        for (const key of Object.keys(badges)) delete badges[key];
        el("tabbar").replaceChildren();
        document.documentElement.removeAttribute("data-desk");
        document.documentElement.removeAttribute("data-sb-min");
        for (const key of Object.keys(peers)) delete peers[key];
        for (const key of Object.keys(contexts)) delete contexts[key];
        el("topBellBadge").hidden = true;
        document.title = baseTitle;
        if (location.hash) history.replaceState(null, "", location.pathname + location.search);
        requestAnimationFrame(themeColor);
    }

    addEventListener("hashchange", () => {
        if (!role) return;
        const view = viewFromHash();
        if ("#/" + view !== location.hash) history.replaceState(history.state, "", "#/" + view);
        show(view);
    });
    el("topAvatar").addEventListener("click", () => { if (role) go("perfil"); });
    el("appBack").addEventListener("click", () => {
        const parent = role && (ROLES[role].parents[current] || (perfilEmPilha() ? under || ROLES[role].home : null));
        if (!parent) return;
        go(parent);
    });

    // ---------- folha inferior ----------
    const sheet = (() => {
        const root = el("sheet");
        const panel = root.querySelector(".folha-painel");
        let pane = null;
        let lastFocus = null;
        let viaHistory = false;
        let pendingBack = false;
        let queued = [];
        let hideTimer;

        function open(name, title) {
            clearTimeout(hideTimer);
            hideToast();
            const wasOpen = pane !== null;
            pane = name;
            root.dataset.pane = name;
            el("sheetTitle").textContent = title || "";
            for (const body of root.querySelectorAll("[data-pane]")) body.hidden = body.dataset.pane !== name;
            if (!wasOpen) {
                lastFocus = document.activeElement;
                root.hidden = false;
                history.pushState({ sheet: name }, "", location.href);
                viaHistory = true;
                requestAnimationFrame(() => root.classList.add("aberta"));
            }
            requestAnimationFrame(() => {
                const first = root.querySelector(`[data-pane="${name}"] input:not([type=file]):not(.sr), [data-pane="${name}"] select, [data-pane="${name}"] button:not([hidden])`);
                (["vendor", "confirm", "user", "photo"].includes(name) ? panel : first || panel).focus({ preventScroll: true });
            });
            document.dispatchEvent(new CustomEvent("app:sheetopen", { detail: { pane: name } }));
        }

        function close(name) {
            if (pane === null || (name && name !== pane)) return;
            const closing = pane;
            pane = null;
            root.classList.remove("aberta");
            hideTimer = setTimeout(() => { if (pane === null) root.hidden = true; }, 300);
            if (viaHistory) {
                viaHistory = false;
                if (history.state?.sheet) { pendingBack = true; history.back(); }
            }
            if (lastFocus?.isConnected) lastFocus.focus({ preventScroll: true });
            document.dispatchEvent(new CustomEvent("app:sheetclose", { detail: { pane: closing } }));
        }

        function flush() {
            const todo = queued;
            queued = [];
            todo.forEach(fn => fn());
        }
        addEventListener("popstate", () => {
            if (pendingBack) { pendingBack = false; flush(); return; }
            if (pane !== null) { viaHistory = false; close(); }
        });
        // Executa depois que o histórico da folha terminou de voltar (evita corrida com a troca de aba).
        function afterClose(fn) {
            if (pendingBack) { queued.push(fn); setTimeout(() => { if (pendingBack) { pendingBack = false; flush(); } }, 400); }
            else fn();
        }
        root.addEventListener("click", event => {
            if (event.target.closest("[data-sheet-close]")) close();
        });
        root.addEventListener("keydown", event => {
            if (event.key === "Escape") { event.preventDefault(); close(); return; }
            if (event.key !== "Tab") return;
            const items = [...panel.querySelectorAll("button, input, select, textarea, a[href], [tabindex='0']")]
                .filter(node => !node.disabled && node.offsetParent !== null);
            if (!items.length) return;
            const first = items[0];
            const last = items.at(-1);
            if (event.shiftKey && (document.activeElement === first || document.activeElement === panel)) { event.preventDefault(); last.focus(); }
            else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
        });

        // arrastar para baixo fecha
        let startY = null;
        const begin = event => { if (document.documentElement.hasAttribute("data-desk")) return; startY = event.clientY; panel.style.transition = "none"; event.target.setPointerCapture?.(event.pointerId); };
        const move = event => { if (startY !== null) panel.style.transform = `translateY(${Math.max(0, event.clientY - startY)}px)`; };
        const end = event => {
            if (startY === null) return;
            const delta = event.clientY - startY;
            startY = null;
            panel.style.transition = "";
            panel.style.transform = "";
            if (delta > 90) close();
        };
        for (const handle of [panel.querySelector(".folha-alca"), panel.querySelector(".folha-cabeca h2")]) {
            handle.addEventListener("pointerdown", begin);
            handle.addEventListener("pointermove", move);
            handle.addEventListener("pointerup", end);
            handle.addEventListener("pointercancel", end);
        }

        return { open, close, afterClose, get current() { return pane; } };
    })();

    function confirmAction({ title, text, ok = "Confirmar" }) {
        return new Promise(resolve => {
            let settled = false;
            const finish = value => {
                if (settled) return;
                settled = true;
                el("confirmOk").removeEventListener("click", yes);
                el("confirmCancel").removeEventListener("click", no);
                document.removeEventListener("app:sheetclose", closed);
                resolve(value);
            };
            const yes = () => { finish(true); sheet.close("confirm"); };
            const no = () => { finish(false); sheet.close("confirm"); };
            const closed = event => { if (event.detail.pane === "confirm") finish(false); };
            el("confirmText").textContent = text;
            el("confirmOk").textContent = ok;
            el("confirmOk").addEventListener("click", yes);
            el("confirmCancel").addEventListener("click", no);
            document.addEventListener("app:sheetclose", closed);
            sheet.open("confirm", title);
        });
    }

    // ---------- aparência (Dispositivo / Claro / Escuro) ----------
    const themeButtons = [...document.querySelectorAll("#themeChoice [data-tema]")];
    function syncTheme() {
        for (const button of themeButtons) button.setAttribute("aria-checked", String(button.dataset.tema === window.TCTema.modo));
    }
    for (const button of themeButtons) button.addEventListener("click", () => window.TCTema.definir(button.dataset.tema));
    document.addEventListener("tc:tema", syncTheme);
    syncTheme();

    // ---------- toast ----------
    let toastTimer;
    function hideToast() {
        clearTimeout(toastTimer);
        const node = el("toast");
        node.classList.remove("visivel");
        node.hidden = true;
    }
    function toast(text, error = false) {
        const node = el("toast");
        if (!text) return;
        clearTimeout(toastTimer);
        node.textContent = text;
        node.dataset.erro = String(error);
        // Telas de lista têm título grande no topo: o aviso sobe da tab bar. No mapa e no chat fica no topo.
        node.dataset.pos = ["mapa", "conversa"].includes(current) ? "topo" : "base";
        node.hidden = false;
        requestAnimationFrame(() => node.classList.add("visivel"));
        toastTimer = setTimeout(() => {
            node.classList.remove("visivel");
            toastTimer = setTimeout(() => { node.hidden = true; }, 250);
        }, error ? 4200 : 2800);
    }

    // ---------- esqueleto de carregamento ----------
    // kind: "cartao" (lista), "produto" (cartão com rodapé), "grade" (cartão de produto do cliente), "kpi".
    function skeleton(kind = "cartao", count = 3) {
        const bone = cls => { const node = document.createElement("span"); node.className = "esq " + cls; return node; };
        return Array.from({ length: count }, () => {
            const card = document.createElement("div");
            card.setAttribute("aria-hidden", "true");
            if (kind === "tabela") {
                card.className = "esq-tabela-linha";
                const text = document.createElement("div");
                text.append(bone("linha-m"), bone("linha-p"));
                card.append(bone("redondo"), text, bone("linha-p"), bone("pilula"), bone("pilula"), bone("linha-p"));
            } else if (kind === "kpi") {
                card.className = "kpi esq-kpi";
                card.append(bone("linha-p"), bone("linha-g"));
            } else if (kind === "grade") {
                card.className = "produto-card esq-grade";
                const text = document.createElement("div");
                text.append(bone("linha-m"), bone("linha-p"));
                card.append(bone("foto"), text);
            } else {
                card.className = "cartao col esq-cartao";
                const row = document.createElement("div");
                row.className = "produto-linha";
                const text = document.createElement("div");
                text.className = "cartao-tx";
                text.append(bone("linha-m"), bone("linha-p"));
                row.append(bone(kind === "produto" ? "caixa" : "redondo"), text);
                card.append(row);
            }
            return card;
        });
    }

    window.appShell = {
        skeleton, mount, unmount, go, show, setBadge, setBell, setPeer, setContext, setIdentity, toast, sheet, icon, initials, avatarFallback,
        confirm: confirmAction,
        isActive: view => current === view,
        get view() { return current; },
        get role() { return role; },
        onView(listener) { viewListeners.add(listener); return () => viewListeners.delete(listener); },
    };
})();
