(() => {
    const api = window.tachegandoTestApi;
    const mapAdapter = window.tachegandoMap;
    const el = id => document.getElementById(id);
    const map = el("map");
    const demoAccess = document.body.dataset.demoAccess === "enabled";
    const demoProfiles = el("demoProfiles");
    if (demoProfiles) demoProfiles.hidden = !demoAccess;
    if (el("testeBloco")) el("testeBloco").hidden = !demoAccess;
    let session;
    let movement;
    let mapTimer;
    let followId = null;
    let selectedId = null;
    let panelState = "mid";
    let panelCount = 0;
    let panelSignature = "";
    let clientPosition;
    let nearbyObserved = false;
    let nearbyRetryAt = 0;
    let clientPins = [];
    let chat;
    let stopLocation;
    let stopAvisos;
    let stopAssinatura;
    let stopVendorPix;
    let stopPush;
    let stopCredentials;
    let motionAvailable = true;
    let markersRequest = 0;
    let markersApplied = 0;
    const searchingCopy = "Assim que um deles entrar na rota, aparece no mapa.";
    let unwatchPerfil;
    let markers = [];
    let markersLoaded = false;
    let disconnectChat;
    let sellerPosition;
    let sellerTrail = [];
    let savedRoutePoint;
    let demoSavedRoute;
    let disconnectCatalog;
    let disconnectAdmin;
    let stopAjuda;
    let disconnectPresence;
    let signingIn = false;
    let signingOut = false;
    let accountClient;
    let backend; // dados reais (Supabase) quando a conta é de verdade; nos perfis de teste fica vazio
    let vendorAnnounced = false;
    let journeyTimer;
    let journeyStart = 0;

    // Foto do vendedor: o RPC pode devolver URL, data URL, base64 puro ou um objeto com esses campos.
    const demoVendorIds = new Set((api.demoVendors ?? []).map(item => item.id));
    let perfil = window.tachegandoPerfil;
    const shellApi = () => window.appShell;
    const avatars = new Map();
    function avatarSource(value) {
        if (!value) return null;
        if (typeof value === "object") return avatarSource(value.url ?? value.data ?? value.avatar ?? value.photo);
        if (typeof value !== "string") return null;
        if (/^(data:|https?:|\/|blob:)/.test(value)) return value;
        return /^[A-Za-z0-9+/=\s]+$/.test(value) ? "data:image/jpeg;base64," + value.replace(/\s+/g, "") : null;
    }
    async function loadAvatar(point) {
        if (!point.has_photo) return null;
        const key = point.vendor_id + ":" + (point.avatar_revision ?? 0);
        if (!avatars.has(key)) {
            avatars.set(key, null);
            try {
                const result = await rpc("app_get_map_avatar", { p_vendor_id: point.vendor_id });
                if (result.ok) avatars.set(key, avatarSource(await result.json()));
            } catch { /* sem foto: segue o ícone */ }
        }
        return avatars.get(key);
    }
    function setAvatar(node, url, iconId) {
        if (!node) return;
        if (url) {
            const image = document.createElement("img");
            image.alt = "";
            image.src = url;
            node.replaceChildren(image);
        } else node.replaceChildren(window.appShell.icon(iconId));
    }

    function draw(user, vendors = [], traveled = []) {
        mapAdapter.update(map, JSON.stringify({ user, vendors, traveled, route: [], locations: [], heatZones: [] }));
    }

    async function rpc(name, body = {}) {
        if (!accountClient) return api.rpc(name, session.access_token, body);

        const args = name === "app_get_map_markers" ? { p_vendor_id: null } : body;
        const { data, error } = await accountClient.rpc(name, args);
        return { ok: !error, missing: error?.code === "PGRST202", json: async () => data };
    }

    function drawSeller() {
        draw(savedRoutePoint ?? sellerPosition, savedRoutePoint ? [] : clientPins, sellerTrail);
    }

    // ---------- identidade (nome e foto do vendedor vêm do perfil editável) ----------
    async function applyIdentity() {
        const current = session;
        if (!current) return;
        const details = current.user.user_metadata;
        const saved = await perfil.get(current.user.id);
        if (current !== session) return;
        shellApi().setIdentity({ name: saved.name || details.name || "Sua conta", photo: saved.photo });
    }

    // ---------- vendedores por perto (cliente) ----------
    const currentMarker = () => markers.find(item => item.id === selectedId) ?? markers[0];

    function metersBetween(a, b) {
        const rad = value => value * Math.PI / 180;
        const dLat = rad(b[0] - a[0]);
        const dLng = rad(b[1] - a[1]);
        const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[0])) * Math.cos(rad(b[0])) * Math.sin(dLng / 2) ** 2;
        return 2 * 6371000 * Math.asin(Math.sqrt(h));
    }
    function distanceText(marker) {
        if (!clientPosition) return "";
        const meters = metersBetween(clientPosition, marker.location);
        return meters < 1000 ? "a " + Math.max(10, Math.round(meters / 10) * 10) + " m" : "a " + (meters / 1000).toFixed(1).replace(".", ",") + " km";
    }
    const metaText = marker => [distanceText(marker), "Ao vivo agora"].filter(Boolean).join(" · ");

    function callBlock() {
        if (!markers.length) return "Nenhum vendedor por perto agora.";
        return "";
    }
    function paintCallButton() {
        el("callVendor").setAttribute("aria-disabled", String(Boolean(callBlock())));
        el("sheetCall").setAttribute("aria-disabled", String(Boolean(callBlock())));
    }

    // Abre a tela de conversa com o vendedor (nada é enviado até o cliente escrever e enviar).
    function messageVendor(id) {
        const blocked = callBlock();
        if (blocked) { shellApi().toast(blocked); return; }
        const marker = markers.find(item => item.id === id) ?? currentMarker();
        if (marker) chat?.compose({ id: marker.id, name: marker.name, avatar: marker.avatar });
    }

    function mapVendors() {
        const multi = markers.length > 1;
        return markers.map(item => ({ ...item, selected: multi && item.id === currentMarker()?.id }));
    }
    function drawBuyer() {
        draw(clientPosition, mapVendors(), markers[0]?.traveled);
        if (!backend || !clientPosition || nearbyObserved || Date.now() < nearbyRetryAt ||
            !["mapa", "buscar"].includes(shellApi().view) || document.visibilityState !== "visible") return;
        const nearby = markers.find(item => metersBetween(clientPosition, item.location) <= 2000);
        if (!nearby) return;
        nearbyRetryAt = Date.now() + 30_000;
        const viewer = session;
        backend.observeNearby(nearby.id).then(saved => {
            if (viewer === session) nearbyObserved = Boolean(saved);
        }).catch(() => {});
    }

    function select(id, { focus = true, reveal = true } = {}) {
        if (!markers.some(item => item.id === id)) return;
        selectedId = id;
        const marker = currentMarker();
        drawBuyer();
        if (focus) mapAdapter.focus(map, marker.location);
        paintBuyerCard();
        for (const node of el("vendorPanel").querySelectorAll("[data-id]")) {
            const on = node.dataset.id === id;
            node.dataset.selecionado = String(on);
            if (on && reveal) node.scrollIntoView?.({ block: "nearest", inline: "center", behavior: "smooth" });
        }
    }

    // Cartão minimalista: o cartão inteiro abre os detalhes/produtos; o botão redondo abre a conversa.
    function vendorItem(marker, className) {
        const item = document.createElement("article");
        item.className = className;
        item.dataset.id = marker.id;
        item.dataset.selecionado = String(marker.id === currentMarker()?.id);
        const top = document.createElement("button");
        top.type = "button";
        top.className = "vcartao-topo";
        const avatar = document.createElement("span");
        avatar.className = "vend-avatar";
        setAvatar(avatar, marker.avatar, "i-bike");
        const text = document.createElement("span");
        text.className = "vcartao-tx";
        const name = document.createElement("b");
        name.textContent = marker.name;
        const meta = document.createElement("small");
        meta.textContent = [distanceText(marker), "ao vivo"].filter(Boolean).join(" · ");
        text.append(name, meta);
        top.append(avatar, text);
        top.setAttribute("aria-label", marker.name + ", ver detalhes e produtos");
        const open = () => { select(marker.id, { reveal: false }); openVendorSheet(marker.id); };
        top.addEventListener("click", open);
        const message = document.createElement("button");
        message.type = "button";
        message.className = "vcartao-msg";
        message.setAttribute("aria-label", "Enviar mensagem para " + marker.name);
        message.append(shellApi().icon("i-chat"));
        message.setAttribute("aria-disabled", String(Boolean(callBlock())));
        message.addEventListener("click", event => { event.stopPropagation(); messageVendor(marker.id); });
        item.addEventListener("click", event => { if (!event.target.closest("button")) open(); });
        item.append(top, message);
        return item;
    }
    const vendorCard = marker => vendorItem(marker, "vcartao");
    const vendorRow = marker => vendorItem(marker, "vlinha");

    function setPanel(state) {
        panelState = state;
        const panel = el("vendorPanel");
        panel.dataset.state = state;
        el("panelToggle").textContent = state === "max" ? "Ver no mapa" : "Ver lista";
        el("panelHandle").setAttribute("aria-expanded", String(state !== "min"));
    }
    function stepPanel(direction) {
        const order = ["min", "mid", "max"];
        setPanel(order[Math.min(2, Math.max(0, order.indexOf(panelState) + direction))]);
    }

    // Um vendedor: o cartão de sempre. Dois ou mais: painel arrastável sobre o mapa.
    function renderPanel() {
        const multi = markers.length > 1;
        el("vendorPanel").hidden = !multi;
        el("mapChip").hidden = !multi;
        el("buyerControls").hidden = multi;
        if (!multi) { panelCount = 0; panelSignature = ""; return; }
        if (panelCount < 2) setPanel("mid");
        panelCount = markers.length;
        const label = markers.length + " vendedores por perto";
        el("panelCount").textContent = label;
        const seguido = markers.find(item => item.id === followId);
        el("mapChipText").textContent = seguido ? "Acompanhando " + seguido.name : markers.length + " por perto";
        const signature = markers.map(item => [item.id, item.name, item.avatar?.length ?? 0, metaText(item)].join(":")).join("|");
        if (signature === panelSignature) return;
        panelSignature = signature;
        el("panelCarousel").replaceChildren(...markers.map(vendorCard));
        el("panelList").replaceChildren(...markers.map(vendorRow));
    }

    function paintBuyerCard() {
        const marker = currentMarker();
        const following = Boolean(marker) && followId === marker.id;
        // Sem vendedor por perto: em vez do cartão e do botão Chamar, a animação de busca.
        el("buyerSearching").hidden = Boolean(marker);
        el("mapRadar").hidden = Boolean(marker);
        el("buyerCard").hidden = !marker;
        el("buyerActions").hidden = !marker;
        el("searchingText").textContent = searchingCopy;
        el("vendorChoice").hidden = !marker;
        el("buyerDetails").hidden = !marker;
        el("buyerVendorName").textContent = marker ? marker.name : "Procurando vendedores";
        setAvatar(el("buyerAvatar"), marker?.avatar, "i-bike");
        el("vendorChoice").lastChild.textContent = following ? "Acompanhando" : "Acompanhar";
        el("buyerStatus").textContent = marker
            ? [distanceText(marker), following ? "Acompanhando ao vivo." : "Compartilhando a localização ao vivo."].filter(Boolean).join(" · ")
            : "Aguardando um vendedor compartilhar a localização.";
        paintCallButton();
    }

    function showDashboard() {
        const shell = window.appShell;
        const details = session.user.user_metadata;
        const isVendor = details.role === "vendor";
        const isAdmin = details.role === "admin";
        el("login").hidden = true;
        el("dashboard").hidden = false;
        endBoot();
        shell.mount(details.role, { name: details.name, email: session.user.email, demo: !accountClient });
        motionAvailable = true;
        stopCredentials = window.TCCredenciais.start(accountClient, session.user);
        const pushCtx = { client: accountClient, user: session.user, kind: details.role === "admin" ? "admin" : details.role, tipo: details.role === "admin" ? "admin" : details.role };
        stopPush = window.TCPush?.conectar(pushCtx);
        window.TCPush?.oferecerNoIcone(pushCtx);
        if (details.role === "support") {
            // Empresa da Rede de Apoio: só "Minha empresa" e Perfil.
            const empresaOff = window.TCApoio.conectarEmpresa({ client: accountClient, demo: !accountClient });
            applyIdentity();
            disconnectAdmin = empresaOff;
            return;
        }
        disconnectPresence = backend ? backend.startPresence() : watchPresence(session);
        if (isVendor || details.role === "consumer") {
            const tourId = accountClient ? session.user.id : "demo:" + details.role;
            window.TCTour?.botaoRever(details.role, tourId);
            window.TCTour?.iniciarSePendente(details.role, tourId);
        }
        stopAvisos = window.TCAvisos?.start(details.role, backend?.avisos, session.user.id);
        // Assinatura do vendedor. Perfis de teste: pagamento simulado. Contas reais: só aparece quando a cobrança está ligada
        // no servidor (billing_live, que se liga junto com o Mercado Pago); até lá backend.billing() devolve null e nada é mostrado.
        if (isVendor && !backend) stopAssinatura = window.TCAssinaturaUi?.start(session);
        else if (isVendor) {
            const quem = session.user.id;
            backend.billing().then(realApi => {
                if (!realApi) return;
                if (session?.user.id !== quem || stopAssinatura || !el("dashboard") || el("dashboard").hidden) { realApi.dispose(); return; }
                stopAssinatura = window.TCAssinaturaUi?.start(session, realApi);
            });
        }
        if (isAdmin) {
            const adminUi = window.tachegandoAdminUi.connect(session, backend?.admin);
            const apoioOff = window.TCApoio?.admin(accountClient);
            const painelOff = window.TCPainel?.connect(session, backend?.admin);
            const notifOff = window.TCNotif?.connect(session, backend?.admin?.push, { nome: details.name, email: session.user.email });
            disconnectAdmin = () => { apoioOff?.(); painelOff?.(); notifOff?.(); return adminUi?.(); };
            return;
        }
        applyIdentity();
        unwatchPerfil = perfil.watch(() => { applyIdentity(); });
        if (isVendor) { const ajudaOff = window.TCApoio?.ligarAjuda({ client: accountClient, demo: !accountClient, ler: browserPosition }); stopAjuda = ajudaOff; }
        if (isVendor) stopVendorPix = window.TCVendedorPix.connect({ client: accountClient, userId: session.user.id });
        el("sellerControls").hidden = !isVendor;
        el("buyerControls").hidden = isVendor;
        setJourney("off");
        disconnectCatalog = window.tachegandoCatalogUi.connect(session, backend?.catalogo);
        mapAdapter.mount(map, () => {}, id => {
            if (markers.length > 1) {
                select(id);
                if (panelState === "min") setPanel("mid");
            } else openVendorSheet(id);
        });
        draw(undefined);
        const me = { id: backend?.me.chatId ?? session.user.id, name: details.name || (isVendor ? "Vendedor" : "Cliente") };
        chat = window.tachegandoChat.connect(details.role, {
            me,
            store: backend?.conversas,
            perfil: backend?.perfil,
            demoVendorIds: backend ? new Set() : demoVendorIds,
            readPosition: browserPosition,
            lastPosition: () => clientPosition,
            updatePins: pins => { clientPins = pins; if (isVendor) drawSeller(); },
            focusPin: position => mapAdapter.focus(map, position),
        });
        disconnectChat = () => chat?.disconnect();
        stopLocation = window.TCLocation?.start({
            role: details.role,
            userId: session.user.id,
            read: browserPosition,
            onPosition: position => {
                clientPosition = position;
                mapAdapter.focus(map, position);
                if (!isVendor) { drawBuyer(); renderPanel(); paintBuyerCard(); }
            },
        });
        if (!isVendor) {
            renderVendorList();
            paintBuyerCard();
            shell.setContext("mapa", "Perto de você");
            refreshMarkers();
            mapTimer = setInterval(refreshMarkers, 2_000);
        }
    }

    // Tela de carregamento ao abrir/recarregar (o relógio de 3 s para trocar spinner por esqueleto está em app-tema.js,
    // que carrega primeiro). A tela de entrada só aparece quando já sabemos que não há sessão (nunca pisca antes do app).
    // A abertura (app-splash.js) abre o fundo em círculo sobre o app já pronto; sem ela, só esconde.
    function endBoot() {
        const boot = el("boot");
        if (boot.hidden) return;
        if (window.TCSplash) window.TCSplash.abrir(); else boot.hidden = true;
    }
    function revealLogin() {
        el("login").hidden = false;
        endBoot();
    }

    async function signIn(request) {
        if (signingIn || session) return;
        signingIn = true;
        const error = el("loginError");
        error.hidden = true;
        try {
            const result = await request();
            if (!result) { revealLogin(); return; } // sem sessão: entrar ou criar conta, aqui mesmo
            if (result.pendente) return;           // conta sem perfil pronto: o cadastro já está na tela
            if (!result.ok) {
                api.clearProfile();
                const detail = await result.json();
                throw Error(detail.message || "Confira os dados de homologação.");
            }
            session = await result.json();
            if (!backend) api.rememberSession(session.access_token);
            showDashboard();
        } catch (reason) {
            error.textContent = reason.message || "Não foi possível entrar na homologação.";
            error.hidden = false;
            revealLogin();
        } finally {
            signingIn = false;
        }
    }

    function watchPresence(current) {
        async function verify() {
            if (session !== current || signingOut) return;
            try {
                const valid = await api.heartbeat(current.access_token);
                if (!valid && session === current) await signOut("Sessão encerrada. Seu acesso pode ter sido suspenso.");
            } catch {
                // The next heartbeat can recover from a transient browser storage failure.
            }
        }
        const interval = setInterval(verify, 12_000);
        const unwatch = api.watchAccess(event => {
            if (event.data?.id === current.user.id) verify();
        });
        document.addEventListener("visibilitychange", verify);
        verify();
        return () => {
            clearInterval(interval);
            unwatch();
            document.removeEventListener("visibilitychange", verify);
        };
    }

    function emptyVendors() {
        const box = document.createElement("div");
        box.className = "vazio";
        const ico = document.createElement("span");
        ico.className = "vazio-ico";
        ico.append(window.appShell.icon("i-bike"));
        const title = document.createElement("b");
        title.textContent = "Nenhum vendedor por perto agora";
        const text = document.createElement("p");
        text.textContent = "Assim que alguém começar a rota, aparece aqui e no mapa.";
        box.append(ico, title, text);
        return box;
    }

    function renderVendorList() {
        const list = el("vendorList");
        if (!list) return;
        if (!markersLoaded) { list.replaceChildren(...window.appShell.skeleton("cartao", 3)); return; }
        if (!markers.length) { list.replaceChildren(emptyVendors()); return; }
        list.replaceChildren(...markers.map(marker => {
            const card = document.createElement("button");
            card.type = "button";
            card.className = "cartao";
            const avatar = document.createElement("span");
            avatar.className = "vend-avatar";
            setAvatar(avatar, marker.avatar, "i-bike");
            const text = document.createElement("span");
            text.className = "cartao-tx";
            const name = document.createElement("b");
            name.textContent = marker.name;
            const sub = document.createElement("small");
            sub.className = "ao-vivo-tag";
            sub.textContent = metaText(marker);
            text.append(name, sub);
            card.append(avatar, text, window.appShell.icon("i-seta"));
            card.addEventListener("click", () => openVendorSheet(marker.id));
            return card;
        }));
    }

    let sheetVendorId = null;
    function openVendorSheet(id) {
        const marker = markers.find(item => item.id === id) ?? currentMarker();
        if (!marker || !window.appShell.role || window.appShell.role === "vendor") return;
        sheetVendorId = marker.id;
        el("sheetVendorName").textContent = marker.name;
        el("sheetVendorMeta").textContent = metaText(marker);
        setAvatar(el("sheetVendorAvatar"), marker.avatar, "i-loja");
        el("sheetFollow").lastChild.textContent = followId === marker.id ? "Parar de acompanhar" : "Acompanhar";
        disconnectCatalog?.view?.(marker.id);
        window.appShell.sheet.open("vendor", "Vendedor");
    }

    async function refreshMarkers() {
        const viewer = session;
        const request = ++markersRequest;
        const read = name => rpc(name).catch(() => ({ ok: false }));
        let result;
        if (accountClient && motionAvailable) {
            result = await read("app_get_map_markers_with_motion");
            if (viewer !== session) return;
            if (result.missing) motionAvailable = false;
        }
        if (!result?.ok) result = await read("app_get_map_markers");
        if (viewer !== session || request < markersApplied) return;
        const points = result.ok ? await result.json() : [];
        if (viewer !== session) return;
        const known = new Set(markers.map(marker => marker.id));
        const photos = await Promise.all(points.map(loadAvatar));
        if (viewer !== session || request < markersApplied) return;
        markersApplied = request;
        markers = points.map((point, index) => ({
            id: point.vendor_id, name: point.name, location: [point.latitude, point.longitude],
            symbol: "#i-bike", avatar: photos[index], traveled: point.traveled, moving: point.moving === true,
        }));
        // Mais perto primeiro quando a posição do cliente é conhecida.
        if (clientPosition) markers.sort((a, b) => metersBetween(clientPosition, a.location) - metersBetween(clientPosition, b.location));
        markersLoaded = true;
        if (!markers.some(item => item.id === selectedId)) selectedId = markers[0]?.id ?? null;
        if (followId && !markers.some(item => item.id === followId)) followId = null;
        const first = currentMarker();
        drawBuyer();
        if (!markers.length) vendorAnnounced = false;
        else if (known.size === 0 && !vendorAnnounced) {
            vendorAnnounced = true;
            window.appShell.toast(markers.length > 1 ? markers.length + " vendedores por perto." : first.name + " começou a rota.");
        }
        const followed = markers.find(item => item.id === followId);
        if (followed) mapAdapter.focus(map, followed.location);
        window.appShell.setContext("mapa", markers.length ? markers.length + (markers.length === 1 ? " vendedor por perto" : " vendedores por perto") : "Perto de você");
        el("buyerStatus").dataset.erro = String(!result.ok);
        paintBuyerCard();
        if (!result.ok) {
            const text = "Não foi possível atualizar o mapa. Tentando novamente…";
            el("buyerStatus").textContent = text;
            el("searchingText").textContent = text;
        }
        renderPanel();
        renderVendorList();
    }

    function followVendor(id = currentMarker()?.id) {
        if (!id || !markers.some(item => item.id === id)) return;
        followId = followId === id ? null : id;
        if (followId) { selectedId = id; mapAdapter.focus(map, markers.find(item => item.id === id).location); }
        drawBuyer();
        paintBuyerCard();
        renderPanel();
    }

    // Tela acesa enquanto o vendedor está ao vivo: com a tela apagada o navegador pausa o GPS.
    // O sistema solta o bloqueio quando o app sai da tela; ao voltar, pedimos de novo.
    let telaAcesa = null;
    async function manterTelaAcesa(ligar) {
        if (!ligar) { telaAcesa?.release().catch(() => {}); telaAcesa = null; return; }
        if (telaAcesa || !navigator.wakeLock || document.visibilityState !== "visible") return;
        try {
            const lock = await navigator.wakeLock.request("screen");
            if (!movement || telaAcesa) { await lock.release(); return; }
            telaAcesa = lock;
            lock.addEventListener("release", () => { if (telaAcesa === lock) telaAcesa = null; });
        } catch { /* sem suporte ou bateria fraca: segue sem */ }
    }
    document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "visible" && el("sellerControls").dataset.state === "live") manterTelaAcesa(true);
        if (document.visibilityState === "hidden") resetMapMotion();
    });

    function resetMapMotion() {
        const active = movement;
        if (!active) return;
        active.sample = null;
        active.segment = null;
        active.motionEpoch++;
        publishMapMotion(active, false);
    }

    document.addEventListener("app:sheetopen", ({ detail }) => {
        if (detail.pane === "vendor-pix-receive") resetMapMotion();
    });

    function publishMapMotion(active, moving) {
        if (!motionAvailable || (!moving && !active.lastMotion)) return;
        active.lastMotion = moving;
        const epoch = active.motionEpoch;
        active.motionWrite = (active.motionWrite || Promise.resolve()).then(async () => {
            if (movement !== active || (moving && epoch !== active.motionEpoch) || !motionAvailable) return;
            const reply = await rpc("app_set_map_motion", { p_session_id: active.id, p_moving: moving });
            if (movement === active && reply.missing) motionAvailable = false;
        }).catch(() => {});
    }

    function detectMovement(active, sample) {
        if (shellApi().sheet.current === "vendor-pix-receive" || document.visibilityState !== "visible") return false;
        const previous = active.sample;
        active.sample = sample;
        if (!previous || sample.at - previous.at > 15_000 || sample.at <= previous.at || Math.max(sample.accuracy, previous.accuracy) > 40) {
            active.segment = null;
            return false;
        }
        const distance = metersBetween(previous.position, sample.position);
        const speed = distance / ((sample.at - previous.at) / 1000);
        const threshold = Math.max(4, Math.min(16, Math.max(sample.accuracy, previous.accuracy) * 0.6));
        const segment = sample.position.map((value, index) => value - previous.position[index]);
        const prior = active.segment;
        const confirmed = distance >= threshold && speed >= 0.6 && speed <= 25 && sample.speed !== 0;
        active.segment = confirmed ? segment : null;
        return confirmed && (sample.speed >= 0.6 || Boolean(prior && (prior[0] * segment[0] + prior[1] * segment[1] > 0)));
    }

    function setJourney(state) {
        manterTelaAcesa(state === "live");
        el("sellerControls").dataset.state = state;
        el("sellerRouteHistory").hidden = state !== "off" || (!accountClient && !demoSavedRoute);
        el("journeyTitle").textContent = state === "live" ? "Você está ao vivo"
            : state === "locating" ? "Buscando sua localização…" : "Você está offline";
        window.appShell.setContext("mapa", session?.user.user_metadata.role === "vendor"
            ? (state === "live" ? "Você está ao vivo" : state === "locating" ? "Buscando sua localização…" : "Você está offline") : null);
        clearInterval(journeyTimer);
        el("journeyTime").textContent = "";
        if (state === "live") {
            journeyStart = journeyStart || Date.now();
            const tick = () => {
                const seconds = Math.floor((Date.now() - journeyStart) / 1000);
                const pad = value => String(value).padStart(2, "0");
                el("journeyTime").textContent = pad(Math.floor(seconds / 60)) + ":" + pad(seconds % 60);
            };
            tick();
            journeyTimer = setInterval(tick, 1000);
        } else if (state === "off") journeyStart = 0;
    }

    function setMovementButtons(isRunning) {
        el("startGps").disabled = isRunning;
        el("stopGps").disabled = !isRunning;
        if (!isRunning) setJourney("off");
    }

    async function stopMovement(message = "Compartilhamento desligado.") {
        const previous = movement;
        movement = null;
        clearTimeout(previous?.timer);
        manterTelaAcesa(false);
        el("startGps").disabled = true;
        el("stopGps").disabled = true;
        el("sellerControls").setAttribute("aria-busy", "false");
        el("sellerStatus").textContent = message;
        if (message !== "Compartilhamento desligado.") window.appShell.toast(message, true);
        if (!accountClient && previous && sellerTrail.length) {
            demoSavedRoute = { trail: sellerTrail, ended_at: new Date().toISOString() };
        }
        sellerPosition = undefined;
        drawSeller();
        try {
            const opened = await previous?.opening;
            if (opened?.ok) {
                const ended = await rpc("app_end_map_session", { p_session_id: previous.id });
                if (!ended.ok) throw Error();
                if (sellerTrail.length && !signingOut && message === "Compartilhamento desligado.") {
                    savedRoutePoint = sellerTrail[0];
                    drawSeller();
                    el("sellerStatus").textContent = "Rota salva. Veja o trajeto em Rotas salvas.";
                }
            }
        } catch {
            el("sellerStatus").textContent = "GPS parado neste aparelho. Não foi possível confirmar o encerramento no servidor.";
        } finally {
            setMovementButtons(false);
        }
    }

    function browserFix() {
        return new Promise((resolve, reject) => {
            if (!navigator.geolocation) {
                reject(Error("O navegador não disponibilizou o GPS."));
                return;
            }
            navigator.geolocation.getCurrentPosition(
                ({ coords, timestamp }) => resolve({
                    position: [coords.latitude, coords.longitude], accuracy: coords.accuracy, speed: coords.speed, at: timestamp,
                }),
                error => reject(Error(error.code === 1
                    ? "Localização bloqueada. Permita o acesso nas configurações deste site e toque em Iniciar GPS novamente."
                    : "Localização indisponível. Verifique o GPS e tente novamente.")),
                { enableHighAccuracy: true, timeout: 10_000, maximumAge: 0 }
            );
        });
    }
    const browserPosition = () => browserFix().then(fix => fix.position);

    async function publishPosition(active, initialPosition) {
        if (movement !== active) return;
        try {
            if (document.visibilityState === "visible") {
                const sample = initialPosition ?? await browserFix();
                if (movement !== active) return;
                const { position } = sample;
                const motionEpoch = active.motionEpoch;
                const [latitude, longitude] = position;
                const reply = await rpc("app_publish_map_position", {
                    p_session_id: active.id, p_latitude: latitude, p_longitude: longitude,
                });
                if (movement !== active) return;
                if (!reply.ok) throw Error("O compartilhamento foi encerrado. Inicie uma nova jornada.");
                const traveled = await reply.json();
                if (movement !== active) return;
                if (motionEpoch === active.motionEpoch) publishMapMotion(active, detectMovement(active, sample));
                sellerPosition = position;
                if (accountClient) {
                    const last = sellerTrail.at(-1);
                    if (last?.[0] !== latitude || last?.[1] !== longitude) {
                        sellerTrail.push(position);
                    }
                } else {
                    sellerTrail = traveled;
                }
                drawSeller();
                el("sellerControls").setAttribute("aria-busy", "false");
                if (el("sellerControls").dataset.state !== "live") {
                    setJourney("live");
                    window.appShell.toast("Você está ao vivo para os clientes.");
                }
                el("sellerStatus").textContent = "Os clientes veem sua posição agora.";
            }
            active.timer = setTimeout(() => publishPosition(active), 5_000);
        } catch (error) {
            if (movement === active) await stopMovement(error.message);
        }
    }

    async function startMovement() {
        if (movement || signingOut) return;
        if (window.TCAssinaturaUi?.bloqueado()) { window.TCAssinaturaUi.aviso(); return; }
        savedRoutePoint = undefined;
        sellerTrail = [];
        drawSeller();
        const active = { id: crypto.randomUUID(), motionEpoch: 0 };
        movement = active;
        setMovementButtons(true);
        el("sellerControls").setAttribute("aria-busy", "true");
        setJourney("locating");
        el("sellerStatus").textContent = "Permita o acesso à localização se o navegador pedir.";
        try {
            const position = await browserFix();
            if (movement !== active) return;
            active.opening = rpc("app_begin_map_session", { p_session_id: active.id });
            const result = await active.opening;
            if (movement !== active) return;
            if (!result.ok) throw Error("Não foi possível iniciar o compartilhamento.");
            void publishPosition(active, position);
        } catch (error) {
            if (movement === active) await stopMovement(error.message);
        }
    }

    for (const button of demoProfiles?.querySelectorAll("button[data-profile]") ?? []) {
        if (!demoAccess) break;
        button.addEventListener("click", () => signIn(() => api.signInProfile(button.dataset.profile)));
    }
    // Acesso pausado por falta de pagamento: a rota para e o vendedor some do mapa dos clientes.
    document.addEventListener("tc:assinatura", event => { if (event.detail.bloqueado && movement) stopMovement(); });
    async function openRouteHistory() {
        const viewer = session;
        const shell = window.appShell;
        const list = el("sellerRouteHistoryList");
        const status = el("sellerRouteHistoryStatus");
        list.replaceChildren();
        status.textContent = "Carregando…";
        shell.sheet.open("route-history", "Rotas salvas");
        try {
            const reply = accountClient && await rpc("app_vendor_route_history");
            if (reply && !reply.ok) throw Error();
            const routes = reply ? await reply.json() : [demoSavedRoute].filter(Boolean);
            if (session !== viewer || movement) return;
            status.textContent = routes.length ? "" : "Nenhuma rota salva ainda.";
            for (const route of routes) {
                const button = document.createElement("button");
                button.type = "button";
                button.className = "linha";
                const label = document.createElement("span");
                label.className = "linha-tx";
                label.textContent = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short" })
                    .format(new Date(route.ended_at));
                button.append(label, shell.icon("i-seta"));
                button.addEventListener("click", async () => {
                    button.disabled = true;
                    try {
                        let data = route.trail;
                        if (!data) {
                            const result = await rpc("app_vendor_route_points", { p_session_id: route.session_id });
                            if (!result.ok) throw Error();
                            data = await result.json();
                        }
                        if (session !== viewer || movement) return;
                        if (!data.length) throw Error();
                        shell.sheet.close("route-history");
                        shell.sheet.afterClose(() => {
                            if (session !== viewer || movement) return;
                            sellerTrail = data;
                            savedRoutePoint = data[0];
                            drawSeller();
                            mapAdapter.focus(map, savedRoutePoint);
                            el("sellerStatus").textContent = "Rota salva de " + label.textContent + ".";
                        });
                    } catch {
                        if (session === viewer) status.textContent = "Não foi possível abrir a rota. Tente novamente.";
                    } finally {
                        button.disabled = false;
                    }
                });
                list.append(button);
            }
        } catch {
            if (session === viewer) status.textContent = "Não foi possível carregar as rotas. Tente novamente.";
        }
    }
    el("sellerRouteHistory").addEventListener("click", openRouteHistory);
    el("startGps").addEventListener("click", () => startMovement());
    el("stopGps").addEventListener("click", () => stopMovement());
    el("vendorChoice").addEventListener("click", () => followVendor());
    el("buyerDetails").addEventListener("click", () => openVendorSheet(currentMarker()?.id));
    el("buyerCard").addEventListener("click", event => { if (!event.target.closest("button")) openVendorSheet(currentMarker()?.id); });
    el("callVendor").addEventListener("click", () => messageVendor(currentMarker()?.id));
    // Acompanhar = o mapa passa a seguir esse vendedor ao vivo. Leva para o mapa (de qualquer aba) para o efeito aparecer;
    // tocar de novo no detalhe de quem já está sendo acompanhado para de seguir.
    el("sheetFollow").addEventListener("click", () => {
        const shell = window.appShell;
        const id = sheetVendorId;
        const name = markers.find(item => item.id === id)?.name ?? "o vendedor";
        const stopping = followId === id;
        shell.sheet.close("vendor");
        shell.sheet.afterClose(() => {
            if (stopping) { followVendor(id); shell.toast("Parou de acompanhar " + name + "."); return; }
            if (shell.view !== "mapa") shell.go("mapa");
            if (markers.length > 1) setPanel("min");
            followVendor(id);
            shell.toast("Acompanhando " + name + " ao vivo.");
        });
    });
    el("sheetCall").addEventListener("click", () => {
        const id = sheetVendorId;
        window.appShell.sheet.close("vendor");
        window.appShell.sheet.afterClose(() => messageVendor(id));
    });
    el("mapRecenter").addEventListener("click", async () => {
        const target = sellerPosition ?? clientPosition ?? currentMarker()?.location;
        if (target) { mapAdapter.focus(map, target); return; }
        try { mapAdapter.focus(map, await browserPosition()); }
        catch (error) { window.appShell.toast(error.message, true); }
    });

    // Ao deslizar o carrossel, o vendedor do primeiro cartão fica destacado no mapa.
    (() => {
        const carousel = el("panelCarousel");
        let timer;
        carousel.addEventListener("scroll", () => {
            clearTimeout(timer);
            timer = setTimeout(() => {
                const cards = [...carousel.querySelectorAll("[data-id]")];
                const edge = carousel.getBoundingClientRect().left;
                const first = cards.reduce((best, card) => Math.abs(card.getBoundingClientRect().left - edge) < Math.abs(best.getBoundingClientRect().left - edge) ? card : best, cards[0]);
                if (first && first.dataset.id !== selectedId) select(first.dataset.id, { reveal: false });
            }, 140);
        }, { passive: true });
    })();

    // Painel de vendedores: toque alterna, arrastar para cima/baixo troca a altura (fechado, meio, aberto).
    (() => {
        const panel = el("vendorPanel");
        let startY = null;
        let moved = false;
        const begin = event => { startY = event.clientY; moved = false; event.currentTarget.setPointerCapture?.(event.pointerId); };
        const end = (event, tap) => {
            if (startY === null) return;
            const delta = event.clientY - startY;
            startY = null;
            if (Math.abs(delta) > 24) { moved = true; stepPanel(delta < 0 ? 1 : -1); }
            else if (tap) stepPanel(panelState === "mid" ? 1 : panelState === "max" ? -1 : 1);
        };
        for (const zone of [el("panelHandle"), panel.querySelector(".painel-cabeca b")]) {
            zone.addEventListener("pointerdown", begin);
            zone.addEventListener("pointerup", event => end(event, zone === el("panelHandle")));
            zone.addEventListener("pointercancel", () => { startY = null; });
        }
        el("panelHandle").addEventListener("keydown", event => {
            if (event.key === "ArrowUp") { event.preventDefault(); stepPanel(1); }
            else if (event.key === "ArrowDown") { event.preventDefault(); stepPanel(-1); }
            else if (event.key === "Enter" || event.key === " ") { event.preventDefault(); stepPanel(panelState === "mid" ? 1 : panelState === "max" ? -1 : 1); }
        });
        el("panelToggle").addEventListener("click", () => setPanel(panelState === "max" ? "mid" : "max"));
        el("mapChip").addEventListener("click", () => setPanel(panelState === "max" ? "mid" : "max"));
    })();

    // Editar perfil (vendedor): nome e foto, salvos e mostrados ao cliente, no mapa e na barra do topo.
    (() => {
        const form = el("profileForm");
        let photo;          // undefined = manter; "" = remover; data URL = nova foto
        let currentPhoto = "";
        let saving = false;
        function paintPreview() {
            const url = photo === undefined ? currentPhoto : photo;
            const name = el("profileNameInput").value.trim() || "?";
            const node = el("profilePhotoPreview");
            if (url) {
                const image = document.createElement("img");
                image.alt = "";
                image.src = url;
                node.replaceChildren(image);
            } else {
                const image = document.createElement("img");
                image.alt = "";
                image.src = window.appShell.avatarFallback(name, session?.user.user_metadata.role === "vendor" ? "vendor" : "user");
                node.replaceChildren(image);
            }
            el("profilePhotoRemove").hidden = !url;
        }
        el("profileEditHead")?.addEventListener("click", () => el("profileEdit").click());
        el("profileEdit").addEventListener("click", async () => {
            if (!session) return;
            const saved = await perfil.get(session.user.id);
            photo = undefined;
            currentPhoto = saved.photo;
            el("profileNameInput").value = saved.name || session.user.user_metadata.name || "";
            const seller = session.user.user_metadata.role === "vendor";
            form.querySelector(".campo span").textContent = seller ? "Nome que o cliente vê" : "Seu nome";
            el("profileNameInput").placeholder = seller ? "Ex.: Pães do Bairro" : "Como você quer ser chamado";
            paintPreview();
            window.appShell.sheet.open("perfil-edicao", "Editar perfil");
        });
        el("profileNameInput").addEventListener("input", paintPreview);
        el("profilePhoto").addEventListener("change", async event => {
            const [file] = event.target.files;
            event.target.value = "";
            if (!file) return;
            // Antes de usar, a pessoa enquadra a foto (arrastar e zoom). Cancelar mantém a foto de antes.
            try {
                const ajustada = await window.TCRecorte.abrir(file, { forma: "redonda", lado: 256, tipo: perfil.fotoTipo || "image/webp" });
                if (ajustada) { photo = ajustada; paintPreview(); }
            } catch (error) { window.appShell.toast(error.message, true); }
        });
        el("profilePhotoRemove").addEventListener("click", () => { photo = ""; paintPreview(); });
        el("profileCancel").addEventListener("click", () => window.appShell.sheet.close("perfil-edicao"));
        form.addEventListener("submit", async event => {
            event.preventDefault();
            if (saving || !session) return;
            saving = true;
            el("profileSave").disabled = true;
            try {
                await perfil.save(session.user.id, {
                    name: el("profileNameInput").value,
                    photo: photo === undefined ? currentPhoto : photo,
                });
                window.appShell.sheet.close("perfil-edicao");
                await applyIdentity();
                window.appShell.toast("Perfil atualizado");
            } catch (error) {
                window.appShell.toast(error.message, true);
            } finally {
                saving = false;
                el("profileSave").disabled = false;
            }
        });
    })();
    // Sem sessão: mostra a tela de entrada do app (e, se ainda couber, o aviso de instalar o app por cima).
    function goToLogin() {
        window.TCInstallHint?.hold();
        revealLogin();
    }

    async function signOut(message = "") {
        if (!session || signingOut) return;
        signingOut = true;
        const leavePresence = disconnectPresence?.();
        disconnectPresence = undefined;
        clearInterval(mapTimer);
        const endingMovement = movement ? stopMovement() : null;
        disconnectChat?.();
        disconnectChat = undefined;
        chat = undefined;
        stopLocation?.();
        stopLocation = undefined;
        stopAvisos?.();
        stopAvisos = undefined;
        stopAssinatura?.();
        stopAssinatura = undefined;
        stopVendorPix?.();
        stopPush?.();
        stopPush = undefined;
        stopVendorPix = undefined;
        stopCredentials?.();
        stopCredentials = undefined;
        unwatchPerfil?.();
        unwatchPerfil = undefined;
        disconnectCatalog?.();
        disconnectCatalog = undefined;
        disconnectAdmin?.();
        disconnectAdmin = undefined;
        stopAjuda?.();
        stopAjuda = undefined;
        try {
            await endingMovement;
            await leavePresence;
            if (accountClient) {
                const { error } = await accountClient.auth.signOut({ scope: "local" });
                if (error) message ||= "Não foi possível encerrar o login da sua conta.";
                accountClient = undefined;
            }
            if (!backend) await api.signOut(session.access_token);
        } catch {
            message ||= "Você saiu do painel. Não foi possível confirmar o encerramento.";
        }
        api.clearProfile();
        backend?.dispose();
        backend = undefined;
        perfil = window.tachegandoPerfil;
        session = undefined;
        signingOut = false;
        followId = null;
        selectedId = null;
        panelCount = 0;
        panelSignature = "";
        clientPosition = undefined;
        nearbyObserved = false;
        nearbyRetryAt = 0;
        sellerTrail = [];
        savedRoutePoint = undefined;
        demoSavedRoute = undefined;
        clientPins = [];
        markers = [];
        markersLoaded = false;
        avatars.clear();
        vendorAnnounced = false;
        setJourney("off");
        mapAdapter.release(map);
        window.appShell.unmount();
        el("dashboard").hidden = true;
        el("login").hidden = false;
        el("loginError").textContent = message;
        el("loginError").hidden = !message;
        el("sellerStatus").textContent = "Compartilhamento desligado.";
        el("buyerStatus").textContent = "Aguardando um vendedor compartilhar a localização.";
        el("vendorChoice").hidden = true;
        el("buyerDetails").hidden = true;
        el("vendorPanel").hidden = true;
        el("mapChip").hidden = true;
        el("mapRadar").hidden = true;
        el("buyerVendorName").textContent = "Procurando vendedores";
        window.appShell.setContext("mapa", null);
        window.TCEntrar?.reiniciar();
        if (!message) window.TCInstallHint?.hold();
    }
    el("signOut").addEventListener("click", async () => {
        const ok = await window.appShell.confirm({ title: "Sair da conta?", text: "Se você estiver compartilhando a rota, ela será encerrada.", ok: "Sair" });
        if (ok) signOut();
    });

    // Para onde vai uma conta que acabou de entrar: abas, cadastro (escolha do perfil e etapas) ou status da Rede de Apoio.
    function destinoDaConta(account) {
        if (account.role === "admin") return null;
        if (account.role === "vendor_incomplete") return { tipo: "cadastro", kind: "vendor" };
        if (account.onboarding === "pending") return { tipo: "cadastro", kind: null };
        if (account.role === "consumer" && !String(account.name ?? "").trim()) return { tipo: "cadastro", kind: "consumer" };
        if (account.role === "support_pending" || account.role === "support_rejected") return { tipo: "apoio" };
        return null;
    }

    function mostrarCadastro(client, account, user, destino) {
        el("login").hidden = true;
        const recomecar = () => signIn(restoreAccountOrDemo);
        if (destino.tipo === "apoio") window.TCApoio.abrirStatus({ client, user, account, recarregar: recomecar });
        else window.TCOnboarding.abrir({ client, user, account, kind: destino.kind, concluir: recomecar });
        endBoot();
    }

    async function restoreAccountOrDemo() {
        const config = window.TCRealConfig;
        const client = window.TCEntrar?.client();
        if (!config?.enabled || !client) {
            if (demoAccess) return api.restoreSession();
            throw new Error("Não foi possível carregar o login. Recarregue a página e tente novamente.");
        }

        // Voltando de um link do e-mail (confirmação) ou do Google: guarda a sessão antes de ler o perfil.
        const aviso = await window.TCEntrar.consumirLink();
        if (aviso) window.TCEntrar.aviso(aviso);
        const { data: stored, error: sessionError } = await client.auth.getSession();
        if (sessionError) throw new Error("Não foi possível recuperar sua sessão. Entre novamente.");
        if (!stored?.session) {
            if (demoAccess) return api.restoreSession();
            goToLogin();
            return null;
        }

        const { data: identity, error: identityError } = await client.auth.getUser();
        if (identityError || !identity?.user?.email_confirmed_at) {
            throw new Error("Não foi possível validar sua conta. Entre novamente.");
        }
        const { data: account, error: profileError } = await client.rpc("tc_web_pilot", { p_action: "profile", p_data: {} });
        if (profileError?.code === "42501" && /suspenso|encerrada/i.test(profileError.message)) {
            await client.auth.signOut({ scope: "local" });
            throw new Error(profileError.message);
        }
        if (profileError || account?.user_id !== identity.user.id) {
            throw new Error("Não foi possível validar seu perfil. Revise seu cadastro para continuar.");
        }
        const destino = destinoDaConta(account);
        if (destino) {
            mostrarCadastro(client, account, identity.user, destino);
            return { pendente: true };
        }
        if (!["vendor", "consumer", "admin", "support"].includes(account.role)) {
            throw new Error("Não foi possível validar seu perfil. Revise seu cadastro para continuar.");
        }

        accountClient = client;
        perfilBackend(client, { ...account, user_id: identity.user.id });
        const name = backend.me.name;
        return {
            ok: true,
            json: async () => ({
                access_token: "conta-real",
                user: { id: identity.user.id, email: identity.user.email, user_metadata: { role: account.role, name } },
            }),
        };
    }

    // Liga as telas ao banco real (conversas, perfil, produtos, avisos, presença).
    function perfilBackend(client, account) {
        backend = window.TCRealBackend.create(client, account, { onFatal: message => signOut(message) });
        perfil = backend.perfil;
    }

    // Entrou pela tela de entrada (e-mail e senha, ou Google): lê o perfil e segue.
    document.addEventListener("tc:sessao", () => signIn(restoreAccountOrDemo));

    // Só no /homologacao: "Conta nova" passa pelo cadastro inteiro, com dados de exemplo (nada vai para o banco).
    const AREAS_TESTE = [["contabilidade", "Contabilidade"], ["advocacia", "Advocacia"], ["marketing", "Marketing"], ["seguros", "Seguros"], ["planos-de-saude", "Planos de saúde"], ["oficina-mecanica", "Oficina mecânica"]]
        .map(([slug, label]) => ({ slug, label }));
    // Dados de exemplo por perfil: entra no cadastro já preenchido, só para passar pelo processo inteiro.
    const PREENCHIDO = {
        consumer: { nome: "Cliente de Teste" },
        vendor: { nome: "Zé da Padaria", tipoPessoa: "pf", documento: "52998224725", negocio: "Pão do Zé", categoria: "Pães", telefone: "(11) 91234-5678", produtos: ["Pão francês", "Pão de queijo", "Bolo de fubá"] },
        support: {
            nome: "Ana Lima", cpfResponsavel: "529.982.247-25", empresa: "Contábil Exemplo", cnpj: "11.222.333/0001-81", whatsapp: "(11) 99999-0000", site: "contabilexemplo.com.br",
            areas: ["contabilidade"], cep: "01310-100", rua: "Avenida Paulista", numero: "1000", bairro: "Bela Vista", cidade: "São Paulo", uf: "SP",
            endereco: "Avenida Paulista, 1000 - Bela Vista", lat: -23.5614, lng: -46.6559, pinOk: true, alcance: "brasil",
        },
    };
    function cadastroTeste(preenchido, kind) {
        el("login").hidden = true;
        const quem = (preenchido ? "teste-preenchido-" : "teste-conta-nova-") + (kind ?? "novo");
        window.TCOnboarding.abrir({
            user: { id: quem, email: "novo@tachegando.test", user_metadata: {} },
            account: {},
            kind,
            preencher: preenchido ? PREENCHIDO : undefined,
            cnpjLivre: true, // só no teste: qualquer CNPJ com 14 números passa
            tourId: tipo => "demo:" + tipo,
            areas: async () => AREAS_TESTE,
            salvar: async () => null,
            concluir: tipo => {
                if (tipo === "support") window.TCApoio?.abrirStatus({ demo: true, recarregar: () => { el("apoioStatus").hidden = true; signIn(() => api.signInProfile("support")); } });
                else signIn(() => api.signInProfile(tipo));
            },
        });
    }
    el("demoCadastro")?.addEventListener("click", () => cadastroTeste(true, null));
    if (el("demoOnboarding")) el("demoOnboarding").hidden = !demoAccess;

    signIn(restoreAccountOrDemo);
})();
