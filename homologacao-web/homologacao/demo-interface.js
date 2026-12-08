(() => {
    const api = window.tachegandoTestApi;
    const mapAdapter = window.tachegandoMap;
    const el = id => document.getElementById(id);
    const map = el("map");
    const demoAccess = document.body.dataset.demoAccess === "enabled";
    const demoProfiles = el("demoProfiles");
    if (demoProfiles) demoProfiles.hidden = !demoAccess;
    const trail = [
        [-23.5504, -46.6331], [-23.5502, -46.6327], [-23.5499, -46.6322],
        [-23.5496, -46.6318], [-23.5492, -46.6315], [-23.5489, -46.6312],
    ];
    let session;
    let movement;
    let mapTimer;
    let following = false;
    let markers = [];
    let markersLoaded = false;
    let disconnectChat;
    let customerPin;
    let sellerPosition;
    let sellerTrail = [];
    let disconnectCatalog;
    let disconnectAdmin;
    let disconnectPresence;
    let signingIn = false;
    let signingOut = false;
    let accountClient;
    let vendorAnnounced = false;
    let journeyTimer;
    let journeyStart = 0;

    // Foto do vendedor: o RPC pode devolver URL, data URL, base64 puro ou um objeto com esses campos.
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
        return { ok: !error, json: async () => data };
    }

    function drawSeller() {
        const pins = customerPin ? [{
            id: "customer-location", name: "Cliente de Teste", location: customerPin, symbol: "#i-usuario",
        }] : [];
        draw(sellerPosition, pins, sellerTrail);
    }

    function showDashboard() {
        const shell = window.appShell;
        const details = session.user.user_metadata;
        const isVendor = details.role === "vendor";
        const isAdmin = details.role === "admin";
        el("login").hidden = true;
        el("dashboard").hidden = false;
        shell.mount(details.role, { name: details.name, email: session.user.email, demo: !accountClient });
        disconnectPresence = watchPresence(session);
        if (isAdmin) {
            disconnectAdmin = window.tachegandoAdminUi.connect(session);
            return;
        }
        el("sellerControls").hidden = !isVendor;
        el("simulate").hidden = Boolean(accountClient);
        el("buyerControls").hidden = isVendor;
        setJourney("off");
        disconnectCatalog = window.tachegandoCatalogUi.connect(session);
        mapAdapter.mount(map, () => {}, id => { openVendorSheet(id); });
        draw(undefined);
        disconnectChat = window.tachegandoChat.connect(details.role, browserPosition, position => {
            customerPin = position;
            drawSeller();
        }, position => {
            mapAdapter.focus(map, position);
        });
        if (!isVendor) {
            renderVendorList();
            refreshMarkers();
            mapTimer = setInterval(refreshMarkers, 2_000);
        }
    }

    async function signIn(request) {
        if (signingIn || session) return;
        signingIn = true;
        const error = el("loginError");
        error.hidden = true;
        try {
            const result = await request();
            if (!result) return;
            if (!result.ok) {
                api.clearProfile();
                const detail = await result.json();
                throw Error(detail.message || "Confira os dados de homologação.");
            }
            session = await result.json();
            api.rememberSession(session.access_token);
            showDashboard();
        } catch (reason) {
            error.textContent = reason.message || "Não foi possível entrar na homologação.";
            error.hidden = false;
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
            sub.textContent = "Ao vivo agora";
            text.append(name, sub);
            card.append(avatar, text, window.appShell.icon("i-seta"));
            card.addEventListener("click", () => openVendorSheet(marker.id));
            return card;
        }));
    }

    function openVendorSheet(id) {
        const marker = markers.find(item => item.id === id) ?? markers[0];
        if (!marker || !window.appShell.role || window.appShell.role === "vendor") return;
        el("sheetVendorName").textContent = marker.name;
        el("sheetVendorMeta").textContent = "Ao vivo agora";
        setAvatar(el("sheetVendorAvatar"), marker.avatar, "i-loja");
        window.appShell.sheet.open("vendor", "Vendedor");
    }

    async function refreshMarkers() {
        const viewer = session;
        const result = await rpc("app_get_map_markers").catch(() => ({ ok: false }));
        if (viewer !== session) return;
        const points = result.ok ? await result.json() : [];
        if (viewer !== session) return;
        const known = new Set(markers.map(marker => marker.id));
        const photos = await Promise.all(points.map(loadAvatar));
        if (viewer !== session) return;
        markers = points.map((point, index) => ({
            id: point.vendor_id, name: point.name, location: [point.latitude, point.longitude],
            symbol: "#i-bike", avatar: photos[index],
        }));
        markersLoaded = true;
        draw(undefined, markers, points[0]?.traveled);
        const first = markers[0];
        el("vendorChoice").hidden = markers.length === 0;
        el("buyerDetails").hidden = markers.length === 0;
        el("buyerVendorName").textContent = first ? first.name : "Procurando vendedores";
        setAvatar(el("buyerAvatar"), first?.avatar, "i-bike");
        el("vendorChoice").lastChild.textContent = following ? "Acompanhando" : "Acompanhar";
        if (markers.length === 0) following = false;
        if (first && !known.has(first.id) && known.size === 0 && !vendorAnnounced) {
            vendorAnnounced = true;
            window.appShell.toast(first.name + " começou a rota.");
        }
        if (markers.length === 0) vendorAnnounced = false;
        if (following && first) mapAdapter.focus(map, first.location);
        el("buyerStatus").textContent = !result.ok
            ? "Não foi possível atualizar o mapa. Tentando novamente…"
            : first
            ? (following ? "Acompanhando ao vivo." : "Compartilhando a localização ao vivo.")
            : "Aguardando um vendedor compartilhar a localização.";
        renderVendorList();
    }

    function followVendor() {
        if (markers.length === 0) return;
        following = !following;
        if (following) mapAdapter.focus(map, markers[0].location);
        el("vendorChoice").lastChild.textContent = following ? "Acompanhando" : "Acompanhar";
        el("buyerStatus").textContent = following ? "Acompanhando ao vivo." : "Compartilhando a localização ao vivo.";
    }

    function setJourney(state) {
        el("sellerControls").dataset.state = state;
        el("journeyTitle").textContent = state === "live" ? "Você está ao vivo"
            : state === "locating" ? "Buscando sua localização…" : "Você está offline";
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
        el("simulate").disabled = isRunning;
        el("stopGps").disabled = !isRunning;
        if (!isRunning) setJourney("off");
    }

    async function stopMovement(message = "Compartilhamento desligado.") {
        const previous = movement;
        movement = null;
        clearTimeout(previous?.timer);
        el("startGps").disabled = true;
        el("stopGps").disabled = true;
        el("sellerControls").setAttribute("aria-busy", "false");
        el("sellerStatus").textContent = message;
        if (message !== "Compartilhamento desligado.") window.appShell.toast(message, true);
        sellerPosition = undefined;
        sellerTrail = [];
        drawSeller();
        try {
            const opened = await previous?.opening;
            if (opened?.ok) {
                const ended = await rpc("app_end_map_session", { p_session_id: previous.id });
                if (!ended.ok) throw Error();
            }
        } catch {
            el("sellerStatus").textContent = "GPS parado neste aparelho. Não foi possível confirmar o encerramento no servidor.";
        } finally {
            setMovementButtons(false);
        }
    }

    function browserPosition() {
        return new Promise((resolve, reject) => {
            if (!navigator.geolocation) {
                reject(Error("O navegador não disponibilizou o GPS."));
                return;
            }
            navigator.geolocation.getCurrentPosition(
                ({ coords }) => resolve([coords.latitude, coords.longitude]),
                error => reject(Error(error.code === 1
                    ? "Localização bloqueada. Permita o acesso nas configurações deste site e toque em Iniciar GPS novamente."
                    : "Localização indisponível. Verifique o GPS e tente novamente.")),
                { enableHighAccuracy: true, timeout: 10_000, maximumAge: 0 }
            );
        });
    }

    async function publishPosition(active, initialPosition) {
        if (movement !== active) return;
        try {
            if (active.simulated || document.visibilityState === "visible") {
                const position = active.simulated
                    ? trail[Math.min(active.point++, trail.length - 1)]
                    : initialPosition ?? await browserPosition();
                if (movement !== active) return;
                const [latitude, longitude] = position;
                const reply = await rpc("app_publish_map_position", {
                    p_session_id: active.id, p_latitude: latitude, p_longitude: longitude,
                });
                if (movement !== active) return;
                if (!reply.ok) throw Error("O compartilhamento foi encerrado. Inicie uma nova jornada.");
                const traveled = await reply.json();
                if (movement !== active) return;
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
                el("sellerStatus").textContent = active.simulated
                    ? "Percurso simulado. Os clientes veem sua posição."
                    : "Os clientes veem sua posição agora.";
            }
            active.timer = setTimeout(() => publishPosition(active), active.simulated ? 2_500 : 5_000);
        } catch (error) {
            if (movement === active) await stopMovement(error.message);
        }
    }

    async function startMovement(simulated) {
        if (movement || signingOut || (simulated && accountClient)) return;
        const active = { id: crypto.randomUUID(), simulated, point: 0 };
        movement = active;
        setMovementButtons(true);
        el("sellerControls").setAttribute("aria-busy", "true");
        setJourney("locating");
        el("sellerStatus").textContent = "Permita o acesso à localização se o navegador pedir.";
        try {
            const position = simulated ? undefined : await browserPosition();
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
    el("startGps").addEventListener("click", () => startMovement(false));
    el("simulate").addEventListener("click", () => startMovement(true));
    el("stopGps").addEventListener("click", () => stopMovement());
    el("vendorChoice").addEventListener("click", followVendor);
    el("buyerDetails").addEventListener("click", () => openVendorSheet());
    el("buyerCard").addEventListener("click", event => { if (!event.target.closest("button")) openVendorSheet(); });
    el("sheetFollow").addEventListener("click", () => { window.appShell.sheet.close("vendor"); if (!following) followVendor(); });
    el("sheetCall").addEventListener("click", () => { window.appShell.sheet.close("vendor"); window.appShell.sheet.afterClose(() => el("callVendor").click()); });
    el("mapRecenter").addEventListener("click", async () => {
        const target = sellerPosition ?? markers[0]?.location;
        if (target) { mapAdapter.focus(map, target); return; }
        try { mapAdapter.focus(map, await browserPosition()); }
        catch (error) { window.appShell.toast(error.message, true); }
    });
    // Sem sessão o /homologacao vai para o login do site, exceto quando o aviso de instalação
    // (instalar-app.js) ainda vai aparecer: aí mostramos a tela de entrada com o aviso por cima.
    function goToLogin() {
        if (window.TCInstallHint?.hold()) return;
        location.replace("/cadastro?modo=entrar");
    }

    async function signOut(message = "") {
        if (!session || signingOut) return;
        signingOut = true;
        disconnectPresence?.();
        disconnectPresence = undefined;
        clearInterval(mapTimer);
        const endingMovement = movement ? stopMovement() : null;
        disconnectChat?.();
        disconnectChat = undefined;
        disconnectCatalog?.();
        disconnectCatalog = undefined;
        disconnectAdmin?.();
        disconnectAdmin = undefined;
        try {
            await endingMovement;
            if (accountClient) {
                const { error } = await accountClient.auth.signOut({ scope: "local" });
                if (error) message ||= "Não foi possível encerrar o login da sua conta.";
                accountClient = undefined;
            }
            await api.signOut(session.access_token);
        } catch {
            message ||= "Você saiu do painel. Não foi possível confirmar o encerramento.";
        }
        api.clearProfile();
        session = undefined;
        signingOut = false;
        following = false;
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
        el("buyerVendorName").textContent = "Procurando vendedores";
        if (!demoAccess && !message) goToLogin();
    }
    el("signOut").addEventListener("click", async () => {
        const ok = await window.appShell.confirm({ title: "Sair da conta?", text: "Se você estiver compartilhando a rota, ela será encerrada.", ok: "Sair" });
        if (ok) signOut();
    });

    async function restoreAccountOrDemo() {
        const config = window.TCRealConfig;
        if (!config?.enabled || !window.supabase?.createClient) {
            if (demoAccess) return api.restoreSession();
            throw new Error("Não foi possível carregar o login. Recarregue a página e tente novamente.");
        }

        const client = window.supabase.createClient(config.supabaseUrl, config.publishableKey, {
            auth: { autoRefreshToken: true, persistSession: true, detectSessionInUrl: false },
        });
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
        const { data: profile, error: profileError } = await client.rpc("get_my_account_profile");
        if (profileError || profile?.user_id !== identity.user.id ||
            !["vendor", "consumer"].includes(profile.role)) {
            throw new Error("Não foi possível validar seu perfil. Revise seu cadastro para continuar.");
        }

        const result = await api.signInProfile(profile.role);
        if (result?.ok) accountClient = client;
        return result;
    }

    signIn(restoreAccountOrDemo);
})();
