// Servidor falso (em memória) com o mesmo contrato das funções reais do Supabase, para testar o app em
// modo de conta real sem depender de rede nem de credenciais. O banco de verdade é testado em SQL.
// Injetado na página: recebe window.__falso = { role, me, convs, markers, notices, products, profiles }.
module.exports = function instalar() {
    const estado = window.__falso;
    const log = (window.__rpc = []);
    const agora = () => new Date().toISOString();
    const erro = (message, code = "P0001") => ({ data: null, error: { message, code } });
    const ok = data => ({ data, error: null });
    const conv = id => estado.convs.find(c => c.id === id);

    async function pilot(action, d = {}) {
        switch (action) {
            case "profile": return ok({ user_id: estado.me.id, role: estado.role, vendor_id: estado.me.vendorId ?? null, name: estado.me.name, business_name: estado.me.business ?? null, category: estado.me.category ?? null, onboarding: estado.onboarding ?? "done" });
            case "presence": case "leave": return ok(action === "presence" ? true : null);
            case "chat_call": {
                if (!estado.markers.some(m => m.vendor_id === d.vendor)) return erro("O vendedor está indisponível no mapa.", "42501");
                let c = estado.convs.find(item => item.vendorId === d.vendor);
                if (!c) {
                    c = { id: "c-" + (estado.convs.length + 1), vendorId: d.vendor, peerId: "v-user", name: estado.markers.find(m => m.vendor_id === d.vendor).name, unread: 0, messages: [] };
                    estado.convs.push(c);
                }
                c.messages.push({ id: d.id, own: true, kind: "call", text: "👋 Oi! Quero fazer um pedido.", at: agora() });
                return ok({ id: c.id });
            }
            case "chat_send": {
                const c = conv(d.chat);
                if (!c) return erro("Conversa indisponível.", "42501");
                c.messages.push({ id: d.id, own: true, kind: d.kind, text: d.text, at: agora() });
                return ok(null);
            }
            case "chat_location": {
                const c = conv(d.chat);
                c.position = d.latitude == null ? null : [d.latitude, d.longitude];
                c.expiresAt = c.position ? new Date(Date.now() + 600000).toISOString() : null;
                return ok(null);
            }
            case "products": return ok(estado.products);
            case "product_save": {
                const id = d.id ?? "p-" + (estado.products.length + 1);
                const item = { id, name: d.name, cents: d.cents, stock: d.stock, photos: d.photos, revision: (d.revision ?? 0) + 1 };
                const i = estado.products.findIndex(p => p.id === id);
                if (i < 0) estado.products.push(item); else estado.products[i] = item;
                return ok({ id });
            }
            case "product_remove": estado.products = estado.products.filter(p => p.id !== d.id); return ok({ id: d.id });
            case "admin_list": return ok(estado.profiles);
            case "admin_access": {
                const p = estado.profiles.find(item => item.id === d.id);
                p.suspended = d.suspended; p.reason = d.reason ?? "";
                return ok(null);
            }
        }
        return erro("Operação indisponível.", "22023");
    }

    const rpcs = {
        tc_web_pilot: a => pilot(a.p_action, a.p_data),
        tc_web_inbox: async () => ok(estado.convs.map(c => ({
            id: c.id, updated: c.messages.at(-1)?.at ?? agora(), vendorId: c.vendorId, peerId: c.peerId, name: c.name,
            hasPhoto: false, avatarRevision: null, unread: c.unread,
            last: c.messages.length ? { text: c.messages.at(-1).text, kind: c.messages.at(-1).kind, own: c.messages.at(-1).own, at: c.messages.at(-1).at } : null,
        }))),
        tc_web_thread: async a => {
            const c = conv(a.p_chat);
            return c ? ok({ messages: c.messages, position: c.position ?? null, expiresAt: c.expiresAt ?? null }) : erro("Conversa indisponível.", "42501");
        },
        tc_web_mark_read: async a => { const c = conv(a.p_chat); if (c) c.unread = 0; return ok(null); },
        tc_web_save_name: async a => { estado.me.business = a.p_name; estado.me.name = a.p_name; return ok(null); },
        tc_web_notices: async a => {
            if (a.p_action === "read") { for (const n of estado.notices) n.read = true; return ok(null); }
            return ok(estado.notices);
        },
        tc_web_peer_photo: async () => ok(null),
        app_get_map_markers: async () => ok(estado.markers),
        app_get_map_markers_with_motion: async () => ok(estado.markers),
        app_vendor_sales: async a => {
            if (estado.role !== "vendor") return erro("Acesso restrito ao vendedor.", "42501");
            const vendas = estado.vendas ??= [];
            const ajustes = estado.ajustes ??= [];
            const args = a.p_data;
            if (a.p_action === "sell" && !vendas.some(item => item.id === args.id)) {
                const produto = estado.products.find(item => item.id === args.product);
                if (!produto || produto.cents !== args.unit_cents) return erro("Preço mudou.", "TC001");
                vendas.unshift({ id: args.id, at: agora(), cents: produto.cents * args.quantity, product: produto.name, quantity: args.quantity });
            }
            const cents = vendas.reduce((total, item) => total + item.cents, 0);
            const today = "2026-12-11";
            if (a.p_action === "withdraw" && !ajustes.some(item => item.id === args.id)) {
                if (args.day !== today) return erro("O dia mudou.", "TC002");
                if (!Number.isInteger(args.amount_cents) || args.amount_cents <= 0 || !args.reason?.trim()) {
                    return erro("Valor ou motivo da retirada inválido.", "22023");
                }
                ajustes.unshift({ id: args.id, at: agora(), delta: -args.amount_cents, reason: args.reason });
            }
            const balance = cents + ajustes.reduce((total, item) => total + item.delta, 0);
            const sum = { count: vendas.length, cents, balance };
            return ok({ today, day: sum, week: sum, recent: vendas, adjustments: ajustes });
        },
        app_get_map_avatar: async () => ok(null),
        app_get_billing: async () => ok(estado.billing ?? { live: false }),
        // Cadastro dentro do app: o "Concluir" grava o perfil escolhido (mesmo contrato do banco).
        app_support_areas: async () => ok(estado.areas ?? [{ slug: "contabilidade", label: "Contabilidade" }, { slug: "oficina-mecanica", label: "Oficina mecânica" }]),
        app_vendor_registration: async a => {
            const d = a.p_data ?? {};
            if (estado.falhaOnboarding) return erro(estado.falhaOnboarding, "22023");
            if (!d.products?.length) return erro("Invalid initial catalogue", "22023");
            estado.role = "vendor"; estado.me.vendorId = "v-novo"; estado.me.name = d.name; estado.me.business = d.business_name; estado.onboarding = "done";
            return ok({ role: estado.role });
        },
        app_onboarding: async a => {
            const d = a.p_data ?? {};
            if (estado.falhaOnboarding) return erro(estado.falhaOnboarding, "22023");
            if (a.p_kind === "consumer") { estado.me.name = d.name; estado.onboarding = "done"; }
            else if (a.p_kind === "vendor") {
                if (!d.products?.length) return erro("Invalid initial catalogue", "22023");
                estado.role = "vendor"; estado.me.vendorId = "v-novo"; estado.me.name = d.name; estado.me.business = d.business_name; estado.onboarding = "done";
            } else if (a.p_kind === "support") {
                estado.role = "support_pending"; estado.me.name = d.name; estado.onboarding = "done";
                estado.apoio = { ...d, status: "pending", accepting: true };
            }
            return ok({ role: estado.role });
        },
        app_support_status: async () => ok(estado.apoio ?? null),
        app_support_accepting: async a => { estado.apoio.accepting = a.p_on; return ok(estado.apoio); },
        app_support_nearby: async a => { log.push({ name: "nearby_args", args: a }); return ok(estado.perto ?? []); },
        app_admin_support: async a => {
            if (a.p_action === "list") return ok(estado.fila ?? []);
            const e = (estado.fila ?? []).find(x => x.id === a.p_data.id);
            if (e) e.status = a.p_action === "approve" ? "approved" : "rejected";
            return ok(true);
        },
        app_track: async () => ok(null),
        app_admin_metrics: async a => {
            if (estado.metricasErro) return erro("Acesso restrito ao Super Admin.", "42501");
            const fim = new Date(a.p_to + "T12:00:00Z"), n = Math.round((fim - new Date(a.p_from + "T12:00:00Z")) / 86_400_000) + 1;
            const zeros = () => Array(n).fill(0), com = (i, v) => { const x = zeros(); x[i] = v; return x; };
            return ok({
                desde: a.p_from, dias: Array.from({ length: n }, (_, i) => new Date(fim.getTime() - (n - 1 - i) * 86_400_000).toISOString().slice(0, 10)),
                vendedor: com(n - 2, 3), cliente: com(n - 2, 5), empresa: com(n - 1, 1), contasInicio: 20, ativos: com(n - 1, 7), aoVivo: com(n - 1, 2),
                horas: com(n - 1, 4.5), chamados: com(n - 1, 6), respondidos: com(n - 1, 4), tempoSegundos: com(n - 1, 90), mensagens: com(n - 1, 12),
                coortes: [{ semana: a.p_to, tamanho: 8, pct: [50] }], categorias: [{ nome: "Pães", n: 4 }], cidades: [{ nome: "Campinas/SP", n: 1 }], areas: [{ nome: "Seguros", n: 1 }],
                instalacoes: { android: 2, ios: 1, desktop: 0 },
            });
        },
        app_admin_funnels: async () => estado.semFunis ? erro("Função indisponível.") : ok(Object.fromEntries([7, 30, 90, 180].map(w => [String(w), { vendedor: [w, Math.round(w * 0.8), Math.round(w * 0.3)], cliente: [w * 2, Math.round(w * 0.5)] }]))),
        app_admin_heat: async () => ok({ passo: 0.005, celulas: estado.semCalor ? [] : [{ lat: -22.9, lng: -47.06, v: 40 }, { lat: -22.895, lng: -47.055, v: 15 }] }),
        app_get_vendor_profile: async () => ok({ transport: "bicycle", avatar: null }),
        app_save_vendor_profile: async () => ok(null),
        app_begin_map_session: async () => ok(null),
        app_publish_map_position: async () => ok(null),
        app_end_map_session: async () => ok(null),
    };

    window.__fakeClient = () => ({
        auth: {
            getSession: async () => ({ data: { session: estado.semSessao ? null : { access_token: "x" } }, error: null }),
            getUser: async () => ({ data: { user: { id: estado.me.id, email: estado.me.email ?? "real@exemplo.com", email_confirmed_at: "2026-01-01", user_metadata: estado.me.meta ?? {} } }, error: null }),
            signInWithPassword: async args => {
                log.push({ name: "signInWithPassword", args: { email: args.email } });
                if (args.password === "errada") return { data: {}, error: { message: "Invalid login credentials", status: 400 } };
                estado.semSessao = false; estado.me.email = args.email;
                return { data: { user: { id: estado.me.id } }, error: null };
            },
            signUp: async args => { log.push({ name: "signUp", args: JSON.parse(JSON.stringify(args)) }); return { data: { user: { id: "u-novo" }, session: null }, error: null }; },
            updateUser: async (args, options) => {
                log.push({ name: "updateUser", email: args.email, passwordProvided: Boolean(args.password), nonceProvided: Boolean(args.nonce), redirect: options?.emailRedirectTo });
                if (args.password && estado.exigirCodigo && !args.nonce) return erro("Confirme a troca de senha.", "reauthentication_needed");
                return ok({ user: { id: estado.me.id, email: estado.me.email ?? "real@exemplo.com" } });
            },
            reauthenticate: async () => { log.push({ name: "reauthenticate" }); return ok(null); },
            resend: async args => { log.push({ name: "resend", args: JSON.parse(JSON.stringify(args)) }); return { error: null }; },
            resetPasswordForEmail: async (email, opcoes) => { log.push({ name: "resetPasswordForEmail", args: { email, opcoes } }); return { error: null }; },
            signInWithOAuth: async args => {
                log.push({ name: "signInWithOAuth", args });
                if (!estado.google) return erro("O provedor está desligado.");
                const callback = new URL(args.options.redirectTo);
                callback.searchParams.set("code", "google-code-test");
                return ok({ url: callback.href });
            },
            exchangeCodeForSession: async code => {
                log.push({ name: "exchangeCodeForSession", args: { code } });
                if (!estado.google || code !== "google-code-test") return erro("Código inválido.");
                return ok({ session: { access_token: "google-access-test", refresh_token: "google-refresh-test" } });
            },
            setSession: async args => {
                if (estado.google && args.access_token === "google-access-test" && args.refresh_token === "google-refresh-test") {
                    estado.semSessao = false;
                }
                return { error: null };
            },
            signOut: async () => { estado.semSessao = true; return { error: null }; },
        },
        rpc: async (name, args) => {
            log.push({ name, args: JSON.parse(JSON.stringify(args ?? {})) });
            const handler = rpcs[name];
            return handler ? handler(args ?? {}) : erro("Função inexistente: " + name);
        },
    });
};
