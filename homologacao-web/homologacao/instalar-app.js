/*
 * PWA da /homologacao: registro do service worker, detecção de app instalado e aviso "Instalar o Tá Chegando".
 * Carregado por /homologacao/index.html e pela tela de conta do site (/cadastro, em qualquer modo). Em qualquer outra página não faz nada.
 *
 * Regras do aviso:
 *  - nunca aparece com o app já instalado (modo standalone) nem no desktop;
 *  - no máximo 2 exibições por dispositivo, a 2ª só depois de 7 dias e em outra sessão;
 *  - Android/Chrome usa o diálogo nativo (beforeinstallprompt); iOS e demais mostram o passo a passo.
 *
 * Eventos de métrica saem por window "tc:pwa-event" e por window.TCPwaTrack(evento), se existir.
 */
(() => {
    "use strict";
    const query = new URLSearchParams(location.search);
    const onApp = /^\/homologacao(\/|$)/.test(location.pathname);
    // Telas de conta do site (/cadastro: entrar e criar conta), exceto o retorno do Google; as páginas institucionais não recebem o aviso.
    const onLogin = /^\/cadastro\/?$/.test(location.pathname) &&
        !query.has("code") && !query.has("error") && !location.hash.includes("error");
    if (!onApp && !onLogin) return;

    const KEY = "tc_install_hint_v2"; // trocar o sufixo zera o contador de exibições em todos os aparelhos
    const KEY_DEVICE = "tc_pwa_device";
    const KEY_OPEN = "tc_pwa_open_day";
    const KEY_INSTALLED = "tc_pwa_installed";
    const KEY_SESSION = "tc_install_hint_session_v2";
    const MAX_VIEWS = 2;
    const GAP_MS = 7 * 24 * 60 * 60 * 1000;
    const DELAY_MS = 3000;
    const DELAY_LANDING_MS = 1200;

    const store = {
        get(k) { try { return localStorage.getItem(k); } catch { return null; } },
        set(k, v) { try { localStorage.setItem(k, v); return true; } catch { return false; } },
    };
    const session = {
        get(k) { try { return sessionStorage.getItem(k); } catch { return null; } },
        set(k, v) { try { sessionStorage.setItem(k, v); } catch { /* modo privado */ } },
    };

    // ---------- ambiente ----------
    const ua = navigator.userAgent || "";
    const isIOS = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    const isAndroid = /Android/i.test(ua);
    const standalone = matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;

    function detect() {
        if (isIOS) {
            if (/CriOS/.test(ua)) return { os: "ios", browser: "chrome", kind: "ios-outro" };
            if (/FxiOS/.test(ua)) return { os: "ios", browser: "firefox", kind: "ios-outro" };
            if (/EdgiOS/.test(ua)) return { os: "ios", browser: "edge", kind: "ios-outro" };
            if (/FBAN|FBAV|Instagram|WhatsApp|Line\/|TikTok|Snapchat|Twitter|MicroMessenger/i.test(ua) || !/Safari\//.test(ua)) {
                return { os: "ios", browser: "webview", kind: "webview" };
            }
            return { os: "ios", browser: "safari", kind: "ios-safari" };
        }
        if (isAndroid) {
            if (/; wv\)|FBAN|FBAV|Instagram|WhatsApp|Line\/|TikTok|Snapchat|Twitter|MicroMessenger/i.test(ua)) {
                return { os: "android", browser: "webview", kind: "webview" };
            }
            if (/Firefox/.test(ua)) return { os: "android", browser: "firefox", kind: "android-firefox" };
            const browser = /SamsungBrowser/.test(ua) ? "samsung" : /EdgA/.test(ua) ? "edge" : /OPR\//.test(ua) ? "opera" : "chrome";
            return { os: "android", browser, kind: "android" };
        }
        return { os: "desktop", browser: "other", kind: "desktop" };
    }
    const env = detect();

    // ---------- métricas ----------
    function deviceId() {
        let id = store.get(KEY_DEVICE);
        if (!id) {
            id = (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2));
            store.set(KEY_DEVICE, id);
        }
        return id;
    }
    function track(event) {
        const detail = {
            event, device_id: deviceId(), platform: env.os, browser: env.browser,
            display_mode: standalone ? "standalone" : "browser", at: new Date().toISOString(),
        };
        try { window.dispatchEvent(new CustomEvent("tc:pwa-event", { detail })); } catch { /* sem CustomEvent */ }
        try { if (typeof window.TCPwaTrack === "function") window.TCPwaTrack(detail); } catch { /* métrica nunca quebra o app */ }
    }

    // No login do site o navegador ainda não conhece o manifesto do app: declara aqui, só para quem vai ver o aviso.
    if (onLogin) {
        const add = (tag, attrs) => {
            const el = document.createElement(tag);
            Object.entries(attrs).forEach(([k, v]) => el.setAttribute(k, v));
            document.head.appendChild(el);
        };
        add("link", { rel: "manifest", href: "/homologacao/manifest.webmanifest" });
        add("link", { rel: "apple-touch-icon", href: "/apple-touch-icon.png?v=3" });
        add("meta", { name: "mobile-web-app-capable", content: "yes" });
        add("meta", { name: "apple-mobile-web-app-capable", content: "yes" });
        add("meta", { name: "apple-mobile-web-app-title", content: "Tá Chegando" });
    }

    // ---------- service worker e atualização silenciosa ----------
    // O sw.js muda a cada deploy. Quando o navegador instala a versão nova com o app aberto, o app se recarrega
    // sozinho, sem aviso, na primeira hora segura (vendedor ao vivo espera). A busca por versão nova é um pedido
    // minúsculo do sw.js, feito só quando o app volta para a tela (no máximo a cada 30 min), nunca em intervalo.
    if ("serviceWorker" in navigator) {
        const hadController = !!navigator.serviceWorker.controller;
        let registration = null;
        let pending = false;
        let lastCheck = Date.now();
        const aovivo = () => document.getElementById("sellerControls")?.dataset.state === "live";
        function reloadIfPending() {
            if (!pending || aovivo()) return;
            let last = 0;
            try { last = Number(sessionStorage.getItem("tc_sw_reload")) || 0; } catch { /* ignora */ }
            if (Date.now() - last < 60_000) return;
            try { sessionStorage.setItem("tc_sw_reload", String(Date.now())); } catch { /* ignora */ }
            location.reload();
        }
        window.addEventListener("load", () => {
            navigator.serviceWorker.register("/homologacao/sw.js", { scope: "/homologacao" })
                .catch(() => navigator.serviceWorker.register("/homologacao/sw.js"))
                .then((reg) => { registration = reg || null; })
                .catch(() => {});
        });
        navigator.serviceWorker.addEventListener("controllerchange", () => {
            if (!hadController) return; // primeira instalação: nada para trocar
            pending = true;
            if (document.hidden) reloadIfPending();
        });
        document.addEventListener("visibilitychange", () => {
            if (document.hidden) { reloadIfPending(); return; }
            if (pending) { reloadIfPending(); return; }
            if (registration && Date.now() - lastCheck > 30 * 60_000) {
                lastCheck = Date.now();
                registration.update().catch(() => {});
            }
        });
    }

    // ---------- app instalado: ajustes de tela cheia ----------
    if (standalone) {
        document.documentElement.classList.add("tc-standalone");
        document.querySelectorAll('a.logo[href="/"]').forEach((a) => a.setAttribute("href", "/homologacao"));
        const day = new Date().toISOString().slice(0, 10);
        if (store.get(KEY_OPEN) !== day) {
            store.set(KEY_OPEN, day);
            track("standalone_open");
        }
        store.set(KEY_INSTALLED, "1");
        return;
    }

    // ---------- instalação (Android/Chrome) ----------
    let deferred = null;
    window.addEventListener("beforeinstallprompt", (event) => {
        event.preventDefault();
        deferred = event;
        if (sheet) render();
    });
    window.addEventListener("appinstalled", () => {
        deferred = null;
        store.set(KEY_INSTALLED, "1");
        track("app_installed");
        close(false);
    });

    if (env.kind === "desktop" || store.get(KEY_INSTALLED) === "1") return;

    // ---------- controle de frequência ----------
    function readState() {
        try {
            const s = JSON.parse(store.get(KEY) || "null");
            if (s && Number.isFinite(s.n) && Number.isFinite(s.last)) return s;
        } catch { /* contador corrompido: recomeça */ }
        return { n: 0, last: 0 };
    }
    function mayShow() {
        if (session.get(KEY_SESSION)) return false;
        const s = readState();
        if (s.n >= MAX_VIEWS) return false;
        return s.n === 0 || Date.now() - s.last >= GAP_MS;
    }
    // O /homologacao chama hold() quando não há sessão: true = fica na tela de entrada e mostra o aviso.
    window.TCInstallHint = {
        hold() {
            if (finished || !mayShow()) return false;
            document.body.dataset.landing = "1";
            schedule();
            return true;
        },
    };

    function countView() {
        const s = readState();
        store.set(KEY, JSON.stringify({ n: s.n + 1, last: Date.now() }));
        session.set(KEY_SESSION, "1");
    }

    // ---------- conteúdo por plataforma ----------
    const SHARE_ICON = '<svg class="tc-ih-share" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false">' +
        '<path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" d="M12 15V3m0 0L8 7m4-4 4 4M6 11H5a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-8a1 1 0 0 0-1-1h-1"/></svg>';

    const COPY = {
        "ios-safari": {
            title: "Instalar o Tá Chegando",
            text: "Use como app no celular: acesso rápido e tela cheia.",
            steps: [`Toque em ${SHARE_ICON} <b>Compartilhar</b> na barra do Safari.`, "Escolha <b>Adicionar à Tela de Início</b>.", "Confirme em <b>Adicionar</b> e abra pelo ícone."],
        },
        "ios-outro": {
            title: "Instalar o Tá Chegando",
            text: "Use como app no celular: acesso rápido e tela cheia.",
            steps: [`Toque em ${SHARE_ICON} <b>Compartilhar</b> no topo do navegador.`, "Escolha <b>Adicionar à Tela de Início</b>.", "Confirme em <b>Adicionar</b> e abra pelo ícone."],
        },
        "android": {
            title: "Instalar o Tá Chegando",
            text: "Use como app no celular: acesso rápido e tela cheia.",
            steps: ["Toque no menu <b>⋮</b> do navegador.", "Escolha <b>Instalar app</b> (ou <b>Adicionar à tela inicial</b>).", "Confirme e abra pelo ícone."],
        },
        "android-firefox": {
            title: "Instalar o Tá Chegando",
            text: "Use como app no celular: acesso rápido e tela cheia.",
            steps: ["Toque no menu <b>⋮</b> do Firefox.", "Escolha <b>Instalar</b>.", "Confirme e abra pelo ícone."],
        },
        "webview": {
            title: "Abra no navegador",
            text: "Este navegador interno não permite instalar o app. Abra o Tá Chegando no Safari ou no Chrome:",
            steps: ["Toque em <b>⋯</b> ou <b>⋮</b> no canto da tela.", "Escolha <b>Abrir no navegador</b> (Safari ou Chrome).", "Lá, siga o aviso para instalar."],
        },
    };

    // ---------- interface ----------
    let root = null;
    let sheet = null;
    let lastFocus = null;
    let finished = false;

    function build() {
        root = document.createElement("div");
        root.className = "tc-ih";
        root.innerHTML =
            '<div class="tc-ih-fundo" data-ih-fechar></div>' +
            '<section class="tc-ih-folha" role="dialog" aria-modal="true" aria-labelledby="tcIhTitulo" tabindex="-1">' +
            '<div class="tc-ih-alca" aria-hidden="true"></div>' +
            '<div class="tc-ih-topo"><img src="/icon-192.png" alt="" width="44" height="44">' +
            '<h2 id="tcIhTitulo"></h2></div>' +
            '<p class="tc-ih-texto"></p>' +
            '<ol class="tc-ih-passos"></ol>' +
            '<button type="button" class="btn or tc-ih-primario"></button>' +
            '<button type="button" class="tc-ih-secundario" data-ih-fechar>Agora não</button>' +
            '</section>';
        document.body.appendChild(root);
        sheet = root.querySelector(".tc-ih-folha");

        root.addEventListener("click", (e) => {
            if (e.target.closest("[data-ih-fechar]")) close(true, "hint_dismissed");
        });
        root.querySelector(".tc-ih-primario").addEventListener("click", onPrimary);
        root.addEventListener("keydown", onKey);
        enableDrag();
    }

    function render() {
        const copy = COPY[env.kind];
        const canPrompt = env.kind === "android" && !!deferred;
        sheet.querySelector("#tcIhTitulo").textContent = copy.title;
        sheet.querySelector(".tc-ih-texto").textContent = copy.text;
        const list = sheet.querySelector(".tc-ih-passos");
        list.hidden = canPrompt;
        list.innerHTML = canPrompt ? "" : copy.steps.map((s, i) => `<li><span class="tc-ih-num">${i + 1}</span><span>${s}</span></li>`).join("");
        sheet.querySelector(".tc-ih-primario").textContent = canPrompt ? "Instalar" : "Entendi";
    }

    async function onPrimary() {
        if (env.kind === "android" && deferred) {
            const evt = deferred;
            deferred = null;
            try {
                await evt.prompt();
                const { outcome } = await evt.userChoice;
                if (outcome === "accepted") {
                    store.set(KEY_INSTALLED, "1");
                    track("install_accepted");
                    close(false);
                    return;
                }
                track("install_declined");
            } catch { /* diálogo indisponível: segue para o fechamento normal */ }
            close(false);
            return;
        }
        close(true, "hint_ack");
    }

    function open() {
        if (finished || sheet) return;
        countView();
        build();
        render();
        track("hint_shown");
        lastFocus = document.activeElement;
        requestAnimationFrame(() => {
            root.classList.add("aberto");
            sheet.focus({ preventScroll: true });
        });
    }

    function close(report, event) {
        finished = true;
        if (report && event) track(event);
        if (!root) return;
        const node = root;
        root = null;
        sheet = null;
        node.classList.remove("aberto");
        const remove = () => node.remove();
        node.addEventListener("transitionend", remove, { once: true });
        setTimeout(remove, 400);
        if (lastFocus && lastFocus.focus) lastFocus.focus({ preventScroll: true });
    }

    function onKey(e) {
        if (e.key === "Escape") { e.preventDefault(); close(true, "hint_dismissed"); return; }
        if (e.key !== "Tab") return;
        const items = [...sheet.querySelectorAll("button:not([hidden])")];
        if (!items.length) return;
        const first = items[0];
        const last = items[items.length - 1];
        if (e.shiftKey && (document.activeElement === first || document.activeElement === sheet)) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }

    function enableDrag() {
        let startY = null;
        const handle = sheet.querySelector(".tc-ih-alca");
        const zone = sheet.querySelector(".tc-ih-topo");
        const begin = (e) => { startY = e.clientY; sheet.style.transition = "none"; };
        const move = (e) => {
            if (startY === null) return;
            sheet.style.transform = `translateY(${Math.max(0, e.clientY - startY)}px)`;
        };
        const end = (e) => {
            if (startY === null) return;
            const delta = e.clientY - startY;
            startY = null;
            sheet.style.transition = "";
            sheet.style.transform = "";
            if (delta > 80) close(true, "hint_dismissed");
        };
        [handle, zone].forEach((el) => {
            el.addEventListener("pointerdown", begin);
            el.addEventListener("pointermove", move);
            el.addEventListener("pointerup", end);
            el.addEventListener("pointercancel", end);
        });
    }

    // ---------- quando mostrar ----------
    // Espera o painel (#dashboard) ou a tela de entrada (#login, no modo de homologação ou sem sessão) ficarem visíveis.
    function ready() {
        const dash = document.getElementById("dashboard");
        const login = document.getElementById("login");
        if (onLogin) return true;
        const landing = document.body.dataset.demoAccess === "enabled" || document.body.dataset.landing === "1";
        if (dash && !dash.hidden) return true;
        return landing && login && !login.hidden;
    }

    let timer = null;
    function schedule() {
        if (finished || sheet || timer || !mayShow()) return;
        if (!ready()) return;
        const delay = onLogin || document.body.dataset.landing === "1" ? DELAY_LANDING_MS : DELAY_MS;
        timer = setTimeout(() => {
            timer = null;
            if (ready() && mayShow() && !document.hidden) open();
        }, delay);
    }

    function start() {
        if (!mayShow()) return;
        const observer = new MutationObserver(schedule);
        ["dashboard", "login"].forEach((id) => {
            const node = document.getElementById(id);
            if (node) observer.observe(node, { attributes: true, attributeFilter: ["hidden"] });
        });
        schedule();
    }

    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
    else start();
})();
