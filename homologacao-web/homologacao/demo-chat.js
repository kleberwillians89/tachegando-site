(() => {
    const el = id => document.getElementById(id);
    const locationLifetime = 10 * 60_000;

    function connect(role, readPosition, updateCustomerPin, focusCustomerPin) {
        const seller = role === "vendor";
        const peerName = seller ? "Cliente de Teste" : "Pães do Bairro";
        const channel = new BroadcastChannel("tachegando-homologacao-conversa");
        const instance = crypto.randomUUID();
        const events = new AbortController();
        const messages = new Map();
        const panel = el("chatPanel");
        const log = el("chatMessages");
        const notice = el("chatNotice");
        const input = el("chatInput");
        let request = null;
        let location = null;
        let locationTimer;
        let locationStamp = 0;
        let locating = false;
        let closed = false;

        const listen = (target, event, callback) =>
            target.addEventListener(event, callback, { signal: events.signal });
        const send = (kind, payload = {}) => channel.postMessage({ kind, instance, role, ...payload });
        const ordered = () => [...messages.values()].sort((a, b) => a.at - b.at || a.id.localeCompare(b.id));
        const setNotice = text => {
            notice.textContent = text;
            notice.hidden = !text;
        };

        const shell = window.appShell;
        const inboxView = seller ? "chamados" : "conversa";
        let unread = 0;
        const clock = new Intl.DateTimeFormat("pt-BR", { timeStyle: "short" });
        const onlyEmoji = text => ["👋", "👍", "😊"].includes(text);

        function showChat(open, focus = false) {
            if (!open) return;
            shell.go("conversa");
            unread = 0;
            shell.setBadge(inboxView, 0);
            if (focus) setTimeout(() => input.focus(), 60);
        }
        function notify() {
            if (shell.view === "conversa") return;
            unread += 1;
            shell.setBadge(inboxView, unread);
        }
        const offView = shell.onView(view => {
            if (view === "conversa") { unread = 0; shell.setBadge(inboxView, 0); renderMessages(); }
            if (view === "chamados") renderCalls();
        });

        function renderCalls() {
            const list = el("callList");
            if (!seller || !list) return;
            if (!request) {
                const empty = document.createElement("div");
                empty.className = "vazio";
                const ico = document.createElement("span");
                ico.className = "vazio-ico";
                ico.append(shell.icon("i-sino"));
                const title = document.createElement("b");
                title.textContent = "Nenhum chamado por enquanto";
                const text = document.createElement("p");
                text.textContent = "Quando um cliente chamar, o pedido aparece aqui.";
                empty.append(ico, title, text);
                list.replaceChildren(empty);
                return;
            }
            const replied = [...messages.values()].some(entry => entry.kind === "on-way" && entry.requestId === request.id);
            const card = document.createElement("article");
            card.className = "cartao col";
            const row = document.createElement("div");
            row.className = "produto-linha";
            const avatar = document.createElement("span");
            avatar.className = "vend-avatar sm";
            avatar.append(shell.icon("i-usuario"));
            const body = document.createElement("div");
            body.className = "cartao-tx";
            const name = document.createElement("b");
            name.textContent = peerName;
            const detail = document.createElement("small");
            detail.textContent = "Chamou às " + clock.format(request.at) + (location ? " · compartilhando localização" : "");
            body.append(name, detail);
            const tag = document.createElement("span");
            tag.className = "selo " + (replied ? "ok" : "alerta");
            tag.append(shell.icon(replied ? "i-bike" : "i-sino"), replied ? "A caminho" : "Novo");
            row.append(avatar, body, tag);
            const actions = document.createElement("div");
            actions.className = "cartao-acoes";
            const open = document.createElement("button");
            open.type = "button";
            open.className = "btn claro sm";
            open.textContent = "Abrir conversa";
            open.addEventListener("click", () => showChat(true));
            actions.append(open);
            if (!replied) {
                const way = document.createElement("button");
                way.type = "button";
                way.className = "btn brand sm";
                way.textContent = "Tô chegando!";
                way.addEventListener("click", () => el("chatOnWay").click());
                actions.append(way);
            }
            card.append(row, actions);
            list.replaceChildren(card);
        }

        function renderActions() {
            const replied = request && [...messages.values()].some(entry =>
                entry.kind === "on-way" && entry.requestId === request.id);
            el("callVendor").hidden = seller;
            renderCalls();
            el("chatOnWay").hidden = !seller || !request;
            el("chatOnWay").disabled = Boolean(replied);
            el("chatShare").hidden = seller || !request || Boolean(location);
            el("chatShare").disabled = locating;
            el("chatShare").setAttribute("aria-busy", String(locating));
            el("chatStopShare").hidden = seller || !location;
            el("chatViewLocation").hidden = !seller || !location;
        }

        function showLocationStatus(text) {
            const status = el("chatLocationStatus");
            status.textContent = text;
            status.hidden = !text;
        }

        function setLocation(value) {
            clearTimeout(locationTimer);
            location = value;
            if (location) {
                locationTimer = setTimeout(() => {
                    if (seller) setLocation(null);
                    else shareLocation(null);
                    showLocationStatus("O compartilhamento de localização terminou.");
                }, Math.max(0, location.expiresAt - Date.now()));
            }
            if (seller) updateCustomerPin(location?.position ?? null);
            showLocationStatus(location
                ? (seller ? "O cliente compartilhou a localização deste chamado."
                    : "Localização compartilhada com o vendedor por até 10 minutos.")
                : "");
            renderActions();
        }

        function renderMessages() {
            const entries = ordered();
            const fragment = document.createDocumentFragment();
            if (!entries.length) {
                const empty = document.createElement("div");
                empty.className = "chat-vazio";
                const ico = document.createElement("span");
                ico.className = "vazio-ico";
                ico.append(shell.icon("i-chat"));
                const title = document.createElement("b");
                title.textContent = "Nenhuma conversa ainda";
                const text = document.createElement("p");
                text.textContent = seller ? "As mensagens dos clientes aparecem aqui."
                    : "Toque em Chamar no mapa para falar com o vendedor.";
                empty.append(ico, title, text);
                fragment.append(empty);
            }
            for (const entry of entries) {
                const line = document.createElement("div");
                line.className = "chat-line" + (entry.kind === "text" && onlyEmoji(entry.text) ? " so-emoji" : "");
                line.dataset.own = String(entry.author === role);
                line.dataset.kind = entry.kind;
                const text = document.createElement("span");
                text.textContent = entry.text;
                const hour = document.createElement("time");
                hour.className = "chat-hora";
                hour.textContent = clock.format(entry.at);
                line.append(text, hour);
                fragment.append(line);
            }
            log.replaceChildren(fragment);
            log.scrollTop = log.scrollHeight;
        }

        function acceptMessage(entry, author) {
            if (!entry || entry.author !== author || typeof entry.id !== "string" ||
                !Number.isFinite(entry.at) || typeof entry.text !== "string" ||
                !entry.text.trim() || entry.text.length > 280 || messages.has(entry.id)) return false;
            if (entry.kind === "call" && author !== "consumer") return false;
            if (entry.kind === "on-way" && (author !== "vendor" || typeof entry.requestId !== "string")) return false;
            if (!["call", "on-way", "text"].includes(entry.kind)) return false;

            messages.set(entry.id, entry);
            if (entry.kind === "call" && (!request || entry.at > request.at ||
                (entry.at === request.at && entry.id > request.id))) {
                request = entry;
                locationStamp = 0;
                locating = false;
                setLocation(null);
            }
            if (messages.size > 100) {
                const oldest = ordered().find(item => item.id !== request?.id);
                if (oldest) messages.delete(oldest.id);
            }
            return true;
        }

        function append(kind, text, requestId = undefined) {
            const entry = { id: crypto.randomUUID(), author: role, kind, text, at: Date.now(), requestId };
            if (!acceptMessage(entry, role)) return false;
            send("message", { entry });
            renderMessages();
            renderActions();
            return true;
        }

        function shareLocation(value) {
            if (seller || !request || closed) return;
            locationStamp = Math.max(Date.now(), locationStamp + 1);
            setLocation(value);
            send("location", { requestId: request.id, stamp: locationStamp, value });
        }

        function acceptLocation(data) {
            if (!seller || !request || data.requestId !== request.id ||
                !Number.isFinite(data.stamp) || data.stamp <= locationStamp) return;
            const { value } = data;
            if (value !== null) {
                const coordinates = value?.position;
                if (!Array.isArray(coordinates) || coordinates.length !== 2 ||
                    !coordinates.every(Number.isFinite) || Math.abs(coordinates[0]) > 90 ||
                    Math.abs(coordinates[1]) > 180 || !Number.isFinite(value.expiresAt) ||
                    value.expiresAt <= Date.now() || value.expiresAt > Date.now() + locationLifetime) return;
            }
            locationStamp = data.stamp;
            setLocation(value);
            if (value) setNotice("O cliente compartilhou a localização.");
            if (!value && notice.textContent === "O cliente compartilhou a localização.") setNotice("");
        }

        channel.onmessage = ({ data }) => {
            if (!data || data.instance === instance || data.role === role ||
                data.role !== (seller ? "consumer" : "vendor") ||
                (data.to && data.to !== instance)) return;

            if (data.kind === "hello") {
                send("history", {
                    to: data.instance, entries: ordered(),
                    position: seller || !location || !request ? null
                        : { requestId: request.id, stamp: locationStamp, value: location },
                });
            } else if (data.kind === "history" && Array.isArray(data.entries)) {
                for (const entry of data.entries) {
                    if (entry?.author === "vendor" || entry?.author === "consumer") acceptMessage(entry, entry.author);
                }
                renderMessages();
                renderActions();
                if (data.position) acceptLocation(data.position);
                if (seller && request && !el("chatOnWay").disabled && !notice.textContent) {
                    setNotice("Cliente de Teste chamou você.");
                }
            } else if (data.kind === "message" && acceptMessage(data.entry, data.role)) {
                renderMessages();
                renderActions();
                const entry = data.entry;
                if (entry.kind === "call") {
                    setNotice("Cliente de Teste chamou você.");
                    notify();
                    shell.toast("Novo chamado de " + peerName);
                } else if (entry.kind === "on-way" && entry.requestId === request?.id) {
                    setNotice("Pães do Bairro está indo até você. 🛵");
                    notify();
                } else if (shell.view !== "conversa") {
                    setNotice("Nova mensagem de " + peerName + ".");
                    notify();
                }
            } else if (data.kind === "location") {
                acceptLocation(data);
            }
        };

        el("chatTitle").textContent = "Conversa com " + peerName;
        el("chatPeerStatus").textContent = seller ? "Cliente" : "Vendedor";
        shell.setTitle("conversa", peerName, seller ? "Cliente" : "Vendedor");
        setNotice("");
        renderMessages();
        renderActions();
        listen(el("callVendor"), "click", () => {
            if (seller) return;
            append("call", "👋 Oi! Quero fazer um pedido.");
            showChat(true, true);
            shell.toast("Você chamou " + peerName + ".");
        });
        listen(el("chatForm"), "submit", event => {
            event.preventDefault();
            const value = input.value.trim();
            if (value && append("text", value)) input.value = "";
        });
        for (const button of document.querySelectorAll("[data-chat-emoji]")) {
            listen(button, "click", () => append("text", button.dataset.chatEmoji));
        }
        listen(el("chatOnWay"), "click", () => {
            if (!seller || !request || el("chatOnWay").disabled) return;
            append("on-way", "🛵 Tô chegando!", request.id);
            shell.toast("Cliente avisado: você está a caminho.");
        });
        listen(el("chatShare"), "click", async () => {
            if (seller || !request || locating || location) return;
            const current = request.id;
            locating = true;
            renderActions();
            showLocationStatus("Aguardando a localização…");
            try {
                const position = await readPosition();
                if (!closed && request?.id === current) {
                    shareLocation({ position, expiresAt: Date.now() + locationLifetime });
                }
            } catch (error) {
                if (!closed && request?.id === current) showLocationStatus(error.message);
            } finally {
                if (!closed && request?.id === current) {
                    locating = false;
                    renderActions();
                }
            }
        });
        listen(el("chatStopShare"), "click", () => shareLocation(null));
        listen(el("chatViewLocation"), "click", () => {
            if (seller && location) { shell.go("mapa"); focusCustomerPin(location.position); }
        });
        listen(window, "pagehide", () => {
            if (!seller && location) shareLocation(null);
        });
        send("hello");

        return () => {
            if (!seller && location) shareLocation(null);
            closed = true;
            clearTimeout(locationTimer);
            events.abort();
            channel.close();
            input.value = "";
            setLocation(null);
            setNotice("");
            offView();
            shell.setBadge(inboxView, 0);
        };
    }

    window.tachegandoChat = { connect };
})();
