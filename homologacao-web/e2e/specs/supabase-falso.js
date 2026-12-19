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
        app_get_map_avatar: async () => ok(null),
        app_get_billing: async () => ok(estado.billing ?? { live: false }),
        // Cadastro dentro do app: o "Concluir" grava o perfil escolhido (mesmo contrato do banco).
        app_support_areas: async () => ok(estado.areas ?? [{ slug: "contabilidade", label: "Contabilidade" }, { slug: "oficina-mecanica", label: "Oficina mecânica" }]),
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
                if (estado.naoConfirmado) return { data: {}, error: { message: "Email not confirmed", status: 400, code: "email_not_confirmed" } };
                estado.semSessao = false; estado.me.email = args.email;
                return { data: { user: { id: estado.me.id } }, error: null };
            },
            signUp: async args => { log.push({ name: "signUp", args: JSON.parse(JSON.stringify(args)) }); return { data: { user: { id: "u-novo" }, session: null }, error: null }; },
            resend: async args => { log.push({ name: "resend", args: JSON.parse(JSON.stringify(args)) }); return { error: null }; },
            resetPasswordForEmail: async (email, opcoes) => { log.push({ name: "resetPasswordForEmail", args: { email, opcoes } }); return { error: null }; },
            // Código do e-mail: 123456 confere; 000000 está errado; 999999 venceu.
            verifyOtp: async args => {
                log.push({ name: "verifyOtp", args: JSON.parse(JSON.stringify(args)) });
                if (args.token === "000000") return { data: {}, error: { message: "Token has expired or is invalid", status: 403, code: "otp_invalid" } };
                if (args.token === "999999") return { data: {}, error: { message: "Token has expired or is invalid", status: 403, code: "otp_expired" } };
                estado.semSessao = false; estado.naoConfirmado = false; estado.me.email = args.email;
                return { data: { session: { access_token: "x" }, user: { id: estado.me.id } }, error: null };
            },
            updateUser: async args => { log.push({ name: "updateUser", args: { temSenha: !!args.password } }); return { data: {}, error: null }; },
            setSession: async () => ({ error: null }),
            signOut: async () => { estado.semSessao = true; return { error: null }; },
        },
        rpc: async (name, args) => {
            log.push({ name, args: JSON.parse(JSON.stringify(args ?? {})) });
            const handler = rpcs[name];
            return handler ? handler(args ?? {}) : erro("Função inexistente: " + name);
        },
    });
};
