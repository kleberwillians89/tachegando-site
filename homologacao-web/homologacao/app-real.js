/* Backend real (Supabase) do app, com o mesmo contrato dos módulos de teste:
 *   conversas  → listar / abrir / enviar / marcarLida / compartilhar / naoLidas / watch
 *   perfil     → get / save / preparePhoto / fallbackAvatar / watch
 *   catalogo   → listProducts / saveProduct / removeProduct
 *   avisos     → listar / marcarLidos
 *   admin      → listProfiles / setVendorAccess / watchAccess
 * Só é usado em contas reais. Os perfis de teste continuam com dados de exemplo no navegador. */
(() => {
    const photoLimit = 5;
    const maxPhotoChars = 262_000;
    const tiposFoto = ["image/jpeg", "image/png", "image/webp"];

    function create(client, profile, handlers = {}) {
        const role = profile.role; // vendor | consumer | admin
        const me = {
            role,
            userId: profile.user_id,
            vendorId: profile.vendor_id ?? null,
            name: (role === "vendor" ? profile.business_name : profile.name) || profile.name || "Sua conta",
        };
        // Identificador usado nas conversas: o vendedor é o id do negócio; o cliente, o id da conta.
        me.chatId = role === "vendor" ? me.vendorId : me.userId;

        let fatal = false;
        function failure(error) {
            const result = Error(error?.message || "Não foi possível concluir. Tente novamente.");
            if (error?.code === "42501" && !fatal && /suspenso|encerrada|novamente|confirmed|Live session/i.test(error.message ?? "")) {
                fatal = true;
                handlers.onFatal?.(error.message);
            }
            return result;
        }
        async function rpc(name, args = {}) {
            const { data, error } = await client.rpc(name, args);
            if (error) throw failure(error);
            return data;
        }
        const pilot = (action, data = {}) => rpc("tc_web_pilot", { p_action: action, p_data: data });
        const uuid = () => crypto.randomUUID();

        // ---------- conversas ----------
        const cache = new Map();
        const otherRole = role === "vendor" ? "consumer" : "vendor";

        function toConversation(item, thread) {
            let lastCall = null;
            const mensagens = thread.messages.map(entry => {
                const message = {
                    id: entry.id, at: Date.parse(entry.at), author: entry.own ? role : otherRole,
                    kind: entry.kind, text: entry.text,
                };
                if (entry.kind === "call") lastCall = message.id;
                else if (entry.kind === "on-way") message.requestId = lastCall;
                return message;
            });
            const vendorSide = role === "vendor";
            return {
                id: item.id,
                vendorId: item.vendorId,
                vendorName: vendorSide ? me.name : item.name,
                clientId: vendorSide ? item.peerId : me.chatId,
                clientName: vendorSide ? item.name : me.name,
                mensagens,
                lidas: { vendor: 0, consumer: 0 },
                unread: Number(item.unread) || 0,
                hasPhoto: Boolean(item.hasPhoto),
                share: thread.position
                    ? { position: thread.position, expiresAt: Date.parse(thread.expiresAt) || Date.now() + 10 * 60_000 }
                    : null,
            };
        }

        async function listar() {
            const inbox = await rpc("tc_web_inbox");
            const seen = new Set();
            const list = await Promise.all(inbox.map(async item => {
                seen.add(item.id);
                const signature = [item.updated, item.unread, item.last?.at, item.name].join("|");
                const hit = cache.get(item.id);
                if (hit?.signature === signature) return hit.conversation;
                const thread = await rpc("tc_web_thread", { p_chat: item.id });
                const conversation = toConversation(item, thread);
                cache.set(item.id, { signature, conversation });
                return conversation;
            }));
            for (const id of cache.keys()) if (!seen.has(id)) cache.delete(id);
            return list;
        }

        // Cliente chama um vendedor ao vivo: cria a conversa (e o chamado) no servidor.
        // O ponto do chamado (se o aparelho informou) só serve para avisar "está chegando"; o servidor apaga em até 3 h.
        async function abrir(vendedor, _eu, posicao) {
            const ponto = Array.isArray(posicao) && Number.isFinite(posicao[0]) && Number.isFinite(posicao[1]) ? { latitude: posicao[0], longitude: posicao[1] } : {};
            const created = await pilot("chat_call", { vendor: vendedor.id, id: uuid(), ...ponto });
            return { id: created.id, vendorId: vendedor.id };
        }

        async function enviar(id, autor, tipo, texto) {
            // O chamado já nasceu em abrir(); o que o cliente escreveu vai como mensagem de texto.
            const kind = tipo === "call" ? "text" : tipo;
            const entryId = uuid();
            await pilot("chat_send", { chat: id, id: entryId, kind, text: String(texto ?? "").trim() });
            return { id: entryId, at: Date.now(), author: autor, kind, text: texto };
        }

        async function marcarLida(id) {
            try { await rpc("tc_web_mark_read", { p_chat: id }); } catch { /* a próxima leitura tenta de novo */ }
        }

        async function compartilhar(id, valor) {
            await pilot("chat_location", {
                chat: id,
                latitude: valor ? valor.position[0] : null,
                longitude: valor ? valor.position[1] : null,
            });
        }

        const naoLidas = conversa => conversa.unread ?? 0;

        const chatListeners = new Set();
        let chatTimer;
        function watchChat(listener) {
            chatListeners.add(listener);
            if (!chatTimer) {
                chatTimer = setInterval(() => {
                    if (document.visibilityState === "hidden") return;
                    for (const callback of chatListeners) callback({});
                }, 3500);
            }
            return () => {
                chatListeners.delete(listener);
                if (!chatListeners.size) { clearInterval(chatTimer); chatTimer = undefined; }
            };
        }
        const conversas = { listar, abrir, enviar, marcarLida, compartilhar, naoLidas, watch: watchChat,
            solicitar: (vendedor, posicao) => abrir(vendedor, null, posicao),
            atendimento: (id, action = "status") => rpc("app_journey_request", { p_request_id: id, p_action: action }),
        };

        // ---------- perfil (nome e foto do vendedor) ----------
        const profileListeners = new Set();
        const photos = new Map();
        const asPhoto = base64 => (base64 ? "data:image/jpeg;base64," + String(base64).replace(/\s+/g, "") : "");
        let ownPhoto;
        let transport = "bicycle";

        async function loadOwn() {
            // Cliente e Super Admin guardam a foto no mesmo lugar (app_consumer_profiles, por usuário; nenhuma contagem do painel lê essa tabela).
            if (role === "consumer" || role === "admin") { ownPhoto = asPhoto(await rpc("app_get_consumer_photo")); return; }
            if (role !== "vendor") return;
            const data = await rpc("app_get_vendor_profile");
            transport = data?.transport || "bicycle";
            ownPhoto = asPhoto(data?.avatar);
        }

        async function get(id) {
            if (role === "vendor" && (id === me.userId || id === me.vendorId)) {
                if (ownPhoto === undefined) await loadOwn().catch(() => { ownPhoto = ""; });
                return { name: me.name, photo: ownPhoto ?? "" };
            }
            if ((role === "consumer" || role === "admin") && id === me.userId) {
                if (ownPhoto === undefined) await loadOwn().catch(() => { ownPhoto = ""; });
                return { name: me.name, photo: ownPhoto ?? "" };
            }
            if (!photos.has(id)) {
                photos.set(id, "");
                try { photos.set(id, asPhoto(await rpc("tc_web_peer_photo", { p_vendor_id: id }))); } catch { /* segue o ícone */ }
            }
            return { name: "", photo: photos.get(id) };
        }

        async function save(id, { name, photo }) {
            const clean = String(name ?? "").trim().replace(/\s+/g, " ");
            if (!clean || clean.length > 60) throw Error("Informe um nome com até 60 caracteres.");
            await rpc("tc_web_save_name", { p_name: clean });
            me.name = clean;
            if (role === "vendor") {
                if (ownPhoto === undefined) await loadOwn().catch(() => {});
                const changed = (photo || "") !== (ownPhoto || "");
                if (changed && photo && !/^data:image\/jpeg;base64,/.test(photo)) throw Error("Foto inválida.");
                if (changed || ownPhoto === undefined) {
                    await rpc("app_save_vendor_profile", {
                        p_transport: transport, p_photo_changed: changed,
                        p_photo: changed && photo ? photo.replace(/^data:image\/jpeg;base64,/, "") : null,
                    });
                    ownPhoto = photo || "";
                }
            }
            if (role === "consumer" || role === "admin") {
                if (ownPhoto === undefined) await loadOwn().catch(() => {});
                const changed = (photo || "") !== (ownPhoto || "");
                if (changed && photo && !/^data:image\/jpeg;base64,/.test(photo)) throw Error("Foto inválida.");
                if (changed) {
                    await rpc("app_save_consumer_photo", { p_photo: photo ? photo.replace(/^data:image\/jpeg;base64,/, "") : null });
                    ownPhoto = photo || "";
                }
            }
            for (const callback of profileListeners) callback({});
            return { name: clean, photo: photo || "" };
        }

        // Foto quadrada 256 px (recorte central) em JPEG: é o formato que o servidor guarda.
        async function preparePhoto(file) {
            if (!tiposFoto.includes(file.type)) throw Error("Escolha uma foto em JPEG, PNG ou WebP.");
            let bitmap;
            try {
                bitmap = await createImageBitmap(file);
                const side = Math.min(bitmap.width, bitmap.height);
                const canvas = document.createElement("canvas");
                canvas.width = canvas.height = 256;
                const context = canvas.getContext("2d");
                context.fillStyle = "#fff";
                context.fillRect(0, 0, 256, 256);
                context.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, 256, 256);
                return canvas.toDataURL("image/jpeg", 0.85);
            } catch {
                throw Error("Não foi possível abrir a foto.");
            } finally {
                bitmap?.close();
            }
        }
        const perfil = {
            get, save, preparePhoto, fotoTipo: "image/jpeg",
            fallbackAvatar: name => window.appShell.avatarFallback(name, "vendor"),
            watch(listener) { profileListeners.add(listener); return () => profileListeners.delete(listener); },
        };

        // ---------- catálogo ----------
        const extras = new Map(); // preserva os campos de catálogo que o formulário não alterar

        function blobToDataUrl(blob) {
            return new Promise((resolve, reject) => {
                const reader = new FileReader();
                reader.onload = () => resolve(reader.result);
                reader.onerror = () => reject(Error("Não foi possível ler a foto."));
                reader.readAsDataURL(blob);
            });
        }
        async function shrink(blob) {
            const bitmap = await createImageBitmap(blob);
            try {
                const scale = Math.min(1, 720 / Math.max(bitmap.width, bitmap.height));
                const canvas = document.createElement("canvas");
                canvas.width = Math.max(1, Math.round(bitmap.width * scale));
                canvas.height = Math.max(1, Math.round(bitmap.height * scale));
                canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
                return canvas.toDataURL("image/jpeg", 0.7);
            } finally { bitmap.close(); }
        }
        async function toDataUrl(photo) {
            if (typeof photo === "string") return photo;
            let url = await blobToDataUrl(photo);
            if (url.length > maxPhotoChars) url = await shrink(photo);
            if (url.length > maxPhotoChars) throw Error("Uma das fotos é muito grande. Escolha uma menor.");
            return url;
        }

        const catalogo = {
            async listProducts(_token, forVendorId) {
                const list = await pilot("products", role === "vendor" ? {} : { vendor: forVendorId });
                return list.map(item => {
                    extras.set(item.id, { cents: Number(item.cents) || 0, stock: Number(item.stock) || 0 });
                    return { id: item.id, name: item.name, photos: item.photos ?? [], revision: item.revision ?? 0 };
                });
            },
            async saveProduct(_token, input) {
                const name = String(input.name ?? "").trim();
                if (!name || name.length > 120) throw Error("Informe um nome com até 120 caracteres.");
                if (!Array.isArray(input.photos) || input.photos.length > photoLimit) throw Error("Escolha até 5 fotos por produto.");
                const dataUrls = await Promise.all(input.photos.map(toDataUrl));
                const extra = extras.get(input.id) ?? { cents: 0, stock: 0 };
                const body = { name, cents: extra.cents, stock: extra.stock, photos: dataUrls };
                if (input.id) { body.id = input.id; body.revision = input.revision ?? 0; }
                const saved = await pilot("product_save", body);
                return { id: saved.id, name, photos: dataUrls, revision: (input.revision ?? 0) + 1 };
            },
            async removeProduct(_token, id, revision) {
                await pilot("product_remove", { id, revision: revision ?? 0 });
                extras.delete(id);
            },
        };

        // ---------- assinatura (só leitura por enquanto) ----------
        // Devolve null enquanto a cobrança não estiver ligada no servidor (interruptor billing_live): o app não mostra nada.
        // Pagar, trocar cartão e cancelar entram quando o Mercado Pago estiver conectado.
        async function billing() {
            let first;
            try { first = await rpc("app_get_billing"); } catch { return null; }
            if (!first?.live) return null;
            const soon = () => Promise.reject(Error("O pagamento ainda está sendo ligado. Em breve você assina por aqui."));
            const toSub = d => ({
                trialEndsAt: d.trialEndsAt, paidUntil: d.paidUntil || 0, method: d.method ?? null,
                card: d.payments?.find(p => p.card)?.card ?? null, cancelAt: d.cancelAt ?? null,
                pix: null, payments: d.payments ?? [], declinedAt: 0,
            });
            let last = toSub(first);
            const watchers = new Set();
            const refresh = async () => {
                try { const d = await rpc("app_get_billing"); if (d?.live) last = toSub(d); } catch { /* mantém o último */ }
                watchers.forEach(callback => callback(last));
            };
            const timer = setInterval(refresh, 60_000);
            return {
                gateway: "real",
                status: async () => last,
                watch(callback) { watchers.add(callback); callback(last); return () => watchers.delete(callback); },
                historico: async () => last.payments,
                pagarPix: soon, pagarCartao: soon, trocarCartao: soon, cancelar: soon, reativar: soon,
                simularPixPago: soon, simular: soon, estenderTeste: soon,
                dispose() { clearInterval(timer); watchers.clear(); },
            };
        }

        // ---------- avisos do sino ----------
        const noticeIcons = { call: "i-sino", message: "i-chat", signup: "i-usuarios", access: "i-escudo" };
        const noticeTones = { call: "warning", message: "success", signup: "warning", access: "danger" };
        const avisos = {
            async listar() {
                const list = await rpc("tc_web_notices", { p_action: "list" });
                return list.map(item => ({
                    id: item.id, tom: noticeTones[item.kind] ?? "info", icon: noticeIcons[item.kind] ?? "i-sino", title: item.title,
                    text: item.text, at: Date.parse(item.at), go: item.go, read: item.read,
                }));
            },
            async marcarLidos(ids) {
                await rpc("tc_web_notices", { p_action: "read", p_ids: ids ?? null });
            },
        };

        // Quadras do servidor (centro lat/lng, passo em graus) vão direto para o mapa de calor.
        function grade(calor) {
            const celulas = (Array.isArray(calor?.celulas) ? calor.celulas : [])
                .map(c => ({ lat: Number(c.lat), lng: Number(c.lng), v: Number(c.v) || 0 }))
                .filter(c => Number.isFinite(c.lat) && Number.isFinite(c.lng) && c.v > 0);
            return { passo: Number(calor?.passo) || 0.005, celulas };
        }

        // ---------- Super Admin ----------
        const accessListeners = new Set();
        let accessTimer;
        const admin = {
            journeys: days => rpc("app_admin_journeys", { p_days: days }),
            // Notificações push dos admins (migração 20261219200000_push_admin.sql): números, histórico e envio.
            push: {
                overview: days => rpc("app_admin_push_overview", { p_days: days }),
                history: () => rpc("app_admin_push_history", { p_limit: 50 }),
                rule: (id, enabled) => rpc("app_admin_push_rule", { p_id: id, p_enabled: enabled }),
                send: ({ title, text, audience, go }) => rpc("app_admin_push_send", { p_title: title, p_body: text, p_audience: audience, p_go: go }),
            },
            // Histórico para as telas de dados (RPC app_admin_metrics/app_admin_heat). Sempre os últimos 400 dias (limite do servidor); o painel recorta o período ou mostra tudo.
            async metrics() {
                const dia = d => d.toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });
                const hoje = new Date(), ate = dia(hoje), de = dia(new Date(hoje.getTime() - 399 * 86_400_000));
                const [m, calor, funis] = await Promise.all([
                    rpc("app_admin_metrics", { p_from: de, p_to: ate }),
                    rpc("app_admin_heat", { p_from: de, p_to: ate }).catch(() => null),
                    rpc("app_admin_funnels", { p_to: ate }).catch(() => null),
                ]);
                const lista = v => (Array.isArray(v) ? v : []);
                const inst = m.instalacoes ?? {};
                return {
                    desde: m.desde, dias: lista(m.dias).map(d => new Date(d + "T12:00:00Z")),
                    vendedor: lista(m.vendedor), cliente: lista(m.cliente), empresa: lista(m.empresa), contasInicio: Number(m.contasInicio) || 0,
                    ativos: lista(m.ativos), aoVivo: lista(m.aoVivo), horas: lista(m.horas), chamados: lista(m.chamados), respondidos: lista(m.respondidos),
                    tempo: lista(m.tempoSegundos).map(x => Math.round(Number(x) / 6) / 10), mensagens: lista(m.mensagens),
                    coortes: lista(m.coortes), categorias: lista(m.categorias), cidades: lista(m.cidades), areas: lista(m.areas),
                    instalacoesAbs: { android: Number(inst.android) || 0, ios: Number(inst.ios) || 0, desktop: Number(inst.desktop) || 0 },
                    calor: grade(calor), funis: funis && typeof funis === "object" ? funis : null, real: true,
                };
            },
            // Dados preenchidos no cadastro, em linhas [rótulo, valor] (RPC app_admin_user; sem ela, nada aparece).
            async userDetail(id) {
                let d; try { d = await rpc("app_admin_user", { p_id: id }); } catch { return []; }
                if (!d) return [];
                const fone = String(d.telefone ?? "").replace(/\D/g, "").replace(/^55(?=\d{10,11}$)/, "");
                const telefone = fone.length === 11 ? `(${fone.slice(0, 2)}) ${fone.slice(2, 7)}-${fone.slice(7)}` : fone.length === 10 ? `(${fone.slice(0, 2)}) ${fone.slice(2, 6)}-${fone.slice(6)}` : fone;
                const n = d.negocio ?? {}, TRANSPORTE = { bicycle: "Bicicleta", foot: "A pé", walking: "A pé", motorcycle: "Moto", cart: "Carrinho", car: "Carro" };
                return [
                    ["Nome completo", d.nome], ["Telefone", telefone], ["Cadastro em", d.cadastroEm ? new Date(d.cadastroEm).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }) : ""],
                    ["Negócio", n.nome], ["Categoria", n.categoria], ["Descrição", n.descricao], ["Como se desloca", n.transporte ? TRANSPORTE[n.transporte] ?? n.transporte : ""],
                    ["Produtos cadastrados", n.produtos != null ? String(n.produtos) : ""], ["Empresa de apoio", d.apoio?.empresa],
                ];
            },
            async listProfiles() {
                const list = await pilot("admin_list");
                return list.map(item => ({
                    id: item.id, name: item.name, email: item.email, role: item.role,
                    onlineSince: item.onlineSince ? Math.round(item.onlineSince) : null,
                    lastLogin: item.lastLogin ? Math.round(item.lastLogin) : null,
                    suspended: item.suspended === true, reason: item.reason ?? "", history: [],
                }));
            },
            async setVendorAccess(_token, id, suspended, reason) {
                await pilot("admin_access", { id, suspended, reason: suspended ? reason : "" });
                for (const callback of accessListeners) callback({ data: { id } });
            },
            watchAccess(listener) {
                accessListeners.add(listener);
                if (!accessTimer) accessTimer = setInterval(() => { for (const callback of accessListeners) callback({ data: {} }); }, 15_000);
                return () => {
                    accessListeners.delete(listener);
                    if (!accessListeners.size) { clearInterval(accessTimer); accessTimer = undefined; }
                };
            },
        };

        // ---------- presença (online/offline para o Super Admin) ----------
        function startPresence() {
            let stopped = false;
            const beat = async () => {
                if (stopped || document.visibilityState === "hidden") return;
                try { await pilot("presence"); } catch { /* o aviso de acesso encerrado vem de failure() */ }
            };
            const timer = setInterval(beat, 20_000);
            beat();
            return async () => {
                stopped = true;
                clearInterval(timer);
                try { await pilot("leave"); } catch { /* sessão já encerrada */ }
            };
        }

        function dispose() {
            clearInterval(chatTimer);
            chatListeners.clear();
            clearInterval(accessTimer);
            accessListeners.clear();
            cache.clear();
        }

        try { window.TCTrack?.flush?.(); } catch { /* registro nunca quebra o app */ }
        const observeNearby = id => rpc("app_journey_observe", { p_event: "nearby", p_vendor_id: id });
        return { me, conversas, perfil, catalogo, avisos, admin, billing, startPresence, dispose, observeNearby };
    }

    window.TCRealBackend = { create };
})();
