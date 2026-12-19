/* Conversas e chamados (modo de teste): caixa de entrada com histórico por vendedor/cliente e a tela de conversa.
 * Os dados vêm de tachegandoConversas (salvos no navegador); este módulo só desenha a interface. */
(() => {
    const el = id => document.getElementById(id);
    const locationLifetime = 10 * 60_000;
    const hour = new Intl.DateTimeFormat("pt-BR", { timeStyle: "short" });
    const dayMonth = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit" });
    const onlyEmoji = text => ["👋", "👍", "😊"].includes(text);
    const sameDay = (a, b) => new Date(a).toDateString() === new Date(b).toDateString();

    // ctx: { me:{id,name}, readPosition(), updatePins(list), focusPin(position), demoVendorIds:Set }
    // ctx.store / ctx.perfil: backend real (conta de verdade); sem eles, valem os dados de teste do navegador.
    function connect(role, ctx) {
        const store = ctx.store ?? window.tachegandoConversas;
        const perfil = ctx.perfil ?? window.tachegandoPerfil;
        const seller = role === "vendor";
        const shell = window.appShell;
        const inbox = seller ? "chamados" : "conversas";
        const events = new AbortController();
        const log = el("chatMessages");
        const input = el("chatInput");
        const listNode = el(seller ? "callList" : "inboxList");
        let conversations = [];
        let activeId = null;
        let draft = null; // conversa ainda não criada: só nasce quando o cliente envia a 1ª mensagem
        let profiles = new Map();
        let seen = null;
        let shareTimer;
        let locating = false;
        let closed = false;
        let loading = Promise.resolve();
        let journey;
        let journeyBusy = false;

        const listen = (target, event, callback) => target.addEventListener(event, callback, { signal: events.signal });
        const byId = id => conversations.find(item => item.id === id);
        const active = () => byId(activeId);
        const lastAt = conv => conv.mensagens.at(-1)?.at ?? 0;
        const request = conv => [...conv.mensagens].reverse().find(item => item.kind === "call");
        const replied = (conv, call) => Boolean(call) && conv.mensagens.some(item => item.kind === "on-way" && item.requestId === call.id);
        const liveShare = conv => (conv.share && conv.share.expiresAt > Date.now() ? conv.share : null);
        const unread = conv => store.naoLidas(conv, role);

        function peerOf(conv) {
            if (seller) return { id: conv.clientId, name: conv.clientName, photo: "", sub: "Cliente", kind: "user" };
            const saved = profiles.get(conv.vendorId);
            const name = saved?.name || conv.vendorName;
            return { id: conv.vendorId, name, photo: saved?.photo || perfil.fallbackAvatar(name), sub: "Vendedor", kind: "vendor" };
        }

        function face(node, peer) {
            if (peer.photo) {
                const image = document.createElement("img");
                image.alt = "";
                image.src = peer.photo;
                node.replaceChildren(image);
            } else {
                const image = document.createElement("img");
                image.alt = "";
                image.src = shell.avatarFallback(peer.name, peer.kind);
                node.replaceChildren(image);
            }
        }

        // ---------- carga e atualização ----------
        async function reload() {
            const all = await store.listar();
            if (closed) return;
            conversations = all.filter(item => (seller ? item.vendorId === ctx.me.id : item.clientId === ctx.me.id));
            const ids = [...new Set(conversations.map(item => item.vendorId))];
            const entries = await Promise.all(ids.map(async id => [id, await perfil.get(id)]));
            if (closed) return;
            profiles = new Map(entries.filter(([, saved]) => saved.name || saved.photo));
            announce();
            renderAll();
            if (shell.view === "conversa") void loadJourney();
            // Conversa aberta na tela: mensagens que chegam já contam como lidas.
            const watching = active();
            if (watching && shell.view === "conversa" && unread(watching)) {
                await store.marcarLida(watching.id, role);
                if (!closed) await reload();
            }
        }
        const refresh = () => { loading = loading.then(reload).catch(() => {}); return loading; };

        // Avisos de mensagens novas do outro lado (a primeira carga só registra o que já existia).
        function announce() {
            const first = seen === null;
            seen ??= new Set();
            for (const conv of conversations) {
                for (const entry of conv.mensagens) {
                    if (seen.has(entry.id)) continue;
                    seen.add(entry.id);
                    if (first || entry.author === role) continue;
                    const watching = shell.view === "conversa" && activeId === conv.id;
                    if (watching) continue;
                    const name = peerOf(conv).name;
                    if (entry.kind === "call") shell.toast("Novo chamado de " + name);
                    else if (entry.kind === "on-way") shell.toast(name + " está a caminho");
                    else shell.toast("Nova mensagem de " + name);
                }
            }
        }

        function renderAll() {
            const total = conversations.reduce((sum, conv) => sum + unread(conv), 0);
            shell.setBadge(inbox, total);
            renderInbox();
            renderThread();
            renderPins();
        }

        // ---------- caixa de entrada ----------
        function stamp(at) {
            return sameDay(at, Date.now()) ? hour.format(at) : dayMonth.format(at);
        }
        function emptyInbox() {
            const box = document.createElement("div");
            box.className = "vazio";
            const ico = document.createElement("span");
            ico.className = "vazio-ico";
            ico.append(shell.icon(seller ? "i-sino" : "i-chat"));
            const title = document.createElement("b");
            title.textContent = seller ? "Nenhum chamado por enquanto" : "Nenhuma conversa ainda";
            const text = document.createElement("p");
            text.textContent = seller ? "Quando um cliente chamar, a solicitação e a conversa ficam guardados aqui."
                : "Toque em Chamar em um vendedor no mapa para começar.";
            box.append(ico, title, text);
            return box;
        }
        function row(conv) {
            const peer = peerOf(conv);
            const count = unread(conv);
            const button = document.createElement("button");
            button.type = "button";
            button.className = "cartao conversa-linha";
            button.dataset.nova = String(count > 0);
            button.dataset.conversationId = conv.id;
            const avatar = document.createElement("span");
            avatar.className = "vend-avatar";
            face(avatar, peer);
            const text = document.createElement("span");
            text.className = "cartao-tx";
            const name = document.createElement("b");
            name.textContent = peer.name;
            const last = conv.mensagens.at(-1);
            const preview = document.createElement("small");
            preview.textContent = last ? (last.author === role ? "Você: " : "") + last.text : "Sem mensagens";
            text.append(name, preview);
            const meta = document.createElement("span");
            meta.className = "conversa-meta";
            const time = document.createElement("time");
            time.textContent = last ? stamp(last.at) : "";
            meta.append(time);
            if (count) {
                const badge = document.createElement("span");
                badge.className = "badge-nao-lida";
                badge.dataset.tom = "success";
                badge.textContent = count > 9 ? "9+" : String(count);
                badge.setAttribute("aria-label", count + (count === 1 ? " mensagem nova" : " mensagens novas"));
                meta.append(badge);
            } else if (seller) {
                const call = request(conv);
                if (call) {
                    const done = replied(conv, call);
                    const tag = document.createElement("span");
                    tag.className = "selo " + (done ? "ok" : "alerta");
                    tag.append(shell.icon(done ? "i-bike" : "i-sino"), done ? "A caminho" : "Novo");
                    meta.append(tag);
                }
            }
            button.append(avatar, text, meta);
            button.addEventListener("click", () => open(conv.id, true));
            return button;
        }
        function renderInbox() {
            if (!listNode) return;
            const ordered = [...conversations].sort((a, b) => lastAt(b) - lastAt(a));
            listNode.replaceChildren(...(ordered.length ? ordered.map(row) : [emptyInbox()]));
        }

        // ---------- conversa ----------
        function open(id, focus = false) {
            if (!byId(id)) return;
            activeId = id;
            renderThread();
            shell.go("conversa");
            markRead();
            if (focus) setTimeout(() => input.focus({ preventScroll: true }), 80);
        }
        function markRead() {
            const conv = active();
            if (conv && shell.view === "conversa" && unread(conv)) store.marcarLida(conv.id, role);
        }
        function showLocationStatus(text) {
            const status = el("chatLocationStatus");
            status.textContent = text;
            status.hidden = !text;
        }
        function renderJourney(call) {
            const status = el("chatJourneyStatus");
            const button = el("chatJourneyAction");
            const state = call && journey?.id === call.id ? journey.state : undefined;
            const action = state === undefined ? "" : seller ? (state && !state.arrangedAt ? "arrange" : "")
                : state?.receivedAt || state === null ? "request" : state?.arrangedAt ? "receive" : "";
            status.hidden = !state;
            status.textContent = !state ? "" : state.receivedAt ? "Recebimento confirmado pelo cliente."
                : state.arrangedAt ? "Atendimento confirmado. Aguardando o recebimento." : "Solicitação registrada.";
            button.hidden = !action;
            button.dataset.action = action;
            button.disabled = journeyBusy;
            button.textContent = { arrange: "Confirmar atendimento", receive: "Confirmar recebimento", request: "Nova solicitação" }[action] ?? "";
        }
        async function loadJourney() {
            const call = active() && request(active());
            if (!call || journeyBusy || !store.atendimento) return;
            try {
                const state = await store.atendimento(call.id, "status", role);
                if (closed || journeyBusy || !active() || request(active())?.id !== call.id) return;
                journey = { id: call.id, state };
                renderJourney(call);
            } catch { /* Uma falha nas métricas não interrompe a conversa. */ }
        }
        function renderThread() {
            const conv = active();
            renderJourney(conv && request(conv));
            if (!conv && draft) { renderDraft(); return; }
            if (!conv) { el("chatTitle").textContent = "Conversa"; return; }
            const peer = peerOf(conv);
            el("chatTitle").textContent = "Conversa com " + peer.name;
            el("chatPeerStatus").textContent = peer.sub;
            shell.setPeer("conversa", peer);

            const fragment = document.createDocumentFragment();
            if (!conv.mensagens.length) fragment.append(starter(peer.name));
            let lastDay = 0;
            for (const entry of conv.mensagens) {
                if (!lastDay || !sameDay(lastDay, entry.at)) {
                    lastDay = entry.at;
                    const divider = document.createElement("div");
                    divider.className = "chat-dia";
                    divider.textContent = sameDay(entry.at, Date.now()) ? "Hoje" : dayMonth.format(entry.at);
                    fragment.append(divider);
                }
                const line = document.createElement("div");
                line.className = "chat-line" + (entry.kind === "text" && onlyEmoji(entry.text) ? " so-emoji" : "");
                line.dataset.own = String(entry.author === role);
                line.dataset.kind = entry.kind;
                const text = document.createElement("span");
                text.textContent = entry.text;
                const time = document.createElement("time");
                time.className = "chat-hora";
                time.textContent = hour.format(entry.at);
                line.append(text, time);
                fragment.append(line);
            }
            log.replaceChildren(fragment);
            log.scrollTop = log.scrollHeight;

            const call = request(conv);
            const share = liveShare(conv);
            el("chatOnWay").hidden = !seller || !call;
            el("chatOnWay").disabled = replied(conv, call);
            el("chatShare").hidden = seller || !call || Boolean(share);
            el("chatShare").disabled = locating;
            el("chatShare").setAttribute("aria-busy", String(locating));
            el("chatStopShare").hidden = seller || !share;
            el("chatViewLocation").hidden = !seller || !share;
            if (!locating) {
                showLocationStatus(share
                    ? (seller ? peer.name + " compartilhou a localização deste chamado."
                        : "Localização compartilhada com o vendedor por até 10 minutos.")
                    : "");
            }
        }

        // Sugestões de primeira mensagem: preenchem o campo, nunca enviam sozinhas.
        const suggestions = ["Oi! Pode me atender?", "Você está passando aqui perto?", "Pode passar na minha rua?"];
        function starter(name) {
            const box = document.createElement("div");
            box.className = "chat-vazio";
            const title = document.createElement("b");
            title.textContent = seller ? "Nenhuma mensagem ainda" : "Escreva para " + name;
            box.append(title);
            if (!seller) {
                const hint = document.createElement("p");
                hint.textContent = "Escolha uma sugestão ou escreva a sua. Nada é enviado até você tocar em enviar.";
                const list = document.createElement("div");
                list.className = "chat-sugestoes";
                for (const text of suggestions) {
                    const button = document.createElement("button");
                    button.type = "button";
                    button.className = "pilula";
                    button.textContent = text;
                    button.addEventListener("click", () => { input.value = text; input.focus(); });
                    list.append(button);
                }
                box.append(hint, list);
            }
            return box;
        }
        function renderDraft() {
            const peer = { id: draft.vendor.id, name: draft.vendor.name, sub: "Vendedor",
                photo: draft.vendor.avatar || profiles.get(draft.vendor.id)?.photo || perfil.fallbackAvatar(draft.vendor.name), kind: "vendor" };
            el("chatTitle").textContent = "Conversa com " + peer.name;
            el("chatPeerStatus").textContent = peer.sub;
            shell.setPeer("conversa", peer);
            log.replaceChildren(starter(peer.name));
            for (const id of ["chatOnWay", "chatShare", "chatStopShare", "chatViewLocation"]) el(id).hidden = true;
            showLocationStatus("");
        }

        // Pinos dos clientes que compartilharam a localização com este vendedor.
        function renderPins() {
            if (!seller) return;
            ctx.updatePins(conversations.flatMap(conv => {
                const share = liveShare(conv);
                return share ? [{ id: "cliente-" + conv.id, name: conv.clientName, location: share.position, symbol: "#i-usuario" }] : [];
            }));
        }

        // ---------- ações ----------
        async function send(kind, text, requestId) {
            if (window.TCAssinaturaUi?.bloqueado()) { window.TCAssinaturaUi.aviso(); return; }
            let first = false;
            try {
                if (!active() && draft) {
                    const vendor = draft.vendor;
                    const created = await store.abrir({ id: vendor.id, name: vendor.name }, ctx.me, ctx.lastPosition?.());
                    draft = null;
                    activeId = created.id;
                    await refresh();
                    kind = "call";
                    first = true;
                }
                const conv = active();
                if (!conv) return null;
                const entry = await store.enviar(conv.id, role, kind, text, requestId);
                await refresh();
                if (first && ctx.demoVendorIds?.has(conv.vendorId)) {
                    // Vendedor de demonstração: responde sozinho para o histórico aparecer.
                    setTimeout(async () => {
                        try { await store.enviar(conv.id, "vendor", "on-way", "🛵 Tô chegando!", entry.id); await refresh(); } catch { /* conversa removida */ }
                    }, 2200);
                }
                return entry;
            } catch (error) {
                shell.toast(error.message, true);
                return null;
            }
        }

        // Cliente abre a conversa com o vendedor escolhido. Se já existe, reabre; senão, começa um rascunho vazio.
        async function compose(vendor) {
            if (seller || !vendor) return;
            const existing = conversations.find(item => item.vendorId === vendor.id);
            if (existing) { open(existing.id, true); return; }
            draft = { vendor };
            activeId = null;
            renderThread();
            shell.go("conversa");
            setTimeout(() => input.focus({ preventScroll: true }), 80);
        }

        async function share(value) {
            const conv = active();
            if (!conv || seller) return;
            await store.compartilhar(conv.id, value);
            await refresh();
        }

        listen(el("chatForm"), "submit", async event => {
            event.preventDefault();
            const value = input.value.trim();
            if (!value) return;
            input.value = "";
            await send("text", value);
        });
        for (const button of document.querySelectorAll("[data-chat-emoji]")) {
            listen(button, "click", () => send("text", button.dataset.chatEmoji));
        }
        listen(el("chatOnWay"), "click", async () => {
            const conv = active();
            const call = conv && request(conv);
            if (!seller || !call || replied(conv, call)) return;
            if (await send("on-way", "🛵 Tô chegando!", call.id)) shell.toast("Cliente avisado: tô chegando");
        });
        listen(el("chatJourneyAction"), "click", async () => {
            const conv = active();
            const call = conv && request(conv);
            const action = el("chatJourneyAction").dataset.action;
            if (journeyBusy || !call || !action) return;
            if (window.TCAssinaturaUi?.bloqueado()) { window.TCAssinaturaUi.aviso(); return; }
            journeyBusy = true;
            renderJourney(call);
            try {
                if (action === "request") {
                    if (store.solicitar) await store.solicitar({ id: conv.vendorId, name: conv.vendorName }, ctx.lastPosition?.());
                    else await store.enviar(conv.id, role, "call", "👋 Oi! Pode me atender?");
                    await refresh();
                } else {
                    const state = await store.atendimento(call.id, action, role);
                    if (!closed) journey = { id: call.id, state };
                }
            } catch (error) {
                if (!closed) shell.toast(error.message, true);
            } finally {
                journeyBusy = false;
                if (!closed) { renderThread(); void loadJourney(); }
            }
        });
        listen(el("chatShare"), "click", async () => {
            const conv = active();
            if (seller || !conv || locating || liveShare(conv)) return;
            locating = true;
            renderThread();
            showLocationStatus("Aguardando a localização…");
            try {
                const position = await ctx.readPosition();
                if (!closed) await share({ position, expiresAt: Date.now() + locationLifetime });
            } catch (error) {
                if (!closed) showLocationStatus(error.message);
            } finally {
                locating = false;
                if (!closed) renderThread();
            }
        });
        listen(el("chatStopShare"), "click", () => share(null));
        listen(el("chatViewLocation"), "click", () => {
            const conv = active();
            const live = conv && liveShare(conv);
            if (seller && live) { shell.go("mapa"); ctx.focusPin(live.position); }
        });
        listen(window, "pagehide", () => {
            if (seller) return;
            for (const conv of conversations) if (liveShare(conv)) store.compartilhar(conv.id, null);
        });

        const offView = shell.onView(view => {
            if (view !== "conversa") draft = null;
            if (view === "conversa" && !activeId && !draft) { shell.go(inbox, { replace: true }); return; }
            if (view === "conversa") markRead();
            if (view === "conversa") void loadJourney();
            if (view === inbox) renderInbox();
        });
        const offStore = store.watch(() => refresh());
        const offProfile = perfil.watch(() => refresh());
        // O compartilhamento expira sozinho: relê a tela e libera o pino/aviso.
        shareTimer = setInterval(() => {
            for (const conv of conversations) {
                if (conv.share && conv.share.expiresAt <= Date.now()) {
                    if (!seller) store.compartilhar(conv.id, null);
                    showLocationStatus("O compartilhamento de localização terminou.");
                }
            }
            renderThread();
            renderPins();
        }, 15_000);

        refresh();

        return {
            compose,
            open,
            disconnect() {
                closed = true;
                clearInterval(shareTimer);
                events.abort();
                offView();
                offStore();
                offProfile();
                if (!seller) for (const conv of conversations) if (liveShare(conv)) store.compartilhar(conv.id, null);
                input.value = "";
                draft = null;
                shell.setBadge(inbox, 0);
                shell.setPeer("conversa", null);
                listNode?.replaceChildren();
                log.replaceChildren();
                ctx.updatePins?.([]);
            },
        };
    }

    window.tachegandoChat = { connect };
})();
