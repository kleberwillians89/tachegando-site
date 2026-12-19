/* Sino de avisos da barra do topo. Na versão de teste os avisos são de exemplo, um conjunto por perfil;
 * a leitura fica salva no navegador. No app real virão do servidor (mesmo formato: id, ícone, título, texto, tempo, destino). */
(() => {
    const el = id => document.getElementById(id);
    const minute = 60_000;
    // go: tela aberta ao tocar no aviso.
    const samples = {
        consumer: [
            { id: "c1", tom: "success", icon: "i-bike", title: "Tapioca da Zefa começou a rota", text: "Está a poucos minutos de você. Veja no mapa.", ago: 4 * minute, go: "mapa" },
            { id: "c2", tom: "success", icon: "i-chat", title: "Açaí do Zé respondeu", text: "“Tô chegando!”", ago: 18 * minute, go: "conversas" },
            { id: "c3", tom: "warning", icon: "i-pino", title: "Ative a localização exata", text: "Assim mostramos quem está mais perto de você.", ago: 60 * minute, go: "perfil" },
        ],
        vendor: [
            { id: "v1", tom: "warning", icon: "i-sino", title: "Novo chamado de Cliente de Teste", text: "Pediu para você passar.", ago: 2 * minute, go: "chamados" },
            { id: "v2", tom: "info", icon: "i-foto", title: "Complete seu perfil", text: "Uma foto ajuda o cliente a reconhecer você no mapa.", ago: 180 * minute, go: "perfil" },
            { id: "v3", tom: "warning", icon: "i-pino", title: "Ative a localização exata", text: "Ela é usada para mostrar sua rota aos clientes.", ago: 26 * 60 * minute, go: "mapa" },
        ],
        admin: [
            { id: "a1", tom: "success", icon: "i-usuarios", title: "2 vendedores online agora", text: "Acompanhe a presença na Visão geral.", ago: 5 * minute, go: "inicio" },
            { id: "a2", tom: "warning", icon: "i-alerta", title: "Novo cadastro de vendedor", text: "Aguardando conferência dos dados.", ago: 40 * minute, go: "usuarios" },
            { id: "a3", tom: "danger", icon: "i-escudo", title: "Acesso suspenso", text: "Mensalidade em aberto.", ago: 25 * 60 * minute, go: "usuarios" },
        ],
    };

    // Cor do aviso não lido: verde = boa notícia, amarelo = precisa de você, tomate = urgente/problema, petróleo = informação.
    const prioridade = { danger: 4, warning: 3, success: 2, info: 1 };
    const tomDe = item => (prioridade[item.tom] ? item.tom : "info");
    const maisUrgente = lista => lista.reduce((a, item) => (prioridade[tomDe(item)] > prioridade[a] ? tomDe(item) : a), "info");

    function since(ms) {
        const minutes = Math.round(ms / minute);
        if (minutes < 1) return "agora";
        if (minutes < 60) return "há " + minutes + " min";
        if (minutes < 1440) return "há " + Math.round(minutes / 60) + " h";
        return "ontem";
    }

    // backend: avisos reais (conta de verdade); sem ele, valem os avisos de exemplo do perfil de teste.
    function start(role, backend, userId) {
        const shell = window.appShell;
        const key = backend ? "tc_avisos_extras_lidos_" + userId : "tc_avisos_lidos_" + role;
        const born = Date.now();
        // Avisos próprios do app (ex.: assinatura) chegam por "tc:avisos-extra" e vêm antes dos demais.
        let base = backend ? [] : (samples[role] ?? []).map(item => ({ ...item, at: born - item.ago }));
        let extra = [];
        let items = base;
        const events = new AbortController();
        const localRead = new Set();
        try {
            const stored = JSON.parse(localStorage.getItem(key) || "[]");
            if (Array.isArray(stored)) stored.forEach(id => localRead.add(id));
        } catch { /* O sino também funciona sem armazenamento local. */ }
        const serverRead = new Set();
        const isRead = item => localRead.has(item.id) || serverRead.has(item.id);
        const bell = () => {
            const unread = items.filter(item => !isRead(item));
            shell.setBell(unread.length, maisUrgente(unread));
        };
        let timer;
        async function load() {
            try {
                const list = await backend.listar();
                if (events.signal.aborted) return;
                base = list;
                items = [...extra, ...base];
                serverRead.clear();
                for (const item of list) if (item.read) serverRead.add(item.id);
                bell();
            } catch { /* tenta de novo no próximo ciclo */ }
        }
        const listen = (target, event, callback) => target.addEventListener(event, callback, { signal: events.signal });

        function row(item, wasUnread) {
            const li = document.createElement("li");
            const link = item.action?.href;
            const control = document.createElement(link ? "a" : "button");
            if (link) {
                control.href = link;
                control.target = "_blank";
                control.rel = "noopener noreferrer";
            } else {
                control.type = "button";
            }
            control.className = "aviso-linha";
            control.dataset.nova = String(wasUnread);
            control.dataset.tom = tomDe(item);
            const ico = document.createElement("span");
            ico.className = "aviso-ico";
            ico.append(shell.icon(item.icon));
            const text = document.createElement("span");
            text.className = "aviso-tx";
            const title = document.createElement("b");
            title.textContent = item.title;
            const body = document.createElement("small");
            body.textContent = item.text;
            text.append(title, body);
            if (item.action?.label) {
                const label = document.createElement("span");
                label.className = "aviso-acao";
                label.textContent = item.action.label;
                text.append(label);
            }
            const meta = document.createElement("span");
            meta.className = "aviso-meta";
            const time = document.createElement("time");
            time.textContent = since(Date.now() - item.at);
            meta.append(time);
            if (wasUnread) {
                const dot = document.createElement("span");
                dot.className = "aviso-ponto";
                dot.setAttribute("aria-label", "Não lido");
                meta.append(dot);
            }
            control.append(ico, text, meta);
            control.addEventListener("click", () => {
                shell.sheet.close("avisos");
                if (!link) shell.sheet.afterClose(item.action?.open ?? (() => shell.go(item.go)));
            });
            li.append(control);
            return li;
        }

        function empty() {
            const li = document.createElement("li");
            li.className = "vazio";
            const title = document.createElement("b");
            title.textContent = "Nenhum aviso por enquanto";
            const text = document.createElement("p");
            text.textContent = "Chamados, respostas e novidades da sua conta aparecem aqui.";
            li.append(title, text);
            return li;
        }
        async function open() {
            // Destaca o que ainda não foi lido; ao fechar, tudo conta como lido.
            if (backend) await load();
            el("avisosLista").replaceChildren(...(items.length ? items.map(item => row(item, !isRead(item))) : [empty()]));
            // No computador e no tablet os avisos abrem logo abaixo do sino, como popover; a posição vem do botão.
            const sino = el("topBell")?.getBoundingClientRect();
            const sheetEl = el("sheet");
            if (sino && sino.width) {
                sheetEl.style.setProperty("--pop-top", Math.round(sino.bottom + 10) + "px");
                sheetEl.style.setProperty("--pop-right", Math.max(12, Math.round(innerWidth - sino.right - 4)) + "px");
            }
            shell.sheet.open("avisos", "Avisos");
        }

        listen(el("topBell"), "click", open);
        listen(document, "app:sheetclose", event => {
            if (event.detail.pane !== "avisos") return;
            const fresh = backend ? base.filter(item => !isRead(item)).map(item => item.id) : [];
            for (const item of backend ? extra : items) localRead.add(item.id);
            for (const id of fresh) serverRead.add(id);
            try { localStorage.setItem(key, JSON.stringify([...localRead].slice(-100))); }
            catch { /* A leitura continua válida nesta sessão. */ }
            bell();
            if (fresh.length) backend.marcarLidos(fresh).catch(() => {});
        });
        listen(document, "tc:avisos-extra", event => {
            extra = event.detail ?? [];
            items = [...extra, ...base];
            bell();
        });
        bell();
        if (backend) {
            load();
            timer = setInterval(() => { if (document.visibilityState !== "hidden") load(); }, 20_000);
        }

        return () => {
            clearInterval(timer);
            events.abort();
            shell.sheet.close("avisos");
            shell.setBell(0);
        };
    }

    window.TCAvisos = { start };
})();
