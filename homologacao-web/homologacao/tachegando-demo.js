(() => {
    const supabaseDomain = "tachegando-demo.invalid";
    const vendorId = "92bb4346-ecc6-49e6-af6d-a19521a6f39b";
    const accounts = [
        { email: "vendedor@tachegando.test", role: "vendor",
          id: vendorId, name: "Pães do Bairro" },
        { email: "cliente@tachegando.test", role: "consumer",
          id: "79b0c0a7-465a-4450-8048-8b818c9ef1ad", name: "Cliente de Teste" },
        { email: "superadmin@tachegando.test", role: "admin",
          id: "demo-super-admin", name: "Super Admin" },
    ];
    const products = [
        { id: "a24c805b-7a02-488e-9e91-47dea9e1a228", name: "Pão francês", photos: [], revision: 1 },
        { id: "33f21ad6-a609-42bf-a69d-22d09ee5fb94", name: "Pão de queijo", photos: [], revision: 1 },
    ];
    const seller = {
        id: vendorId, name: "Pães do Bairro", description: "Vendedor de homologação",
        category: "Padaria", distance: "", rating: "0,0", review_count: 0, products,
    };

    const access = window.tachegandoDemoAccess;
    const catalog = window.tachegandoDemoCatalog;
    const profileKey = "tachegando-homologacao:perfil";
    const sessionKey = "tachegando-homologacao:sessao";
    const channel = new BroadcastChannel("tachegando-homologacao-v1");
    const accessEvents = new BroadcastChannel("tachegando-homologacao-acesso");
    let active = null;
    let ownedSessionId = null;

    const json = (body, status = 200) => Response.json(body, { status });
    const noContent = () => new Response(null, { status: 204 });
    const deny = (message = "Acesso restrito à conta de teste.", status = 403) =>
        json({ message, msg: message, code: status === 400 ? "invalid_credentials" : "42501" }, status);

    function publicUser(account) {
        return {
            id: account.id,
            aud: "authenticated",
            role: "authenticated",
            email: account.email,
            email_confirmed_at: "2026-11-24T00:00:00Z",
            app_metadata: { provider: "email", providers: ["email"] },
            user_metadata: { role: account.role, name: account.name, business_name: account.name },
        };
    }

    function encodeClaim(value) {
        return btoa(JSON.stringify(value)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
    }

    function sessionResponse(account, token) {
        return json({
            access_token: token, token_type: "bearer", expires_in: 3600,
            user: publicUser(account),
        });
    }

    async function login(account) {
        const claims = {
            sub: account.id, role: "authenticated", aud: "authenticated",
            exp: Math.floor(Date.now() / 1000) + 3600, demo_session: crypto.randomUUID(),
        };
        const token = encodeClaim({ alg: "HS256", typ: "JWT" }) + "." + encodeClaim(claims) + ".demo";
        if (!await access.signIn(account, token)) {
            return deny("Acesso suspenso. Entre em contato com a administração.");
        }
        return sessionResponse(account, token);
    }

    async function activeAccount(token) {
        const id = await access.accountId(token);
        return accounts.find(account => account.id === id);
    }

    function defaults(ownerId) {
        return ownerId === vendorId ? structuredClone(products) : [];
    }

    function recentSession() {
        return active && Date.now() - (active.seenAt ?? active.startedAt) < 60_000 ? active : null;
    }

    channel.onmessage = ({ data }) => {
        if (data.kind === "sync" && active?.id === ownedSessionId && recentSession()) {
            channel.postMessage({ kind: "position", session: active });
        } else if (data.kind === "end" && active?.id === data.id) {
            active = null;
        } else if (data.kind === "position" && data.session.startedAt >= (active?.startedAt ?? 0)) {
            const newer = data.session.startedAt > (active?.startedAt ?? 0);
            if (newer || (data.session.seenAt ?? 0) >= (active?.seenAt ?? 0)) active = data.session;
        }
    };
    channel.postMessage({ kind: "sync" });

    function sharePosition() {
        channel.postMessage({ kind: "position", session: active });
    }

    function endPosition(id) {
        if (id && active?.id === id) {
            active = null;
            channel.postMessage({ kind: "end", id });
        }
        if (id === ownedSessionId) ownedSessionId = null;
    }

    addEventListener("pagehide", () => endPosition(ownedSessionId));

    function mapRpc(name, body, account) {
        if (name === "app_get_map_markers") {
            const current = recentSession();
            const matches = !body.p_vendor_id || body.p_vendor_id === vendorId;
            if (!current || current.seenAt == null) channel.postMessage({ kind: "sync" });
            if (!matches || current?.seenAt == null) return json([]);
            return json([{
                vendor_id: vendorId, name: seller.name, latitude: current.latitude, longitude: current.longitude,
                transport: "bicycle", has_photo: true, avatar_revision: 1,
                traveled: current.traveled,
            }]);
        }

        if (account.role !== "vendor") return deny();
        const id = body.p_session_id;
        if (!id || typeof id !== "string") return deny("Sessão inválida.", 400);
        if (name === "app_begin_map_session") {
            ownedSessionId = id;
            active = { id, startedAt: Date.now(), traveled: [] };
            sharePosition();
        } else if (name === "app_publish_map_position") {
            if (active?.id !== id || ownedSessionId !== id) return deny("Sessão encerrada.");
            const { p_latitude: latitude, p_longitude: longitude } = body;
            if (!Number.isFinite(latitude) || !Number.isFinite(longitude) ||
                Math.abs(latitude) > 90 || Math.abs(longitude) > 180) {
                return deny("Posição inválida.", 400);
            }
            const traveled = latitude === active.latitude && longitude === active.longitude
                ? active.traveled
                : [...active.traveled, [latitude, longitude]];
            active = { ...active, latitude, longitude, traveled, seenAt: Date.now() };
            sharePosition();
            return json(traveled);
        } else if (name === "app_end_map_session") {
            if (ownedSessionId === id) endPosition(id);
        } else {
            return deny("Operação indisponível na homologação.", 404);
        }
        return noContent();
    }

    const originalFetch = fetch.bind(window);
    window.fetch = async (input, options) => {
        const url = new URL(input instanceof Request ? input.url : input, location.href);
        if (url.hostname !== supabaseDomain) return originalFetch(input, options);
        const request = new Request(input, options);
        const token = request.headers.get("Authorization")?.replace(/^Bearer\s+/i, "");
        const path = url.pathname.replace(/\/$/, "");
        const readBody = () => request.json().catch(() => ({}));

        if (path === "/auth/v1/logout") {
            if (ownedSessionId) endPosition(ownedSessionId);
            if (token) await access.signOut(token);
            return noContent();
        }
        const account = await activeAccount(token);
        if (!account) return deny();
        if (path === "/auth/v1/user" && request.method === "GET") return json(publicUser(account));
        if (path === "/rest/v1/vendors" && request.method === "GET") {
            const matches = ["id", "user_id", "category"].every(field => {
                const actual = field === "category" ? seller.category : vendorId;
                return !url.searchParams.has(field) || url.searchParams.get(field) === "eq." + actual;
            });
            return json(matches ? [{ ...seller, is_online: !!recentSession()?.seenAt }] : []);
        }
        if (path.startsWith("/rest/v1/rpc/")) {
            const name = path.split("/").at(-1);
            switch (name) {
                case "app_begin_map_session":
                case "app_publish_map_position":
                case "app_end_map_session":
                case "app_get_map_markers":
                    return mapRpc(name, await readBody(), account);
                case "app_get_catalog":
                    return json((await catalog.list(vendorId, defaults(vendorId))).map(product => ({
                        id: product.id, name: product.name, has_photo: product.photos.length > 0,
                    })));
                case "app_get_vendor_profile":
                    return account.role === "vendor" ? json({ transport: "bicycle" }) : deny();
                case "app_get_map_avatar": {
                    // Foto de demonstração: iniciais do vendedor sobre o tomate da marca.
                    const initials = seller.name.split(/\s+/).filter(word => word && !/^d[aeo]s?$/i.test(word)).slice(0, 2).map(part => part[0].toUpperCase()).join("");
                    const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128"><rect width="128" height="128" fill="#BB4938"/>' +
                        '<circle cx="104" cy="22" r="40" fill="#F0B34F" opacity=".85"/>' +
                        '<text x="64" y="80" font-family="Baloo 2, Nunito Sans, sans-serif" font-size="52" font-weight="800" text-anchor="middle" fill="#FFF7EF">' + initials + '</text></svg>';
                    return json("data:image/svg+xml;utf8," + encodeURIComponent(svg));
                }
                case "app_get_product_photo":
                    return json(null);
            }
        }
        return deny("Operação indisponível na homologação.", 404);
    };

    const testOrigin = "https://" + supabaseDomain;
    function call(path, options) {
        return window.fetch(testOrigin + path, options);
    }
    window.tachegandoTestApi = {
        rememberSession(token) {
            sessionStorage.setItem(sessionKey, token);
            sessionStorage.removeItem(profileKey);
        },
        async restoreSession() {
            const token = sessionStorage.getItem(sessionKey);
            if (token) {
                const account = await activeAccount(token);
                return account ? sessionResponse(account, token) : deny("Sessão encerrada ou acesso suspenso.");
            }
            const previous = sessionStorage.getItem(profileKey);
            const account = accounts.find(account => account.role === previous && account.role !== "admin");
            return account ? login(account) : null;
        },
        clearProfile() {
            sessionStorage.removeItem(profileKey);
            sessionStorage.removeItem(sessionKey);
        },
        signInProfile(role) {
            const account = accounts.find(item => item.role === role);
            return account ? login(account) : deny();
        },
        rpc(name, token, body) {
            return call("/rest/v1/rpc/" + name, {
                method: "POST", headers: { Authorization: "Bearer " + token }, body: JSON.stringify(body),
            });
        },
        signOut(token) {
            return call("/auth/v1/logout", { method: "POST", headers: { Authorization: "Bearer " + token } });
        },
        heartbeat: token => access.heartbeat(token),
        watchAccess(listener) {
            accessEvents.addEventListener("message", listener);
            return () => accessEvents.removeEventListener("message", listener);
        },
        listProfiles: token => access.profiles(token, accounts),
        async setVendorAccess(token, id, suspended, reason) {
            await access.setVendorAccess(token, accounts, id, suspended, reason);
            accessEvents.postMessage({ id });
        },
        async listProducts(token) {
            const account = await activeAccount(token);
            if (!account) throw Error("Sessão encerrada.");
            const ownerId = account.role === "vendor" ? account.id : vendorId;
            return catalog.list(ownerId, defaults(ownerId));
        },
        async saveProduct(token, input) {
            const account = await activeAccount(token);
            if (account?.role !== "vendor") throw Error("Acesso restrito ao vendedor.");
            return catalog.save(account.id, defaults(account.id), input);
        },
        async removeProduct(token, id, revision) {
            const account = await activeAccount(token);
            if (account?.role !== "vendor") throw Error("Acesso restrito ao vendedor.");
            await catalog.remove(account.id, defaults(account.id), id, revision);
        },
    };
})();
