/* Tá Chegando · app shell: abas por perfil, navegação por hash, folha inferior, confirmação e toast.
 * Os módulos (mapa, conversa, catálogo, admin) continuam donos da lógica; o shell só cuida da navegação. */
(() => {
    const el = id => document.getElementById(id);
    const ROLES = {
        consumer: {
            label: "Cliente",
            home: "mapa",
            tabs: [["mapa", "Mapa", "i-mapa"], ["buscar", "Buscar", "i-buscar"], ["conversa", "Conversa", "i-chat"], ["perfil", "Perfil", "i-usuario"]],
            titles: { mapa: "Por perto", buscar: "Buscar", conversa: "Conversa", perfil: "Perfil" },
            parents: {},
        },
        vendor: {
            label: "Vendedor",
            home: "mapa",
            tabs: [["mapa", "Rota", "i-rota"], ["chamados", "Chamados", "i-sino"], ["produtos", "Produtos", "i-caixa"], ["perfil", "Perfil", "i-usuario"]],
            titles: { mapa: "Sua rota", chamados: "Chamados", produtos: "Produtos", conversa: "Conversa", perfil: "Perfil" },
            parents: { conversa: "chamados" },
        },
        admin: {
            label: "Super Admin",
            home: "inicio",
            tabs: [["inicio", "Visão geral", "i-grafico"], ["usuarios", "Usuários", "i-usuarios"], ["perfil", "Perfil", "i-usuario"]],
            titles: { inicio: "Visão geral", usuarios: "Usuários", perfil: "Perfil" },
            parents: {},
        },
    };

    let role = null;
    const customTitles = {};
    const dark = matchMedia("(prefers-color-scheme: dark)");

    function themeColor() {
        const inApp = !el("dashboard").hidden;
        el("themeColor").content = dark.matches ? "#171416" : inApp ? "#FFF7EF" : "#BB4938";
    }
    dark.addEventListener?.("change", themeColor);

    // Título grande da tela: a barra mostra o título pequeno só depois que ele sai de vista (como no iOS).
    function updateScroll(section) {
        if (!section || section.dataset.view !== current) return;
        const large = section.querySelector(".tela-titulo");
        const top = section.scrollTop;
        shell().toggleAttribute("data-scrolled", top > 4);
        if (large) shell().toggleAttribute("data-title-out", top > large.offsetTop + large.offsetHeight - 52);
        else shell().removeAttribute("data-title-out");
    }
    for (const section of document.querySelectorAll(".telas > [data-view]")) {
        section.addEventListener("scroll", () => updateScroll(section), { passive: true });
    }

    // Toque com resposta tátil discreta (Android) nas ações principais.
    document.addEventListener("click", event => {
        if (event.target.closest(".btn.brand, .fab, .tab, .pilula.brand, .enviar")) navigator.vibrate?.(8);
    }, { passive: true });

    function setTitle(view, title, sub = "") {
        if (title) customTitles[view] = { title, sub };
        else delete customTitles[view];
        if (current === view) show(view, { animate: false });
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
        const parts = name.trim().split(/\s+/).filter(Boolean);
        return (parts.slice(0, 2).map(p => p[0]).join("") || "?").toUpperCase();
    }

    function renderTabs() {
        const nav = el("tabbar");
        nav.replaceChildren(...ROLES[role].tabs.map(([view, label, ic]) => {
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
    }

    function viewFromHash() {
        const name = location.hash.replace(/^#\/?/, "");
        return allowed(name) ? name : ROLES[role].home;
    }

    function show(view, { animate = true } = {}) {
        if (!role) return;
        const config = ROLES[role];
        const previous = current;
        current = view;
        shell().dataset.view = view;
        for (const section of views()) {
            const active = section.dataset.view === view;
            section.hidden = !active;
            if (active && animate && previous !== view) {
                section.classList.remove("entrando");
                void section.offsetWidth;
                section.classList.add("entrando");
            }
        }
        const tabView = config.parents[view] || view;
        for (const tab of el("tabbar").children) {
            if (tab.dataset.tab === tabView) tab.setAttribute("aria-current", "page");
            else tab.removeAttribute("aria-current");
        }
        el("appBack").hidden = !config.parents[view];
        const custom = customTitles[view];
        el("appTitle").textContent = custom?.title || config.titles[view];
        el("appSub").textContent = custom?.sub || "";
        el("appSub").hidden = !custom?.sub;
        document.title = (custom?.title || config.titles[view]) + " | Tá Chegando";
        const section = views().find(node => node.dataset.view === view);
        const large = section?.querySelector(".tela-titulo");
        shell().toggleAttribute("data-large", Boolean(large));
        shell().toggleAttribute("data-scrolled", Boolean(section && section.scrollTop > 8));
        updateScroll(section);
        if (badges[view]) setBadge(view, 0);
        viewListeners.forEach(listener => listener(view, previous));
    }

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
            badge.setAttribute("aria-hidden", "true");
            tab.append(badge);
        }
        badge.textContent = count > 9 ? "9+" : String(count);
        tab.setAttribute("aria-description", count === 1 ? "1 novidade" : count + " novidades");
    }

    function mount(nextRole, info) {
        role = ROLES[nextRole] ? nextRole : "consumer";
        const config = ROLES[role];
        shell().dataset.role = role;
        const name = info.name || "Sua conta";
        el("profileInitials").textContent = initials(name);
        el("profileName").textContent = name;
        el("profileEmail").textContent = info.email || "";
        el("profileRole").textContent = config.label;
        themeColor();
        renderAccount(info);
        renderTabs();
        const start = viewFromHash();
        history.replaceState(null, "", "#/" + start);
        show(start, { animate: false });
    }

    function renderAccount(info) {
        const rows = [
            ["i-usuario", "Tipo de conta", ROLES[role].label],
            ["i-check", "Situação", "Ativa"],
            ["i-cadeado", "Dados", info.demo ? "Teste neste navegador" : "Conta Tá Chegando"],
        ];
        el("profileAccount").replaceChildren(...rows.map(([ic, label, value]) => {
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
        for (const key of Object.keys(customTitles)) delete customTitles[key];
        if (location.hash) history.replaceState(null, "", location.pathname + location.search);
        requestAnimationFrame(themeColor);
    }

    addEventListener("hashchange", () => {
        if (!role) return;
        const view = viewFromHash();
        if ("#/" + view !== location.hash) history.replaceState(history.state, "", "#/" + view);
        show(view);
    });
    el("appBack").addEventListener("click", () => {
        const parent = role && ROLES[role].parents[current];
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
                const first = root.querySelector(`[data-pane="${name}"] input:not([type=file]):not(.sr), [data-pane="${name}"] button`);
                (["vendor", "confirm", "user", "photo"].includes(name) ? panel : first || panel).focus({ preventScroll: true });
            });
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
            const items = [...panel.querySelectorAll("button, input, a[href], [tabindex='0']")]
                .filter(node => !node.disabled && node.offsetParent !== null);
            if (!items.length) return;
            const first = items[0];
            const last = items.at(-1);
            if (event.shiftKey && (document.activeElement === first || document.activeElement === panel)) { event.preventDefault(); last.focus(); }
            else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
        });

        // arrastar para baixo fecha
        let startY = null;
        const begin = event => { startY = event.clientY; panel.style.transition = "none"; event.target.setPointerCapture?.(event.pointerId); };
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
            if (kind === "kpi") {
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
        skeleton, mount, unmount, go, show, setBadge, setTitle, toast, sheet, icon, initials,
        confirm: confirmAction,
        isActive: view => current === view,
        get view() { return current; },
        get role() { return role; },
        onView(listener) { viewListeners.add(listener); return () => viewListeners.delete(listener); },
    };
})();
