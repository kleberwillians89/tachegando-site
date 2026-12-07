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
            id: "customer-location", name: "Cliente de Teste", location: customerPin, symbol: "📍",
        }] : [];
        draw(sellerPosition, pins, sellerTrail);
    }

    function showDashboard() {
        const details = session.user.user_metadata;
        const isVendor = details.role === "vendor";
        const isAdmin = details.role === "admin";
        el("login").hidden = true;
        el("dashboard").hidden = false;
        el("dashboardTitle").textContent = isAdmin ? "Painel do Super Admin" : isVendor ? "Painel do vendedor" : "Mapa do cliente";
        el("dashboardPerson").textContent = details.name;
        el("mapArea").hidden = isAdmin;
        el("chatToggle").hidden = isAdmin;
        el("mapNav").hidden = isAdmin;
        el("adminNav").hidden = !isAdmin;
        disconnectPresence = watchPresence(session);
        if (isAdmin) {
            disconnectAdmin = window.tachegandoAdminUi.connect(session);
            return;
        }
        el("sellerControls").hidden = !isVendor;
        el("simulate").hidden = Boolean(accountClient);
        el("buyerControls").hidden = isVendor;
        disconnectCatalog = window.tachegandoCatalogUi.connect(session);
        mapAdapter.mount(map, () => {}, () => followVendor());
        draw(undefined);
        disconnectChat = window.tachegandoChat.connect(details.role, browserPosition, position => {
            customerPin = position;
            drawSeller();
        }, position => {
            mapAdapter.focus(map, position);
            map.scrollIntoView({ block: "nearest" });
        });
        if (!isVendor) {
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

    async function refreshMarkers() {
        const viewer = session;
        const result = await rpc("app_get_map_markers").catch(() => ({ ok: false }));
        if (viewer !== session) return;
        const points = result.ok ? await result.json() : [];
        if (viewer !== session) return;
        markers = points.map(point => ({
            id: point.vendor_id, name: point.name, location: [point.latitude, point.longitude],
            symbol: "🚲",
        }));
        draw(undefined, markers, points[0]?.traveled);
        el("vendorChoice").hidden = markers.length === 0;
        if (markers.length === 0) following = false;
        el("buyerStatus").textContent = !result.ok
            ? "Não foi possível atualizar o mapa. Tentando novamente…"
            : markers.length
            ? (following ? `Acompanhando ${markers[0].name}.` : `${markers[0].name} está compartilhando a localização.`)
            : "Aguardando um vendedor compartilhar a localização.";
    }

    function followVendor() {
        if (markers.length === 0) return;
        following = true;
        mapAdapter.focus(map, markers[0].location);
        el("buyerStatus").textContent = `Acompanhando ${markers[0].name}.`;
    }

    function setMovementButtons(isRunning) {
        el("startGps").disabled = isRunning;
        el("simulate").disabled = isRunning;
        el("stopGps").disabled = !isRunning;
    }

    async function stopMovement(message = "Compartilhamento desligado.") {
        const previous = movement;
        movement = null;
        clearTimeout(previous?.timer);
        el("startGps").disabled = true;
        el("stopGps").disabled = true;
        el("sellerControls").setAttribute("aria-busy", "false");
        el("sellerStatus").textContent = message;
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
                el("sellerStatus").textContent = active.simulated
                    ? "Percurso simulado. Posição visível no mapa do cliente."
                    : "Rota ativa. Posição visível no mapa do cliente.";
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
        el("sellerStatus").textContent = "Aguardando localização…";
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
        mapAdapter.release(map);
        el("dashboard").hidden = true;
        el("produtos").hidden = true;
        el("productsNav").hidden = true;
        el("productsShortcut").hidden = true;
        el("login").hidden = false;
        el("loginError").textContent = message;
        el("loginError").hidden = !message;
        el("sellerStatus").textContent = "Compartilhamento desligado.";
        el("buyerStatus").textContent = "Aguardando um vendedor compartilhar a localização.";
        el("vendorChoice").hidden = true;
        if (!demoAccess && !message) goToLogin();
    }
    el("signOut").addEventListener("click", () => signOut());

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
