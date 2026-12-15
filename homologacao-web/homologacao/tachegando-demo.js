(() => {
    const supabaseDomain = "tachegando-demo.invalid";
    const vendorId = "92bb4346-ecc6-49e6-af6d-a19521a6f39b";
    const accounts = [
        { email: "vendedor@tachegando.test", role: "vendor",
          id: vendorId, name: "Pães do Bairro" },
        { email: "cliente@tachegando.test", role: "consumer",
          id: "79b0c0a7-465a-4450-8048-8b818c9ef1ad", name: "Cliente de Teste" },
        { email: "apoio@tachegando.test", role: "support",
          id: "demo-rede-apoio", name: "Contábil Exemplo" },
        { email: "superadmin@tachegando.test", role: "admin",
          id: "demo-super-admin", name: "Super Admin" },
    ];
    // Vendedores de demonstração: só aparecem para o cliente enquanto "Pães do Bairro" está ao vivo,
    // parados perto dele, para testar a lista com vários vendedores. Respondem sozinhos aos chamados.
    const demoVendors = [
        { id: "demo-vendor-tapioca", name: "Tapioca da Zefa", dx: 0.0009, dy: -0.0012 },
        { id: "demo-vendor-acai", name: "Açaí do Zé", dx: -0.0013, dy: 0.0006 },
        { id: "demo-vendor-churros", name: "Churros do Léo", dx: 0.0004, dy: 0.0016 },
    ];
    // Usuários só de exemplo, com último acesso variado (agora, minutos, horas, dias, semanas e nunca), para o Super Admin ver
    // como a lista "Último acesso" e a tabela de Usuários se comportam. Não são contas: não entram, não conversam e não vão ao banco.
    function exemploUsuarios() {
        const min = 60_000, h = 60 * min, d = 24 * h, agora = Date.now();
        const u = (id, name, role, atras, online = false) => ({
            id: "demo-ex-" + id, name, email: id.replace(/-/g, ".") + "@exemplo.test", role,
            onlineSince: online ? agora - 25 * min : null, lastLogin: atras == null ? null : agora - atras,
            suspended: false, reason: "", history: [],
        });
        return [
            u("doces-lia", "Doces da Lia", "vendor", 2 * min, true),
            u("cuscuz-nena", "Cuscuz da Dona Nena", "vendor", 12 * min),
            u("marina-costa", "Marina Costa", "consumer", 40 * min),
            u("espetinho-beto", "Espetinho do Beto", "vendor", 3 * h),
            u("tapioca-zefa", "Tapioca da Zefa", "vendor", 26 * h),
            u("rafael-lima", "Rafael Lima", "consumer", 2 * d),
            u("acai-ze", "Açaí do Zé", "vendor", 3 * d + 4 * h),
            u("churros-leo", "Churros do Léo", "vendor", 9 * d),
            u("beatriz-souza", "Beatriz Souza", "consumer", 21 * d),
            u("carlos-mendes", "Carlos Mendes", "consumer", null),
        ];
    }
    const perfil = window.tachegandoPerfil;
    // Nome e foto editados pelo vendedor valem sobre os da conta de teste.
    async function withProfile(account) {
        const saved = await perfil.get(account.id);
        return saved.name ? { ...account, name: saved.name } : account;
    }
    const products = [
        { id: "a24c805b-7a02-488e-9e91-47dea9e1a228", name: "Pão francês", photos: ["/homologacao/foto-pao-frances.webp"], revision: 1 },
        { id: "33f21ad6-a609-42bf-a69d-22d09ee5fb94", name: "Pão de queijo", photos: ["/homologacao/foto-pao-de-queijo.webp"], revision: 1 },
    ];
    const seller = {
        id: vendorId, name: "Pães do Bairro", description: "Vendedor de homologação",
        category: "Padaria", distance: "", rating: "0,0", review_count: 0, products,
    };

    const access = window.tachegandoDemoAccess;
    const catalog = window.tachegandoDemoCatalog;
    const profileKey = "tachegando-homologacao:perfil";
    const sessionKey = "tachegando-homologacao:sessao";
    // App instalado (tela de início): a sessão de teste fica em localStorage e sobrevive a fechar e abrir o app.
    // Em abas do navegador continua em sessionStorage, para abrir vendedor e cliente lado a lado sem um entrar no outro.
    const instalado = matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
    const area = () => instalado ? localStorage : sessionStorage;
    const store = {
        get(k) { try { return area().getItem(k); } catch { return null; } },
        set(k, v) { try { area().setItem(k, v); } catch { /* sem armazenamento: vale só nesta visita */ } },
        remove(k) { try { area().removeItem(k); } catch { /* ignora */ } },
    };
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

    async function login(baseAccount) {
        const account = await withProfile(baseAccount);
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

    // Navegadores que já guardaram os produtos de exemplo sem foto: os ainda intocados (revisão 1) ganham a foto.
    function seedPhotos(list) {
        for (const product of list) {
            const sample = products.find(item => item.id === product.id);
            if (sample && product.revision === 1 && !product.photos.length) product.photos = [...sample.photos];
        }
        return list;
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

    async function mapRpc(name, body, account) {
        if (name === "app_get_map_markers") {
            const current = recentSession();
            const matches = !body.p_vendor_id || body.p_vendor_id === vendorId;
            if (!current || current.seenAt == null) channel.postMessage({ kind: "sync" });
            if (!matches || current?.seenAt == null) return json([]);
            const saved = await perfil.get(vendorId);
            const extras = body.p_vendor_id ? [] : demoVendors.map(item => ({
                vendor_id: item.id, name: item.name, latitude: current.latitude + item.dx, longitude: current.longitude + item.dy,
                transport: "bicycle", has_photo: true, avatar_revision: 1, traveled: [],
            }));
            return json([{
                vendor_id: vendorId, name: saved.name || seller.name, latitude: current.latitude, longitude: current.longitude,
                transport: "bicycle", has_photo: true, avatar_revision: saved.photo ? saved.photo.length : 0,
                traveled: current.traveled, moving: current.motionUntil > Date.now(),
            }, ...extras]);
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
        } else if (name === "app_set_map_motion") {
            if (active?.id !== id || ownedSessionId !== id) return deny("Sessão encerrada.");
            active = { ...active, motionUntil: body.p_moving === true ? Date.now() + 12_000 : 0 };
            sharePosition();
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
        if (path === "/auth/v1/user" && request.method === "GET") return json(publicUser(await withProfile(account)));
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
                case "app_set_map_motion":
                case "app_end_map_session":
                case "app_get_map_markers":
                    return await mapRpc(name, await readBody(), account);
                case "app_get_catalog":
                    return json((await catalog.list(vendorId, defaults(vendorId))).map(product => ({
                        id: product.id, name: product.name, has_photo: product.photos.length > 0,
                    })));
                case "app_get_vendor_profile":
                    return account.role === "vendor" ? json({ transport: "bicycle" }) : deny();
                case "app_get_map_avatar": {
                    const { p_vendor_id: id } = await readBody();
                    const demo = demoVendors.find(item => item.id === id);
                    if (demo) return json(perfil.fallbackAvatar(demo.name, demo.id));
                    const saved = await perfil.get(vendorId);
                    return json(saved.photo || perfil.fallbackAvatar(saved.name || seller.name, vendorId));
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
            store.set(sessionKey, token);
            store.remove(profileKey);
        },
        async restoreSession() {
            const token = store.get(sessionKey);
            if (token) {
                const account = await activeAccount(token);
                return account ? sessionResponse(await withProfile(account), token) : deny("Sessão encerrada ou acesso suspenso.");
            }
            const previous = store.get(profileKey);
            const account = accounts.find(account => account.role === previous && account.role !== "admin");
            return account ? login(account) : null;
        },
        clearProfile() {
            store.remove(profileKey);
            store.remove(sessionKey);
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
        listProfiles: async token => {
            const lista = await access.profiles(token, await Promise.all(accounts.filter(item => item.role !== "support").map(withProfile)));
            return lista.concat(exemploUsuarios());
        },
        // Dados de exemplo do cadastro, para o Super Admin ver como fica no teste.
        async userDetail(id) {
            const conta = accounts.find(item => item.id === id);
            if (!conta) return [];
            if (conta.role === "vendor") return [["Nome completo", "Maria Aparecida Souza"], ["Telefone", "(11) 98888-1234"], ["Cadastro em", "02/12/2026 10:32"], ["Negócio", conta.name], ["Categoria", "Pães"], ["Descrição", "Pães e bolos fresquinhos, feitos de madrugada."], ["Como se desloca", "Bicicleta"], ["Produtos cadastrados", "2"]];
            return [["Nome completo", "João Pedro Lima"], ["Telefone", "(11) 97777-4321"], ["Cadastro em", "05/12/2026 18:10"]];
        },
        demoVendors: demoVendors.map(({ id, name }) => ({ id, name })),
        async setVendorAccess(token, id, suspended, reason) {
            await access.setVendorAccess(token, accounts, id, suspended, reason);
            accessEvents.postMessage({ id });
        },
        async listProducts(token, forVendorId) {
            const account = await activeAccount(token);
            if (!account) throw Error("Sessão encerrada.");
            if (account.role !== "vendor" && demoVendors.some(item => item.id === forVendorId)) return [];
            const ownerId = account.role === "vendor" ? account.id : vendorId;
            return seedPhotos(await catalog.list(ownerId, defaults(ownerId)));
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
