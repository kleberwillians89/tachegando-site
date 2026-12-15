(() => {
    const el = id => document.getElementById(id);
    const roleNames = { vendor: "Vendedor", consumer: "Cliente", admin: "Super Admin", support: "Rede de Apoio" };
    const APOIO_ST = { pending: ["Em verificação", "", "i-relogio"], approved: ["Aprovada", "ok", "i-check"], rejected: ["Recusada", "erro", "i-alerta"] };
    const clock = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short" });

    // Texto curto para caber numa linha só: "Hoje, 15:04", "Ontem, 13:01" ou "12/12, 11:01".
    function quando(ts) {
        const hora = new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit" }).format(ts);
        const dia = d => new Date(d).setHours(0, 0, 0, 0), dias = Math.round((dia(Date.now()) - dia(ts)) / 86400000);
        if (dias <= 0) return "Hoje, " + hora;
        if (dias === 1) return "Ontem, " + hora;
        return new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit" }).format(ts) + ", " + hora;
    }
    function elapsed(start) {
        const seconds = Math.max(0, Math.floor((Date.now() - start) / 1000));
        if (seconds < 60) return seconds + " s";
        const minutes = Math.floor(seconds / 60);
        if (minutes < 60) return minutes + " min";
        const hours = Math.floor(minutes / 60);
        if (hours < 24) return hours + " h " + (minutes % 60) + " min";
        return Math.floor(hours / 24) + " d " + (hours % 24) + " h";
    }

    // backend: Super Admin real; sem ele, valem os perfis de teste do navegador.
    function connect(session, backend) {
        const api = backend ?? window.tachegandoTestApi;
        const shell = window.appShell;
        const token = session.access_token;
        const events = new AbortController();
        const form = el("accessForm");
        const body = el("adminProfiles");
        let selected;
        let viewing = null;
        let profiles = [];
        // Assinatura dos vendedores (só nos perfis de teste; nas contas reais a cobrança ainda não está ligada).
        let subs = {};
        // Filtros: um tipo (segmentado) + extras no botão "Filtros" (presença, situação e, na Rede de Apoio, status e área).
        let tipo = "all";
        const extra = { online: false, suspended: false, atraso: false, apoio: "", area: "" };
        let apoio = { lista: [], areas: [] };
        let query = "";
        let busy = false;
        let closed = false;
        let version = 0;
        const listen = (node, event, callback) => node.addEventListener(event, callback, { signal: events.signal });
        const status = (text = "", error = false) => {
            el("adminStatus").textContent = "";
            el("adminStatus").hidden = true;
            if (text) shell.toast(text, error);
        };

        // Status sempre com ícone + texto (nunca só cor).
        const tagIcons = { ok: "i-check", erro: "i-cadeado", alerta: "i-alerta", "": "i-relogio" };
        function tag(text, kind = "", iconId = tagIcons[kind]) {
            const node = document.createElement("span");
            node.className = "selo " + kind;
            node.append(shell.icon(iconId), text);
            return node;
        }
        function emptyState(title, text) {
            const box = document.createElement("div");
            box.className = "vazio";
            const ico = document.createElement("span");
            ico.className = "vazio-ico";
            ico.append(shell.icon("i-usuarios"));
            const strong = document.createElement("b");
            strong.textContent = title;
            const p = document.createElement("p");
            p.textContent = text;
            box.append(ico, strong, p);
            return box;
        }

        const A = window.TCAssinatura;
        const subLabels = {
            teste: ["Teste", ""], teste_acabando: ["Teste acabando", "alerta"], ativo: ["Assinante", "ok"], vencendo: ["Vence em breve", "alerta"],
            atrasado: ["Pagamento atrasado", "alerta"], ultimo_aviso: ["Último aviso", "erro"], bloqueado: ["Bloqueado por pagamento", "erro"], cancelado: ["Cancelado", "erro"],
        };
        function subTag(profile) {
            const info = subs[profile.id];
            if (!info) return null;
            const [label, kind] = subLabels[info.st.code];
            const days = (info.st.code === "teste" || info.st.code === "teste_acabando") ? " · " + info.st.dias + (info.st.dias === 1 ? " dia" : " dias") : "";
            return tag(label + days, kind, "i-cartao");
        }
        async function loadSubs(list) {
            const out = {};
            for (const item of list.filter(profile => profile.role === "vendor")) {
                const stored = await A.ler(item.id);
                const sub = stored ?? { trialEndsAt: Date.now() + A.TRIAL_DIAS * 86_400_000, paidUntil: 0, method: null, cancelAt: null, payments: [] };
                out[item.id] = { sub, st: A.estado(sub) };
            }
            return out;
        }
        async function extendTrial(profile) {
            const gateway = A.mock(profile.id);
            try { await gateway.estenderTeste(7); shell.toast("Teste de " + profile.name + " estendido em 7 dias."); refresh(); }
            catch (error) { shell.toast(error.message, true); }
            finally { gateway.dispose(); }
        }

        function closeForm() {
            selected = null;
            form.reset();
            shell.sheet.close("access");
        }
        listen(document, "app:sheetclose", event => { if (event.detail.pane === "user") viewing = null; });
        async function changeAccess(profile, suspended, reason = "") {
            if (busy) return;
            busy = true;
            form.setAttribute("aria-busy", "true");
            try {
                await api.setVendorAccess(token, profile.id, suspended, reason);
                if (closed) return;
                closeForm();
                status(suspended ? profile.name + " foi suspenso." : "Acesso de " + profile.name + " reativado.");
            } catch (error) {
                if (!closed) status(error.message, true);
            } finally {
                busy = false;
                form.setAttribute("aria-busy", "false");
                if (!closed) refresh();
            }
        }

        function apoioTag(profile) { const st = APOIO_ST[profile.apoio.status] ?? APOIO_ST.pending; return tag(st[0], st[1], st[2]); }
        function abrir(profile) { if (profile.role === "support") window.TCApoio?.abrirEmpresa?.(profile.id); else openUser(profile.id); }
        function apoioAcao(profile, longo) {
            const pend = profile.apoio.status === "pending";
            const b = document.createElement("button");
            b.type = "button";
            b.className = "btn sm " + (pend ? "brand" : "claro");
            b.textContent = pend ? (longo ? "Ver cadastro e decidir" : "Ver cadastro") : "Ver cadastro";
            b.setAttribute("aria-label", (pend ? "Ver cadastro e decidir: " : "Ver cadastro de ") + profile.apoio.company_name);
            listen(b, "click", () => abrir(profile));
            return b;
        }
        function cardApoio(profile) {
            const article = document.createElement("article");
            article.className = "cartao col";
            const row = document.createElement("button");
            row.type = "button";
            row.className = "produto-linha linha-clic";
            row.setAttribute("aria-label", "Ver cadastro de " + profile.apoio.company_name);
            listen(row, "click", () => abrir(profile));
            const badge = document.createElement("span");
            badge.className = "iniciais";
            badge.append(shell.icon("i-predio"));
            const text = document.createElement("div");
            text.className = "cartao-tx";
            const name = document.createElement("b"); name.textContent = profile.apoio.company_name;
            const mail = document.createElement("small"); mail.textContent = "Rede de Apoio · " + (profile.email || profile.name);
            text.append(name, mail);
            row.append(badge, text, shell.icon("i-seta"));
            const meta = document.createElement("div");
            meta.className = "usuario-meta";
            const areas = window.TCApoio?.nomeAreas?.(profile.apoio);
            meta.append(apoioTag(profile), ...(areas ? [tag(areas)] : []), tag([profile.apoio.city, profile.apoio.uf].filter(Boolean).join("/") || "Sem cidade", "", "i-pino"));
            article.append(row, meta);
            if (profile.apoio.status === "pending") { const acts = document.createElement("div"); acts.className = "cartao-acoes"; acts.append(apoioAcao(profile, true)); article.append(acts); }
            return article;
        }
        function card(profile) {
            if (profile.role === "support") return cardApoio(profile);
            const article = document.createElement("article");
            article.className = "cartao col";
            const row = document.createElement("button");
            row.type = "button";
            row.className = "produto-linha linha-clic";
            row.setAttribute("aria-label", "Ver detalhes de " + profile.name);
            row.dataset.detailId = profile.id;
            listen(row, "click", () => openUser(profile.id));
            const badge = document.createElement("span");
            badge.className = "iniciais";
            badge.dataset.online = String(Boolean(profile.onlineSince));
            const face = document.createElement("img");
            face.alt = "";
            face.src = shell.avatarFallback(profile.name, profile.role === "vendor" ? "vendor" : "user");
            badge.append(face);
            const text = document.createElement("div");
            text.className = "cartao-tx";
            const name = document.createElement("b");
            name.textContent = profile.name;
            const mail = document.createElement("small");
            mail.textContent = roleNames[profile.role] + " · " + profile.email;
            text.append(name, mail);
            row.append(badge, text);
            const meta = document.createElement("div");
            meta.className = "usuario-meta";
            meta.append(
                profile.onlineSince ? tag("Online " + elapsed(profile.onlineSince), "ok") : tag("Offline"),
                ...(profile.suspended ? [tag("Suspenso", "erro")] : []),
                profile.lastLogin ? tag(quando(profile.lastLogin), "", "i-relogio") : tag("Ainda não entrou")
            );
            const subChip = subTag(profile);
            if (subChip) meta.append(subChip);
            article.append(row, meta);
            if (profile.suspended && profile.reason) {
                const reason = document.createElement("small");
                reason.textContent = "Motivo: " + profile.reason;
                article.append(reason);
            }
            // O cartão todo abre os detalhes; "Suspender/Reativar acesso" fica no menu ⁝ (só vendedores).
            article.classList.add("cartao-clic");
            listen(article, "click", event => { if (!event.target.closest("button, a, .cartao-menu")) openUser(profile.id); });
            if (profile.role === "vendor") {
                const more = document.createElement("button");
                more.type = "button";
                more.className = "icone-btn cartao-mais";
                more.setAttribute("aria-label", "Mais ações de " + profile.name);
                more.setAttribute("aria-haspopup", "menu");
                more.setAttribute("aria-expanded", "false");
                more.innerHTML = '<span class="tres-pontos" aria-hidden="true"></span>';
                const menu = document.createElement("div");
                menu.className = "cartao-menu";
                menu.setAttribute("role", "menu");
                menu.hidden = true;
                const item = document.createElement("button");
                item.type = "button";
                item.setAttribute("role", "menuitem");
                item.className = profile.suspended ? "" : "perigo";
                item.textContent = profile.suspended ? "Reativar acesso" : "Suspender acesso";
                item.dataset.profileId = profile.id;
                item.disabled = busy;
                const fechar = () => { menu.hidden = true; more.setAttribute("aria-expanded", "false"); };
                listen(more, "click", () => { const abrir = menu.hidden; document.querySelectorAll(".cartao-menu").forEach(m => { m.hidden = true; }); menu.hidden = !abrir; more.setAttribute("aria-expanded", String(abrir)); });
                listen(document, "click", event => { if (!menu.hidden && !event.target.closest(".cartao-menu, .cartao-mais")) fechar(); });
                listen(item, "click", () => {
                    fechar();
                    if (profile.suspended) changeAccess(profile, false);
                    else {
                        selected = profile;
                        shell.sheet.open("access", "Suspender " + profile.name);
                    }
                });
                menu.append(item);
                article.append(more, menu);
            }
            return article;
        }

        const kindIcon = { entrada: "i-check", saida: "i-sair", suspensao: "i-cadeado", reativacao: "i-check" };
        function fact(label, value, iconId) {
            const row = document.createElement("div");
            row.className = "linha";
            const ico = document.createElement("span");
            ico.className = "linha-ico";
            ico.append(shell.icon(iconId));
            const name = document.createElement("span");
            name.className = "linha-tx";
            name.textContent = label;
            const val = document.createElement("span");
            val.className = "linha-valor";
            val.textContent = value;
            row.append(ico, name, val);
            return row;
        }
        // Dados que a pessoa preencheu no cadastro (nome, telefone, negócio...). Carrega uma vez por conta.
        const cadastros = new Map();
        function pintarCadastro(profile) {
            const box = el("userCadastro"), titulo = el("userCadTitulo");
            const mostrar = itens => {
                const lista = (itens ?? []).filter(([, valor]) => valor !== null && valor !== undefined && valor !== "");
                box.hidden = titulo.hidden = !lista.length;
                box.replaceChildren(...lista.map(([rotulo, valor]) => fact(rotulo, String(valor), "i-documento")));
            };
            if (cadastros.has(profile.id)) { mostrar(cadastros.get(profile.id)); return; }
            mostrar([]);
            if (typeof api.userDetail !== "function") return;
            api.userDetail(profile.id).then(itens => { cadastros.set(profile.id, itens ?? []); if (!closed && viewing === profile.id) mostrar(itens); }).catch(() => {});
        }
        function renderUser() {
            const profile = profiles.find(item => item.id === viewing);
            if (!profile) return;
            const top = el("userTop");
            const badge = document.createElement("span");
            badge.className = "iniciais";
            badge.dataset.online = String(Boolean(profile.onlineSince));
            const face = document.createElement("img");
            face.alt = "";
            face.src = shell.avatarFallback(profile.name, profile.role === "vendor" ? "vendor" : "user");
            badge.append(face);
            const name = document.createElement("b");
            name.textContent = profile.name;
            const mail = document.createElement("small");
            mail.textContent = roleNames[profile.role] + " · " + profile.email;
            const meta = document.createElement("div");
            meta.className = "usuario-meta";
            meta.append(
                profile.onlineSince ? tag("Conectado agora", "ok", "i-pino") : tag("Offline", "", "i-pino"),
                profile.suspended ? tag("Suspenso", "erro") : tag("Ativo", "ok"),
                ...(subTag(profile) ? [subTag(profile)] : [])
            );
            top.replaceChildren(badge, name, mail, meta);
            el("userFacts").replaceChildren(
                fact("Último login", profile.lastLogin ? clock.format(profile.lastLogin) : "Nunca", "i-relogio"),
                fact("Sessão atual", profile.onlineSince ? elapsed(profile.onlineSince) : "Sem sessão", "i-pino"),
                fact("Tipo de conta", roleNames[profile.role], "i-usuario"),
                ...(subs[profile.id] ? [fact("Assinatura", subLabels[subs[profile.id].st.code][0] + (subs[profile.id].st.venceEm ? " · vence em " + A.dia(subs[profile.id].st.venceEm) : ""), "i-cartao")] : []),
                ...(profile.suspended && profile.reason ? [fact("Motivo da suspensão", profile.reason, "i-alerta")] : [])
            );
            pintarCadastro(profile);
            const history = profile.history ?? [];
            el("userHistory").replaceChildren(...(history.length ? history.map(entry => {
                const item = document.createElement("li");
                item.dataset.tipo = entry.tipo;
                const ico = document.createElement("span");
                ico.className = "h-ico";
                ico.append(shell.icon(kindIcon[entry.tipo] ?? "i-relogio"));
                const text = document.createElement("div");
                const title = document.createElement("b");
                title.textContent = entry.text;
                const when = document.createElement("small");
                when.textContent = clock.format(entry.at);
                text.append(title, when);
                item.append(ico, text);
                return item;
            }) : [Object.assign(document.createElement("li"), { textContent: "Nenhuma atividade registrada ainda." })]));
            const actions = el("userActions");
            actions.replaceChildren();
            if (profile.role === "vendor") {
                const button = document.createElement("button");
                button.type = "button";
                button.className = "btn cheio " + (profile.suspended ? "ink" : "perigo");
                button.textContent = profile.suspended ? "Reativar acesso" : "Suspender acesso";
                listen(button, "click", () => {
                    if (profile.suspended) changeAccess(profile, false);
                    else { selected = profile; shell.sheet.open("access", "Suspender " + profile.name); }
                });
                actions.append(button);
                if (subs[profile.id]) {
                    const extend = document.createElement("button");
                    extend.type = "button";
                    extend.className = "btn cheio claro";
                    extend.textContent = "Estender teste (+7 dias)";
                    listen(extend, "click", () => extendTrial(profile));
                    actions.append(extend);
                }
            }
        }
        function openUser(id) {
            viewing = id;
            renderUser();
            shell.sheet.open("user", "Detalhes da conta");
        }

        function kpi(label, value, extra = "") {
            const box = document.createElement("div");
            box.className = "kpi " + extra;
            const small = document.createElement("small");
            small.textContent = label;
            const number = document.createElement("b");
            number.textContent = String(value);
            box.append(small, number);
            return box;
        }

        function subKpis() {
            const all = Object.values(subs).map(item => item.st.code);
            const paying = all.filter(code => ["ativo", "vencendo"].includes(code)).length;
            return [
                kpi("Assinantes", paying),
                kpi("Em teste", all.filter(code => code === "teste" || code === "teste_acabando").length),
                kpi("Em atraso", all.filter(code => ["atrasado", "ultimo_aviso", "bloqueado"].includes(code)).length),
            ];
        }
        function renderKpis() {
            const vendors = profiles.filter(item => item.role === "vendor");
            const online = profiles.filter(item => item.onlineSince);
            const suspended = profiles.filter(item => item.suspended);
            const onlineVendors = vendors.filter(item => item.onlineSince);
            const share = vendors.length ? Math.round(onlineVendors.length / vendors.length * 100) : 0;
            const live = kpi("Vendedores online agora", onlineVendors.length + " de " + vendors.length, "destaque");
            const bar = document.createElement("div");
            bar.className = "barra";
            bar.setAttribute("role", "img");
            bar.setAttribute("aria-label", share + "% dos vendedores online");
            const fill = document.createElement("i");
            fill.style.width = share + "%";
            bar.append(fill);
            live.append(bar);
            live.style.gridColumn = "1 / -1";
            el("adminKpis").replaceChildren(
                live,
                kpi("Conectados agora", online.length),
                kpi("Contas", profiles.length),
                kpi("Clientes", profiles.filter(item => item.role === "consumer").length),
                kpi("Suspensos", suspended.length),
                ...(Object.keys(subs).length ? subKpis() : [])
            );
            const pagantes = Object.values(subs).map(item => item.st.code).filter(code => ["ativo", "vencendo"].includes(code)).length;
            window.TCPainel?.definirAgora({
                vendOnline: onlineVendors.length, vendTotal: vendors.length, conectados: online.length, contas: profiles.length,
                clientes: profiles.filter(item => item.role === "consumer").length,
                assinantes: Object.keys(subs).length ? pagantes : null,
                teste: Object.values(subs).filter(item => ["teste", "teste_acabando"].includes(item.st.code)).length,
            });
            window.TCPainel?.definirPendencias({ suspensos: suspended.length, atraso: profiles.filter(item => subs[item.id]?.st.atraso || subs[item.id]?.st.bloqueado).length });
            const recent = profiles.filter(item => item.lastLogin).sort((a, b) => b.lastLogin - a.lastLogin).slice(0, 8);
            el("adminRecent").replaceChildren(...(recent.length ? recent.map(card)
                : [emptyState("Ninguém entrou ainda", "Os acessos aparecem aqui assim que alguém fizer login.")]));
        }

        // Computador: usuários em tabela (a mesma linha clicável abre o detalhe no painel lateral).
        const desk = () => document.documentElement.hasAttribute("data-desk");
        function th(text, cls = "") { const n = document.createElement("th"); n.scope = "col"; n.textContent = text; if (cls) n.className = cls; return n; }
        function td(...nodes) { const n = document.createElement("td"); n.append(...nodes); return n; }
        function rowApoio(profile) {
            const tr = document.createElement("tr");
            const quem = document.createElement("button");
            quem.type = "button";
            quem.className = "u-quem linha-clic";
            quem.setAttribute("aria-label", "Ver cadastro de " + profile.apoio.company_name);
            listen(quem, "click", () => abrir(profile));
            const face = document.createElement("span");
            face.className = "u-face-empresa";
            face.append(shell.icon("i-predio"));
            const texto = document.createElement("span");
            const nome = document.createElement("b"); nome.textContent = profile.apoio.company_name;
            const mail = document.createElement("small"); mail.textContent = [profile.apoio.responsible, profile.email].filter(Boolean).join(" · ");
            texto.append(nome, mail);
            quem.append(face, texto);
            const tipoTx = document.createElement("span");
            tipoTx.className = "u-tipo";
            const areas = window.TCApoio?.nomeAreas?.(profile.apoio);
            const onde = [areas, [profile.apoio.city, profile.apoio.uf].filter(Boolean).join("/")].filter(Boolean).join(" · ");
            tipoTx.append("Rede de Apoio", ...(onde ? [Object.assign(document.createElement("small"), { textContent: onde })] : []));
            const presenca = profile.onlineSince ? tag("Conectado há " + elapsed(profile.onlineSince), "ok", "i-pino") : tag("Offline", "", "i-pino");
            const login = document.createElement("span");
            login.className = "u-sub";
            login.textContent = profile.lastLogin ? clock.format(profile.lastLogin) : "Ainda não entrou";
            const acoes = document.createElement("div");
            acoes.className = "u-acoes";
            acoes.append(apoioAcao(profile, false));
            tr.append(td(quem), td(tipoTx), td(presenca), td(apoioTag(profile)), td(login), td(acoes));
            return tr;
        }
        function row(profile) {
            if (profile.role === "support") return rowApoio(profile);
            const tr = document.createElement("tr");
            const quem = document.createElement("button");
            quem.type = "button";
            quem.className = "u-quem linha-clic";
            quem.dataset.detailId = profile.id;
            quem.setAttribute("aria-label", "Ver detalhes de " + profile.name);
            listen(quem, "click", () => openUser(profile.id));
            const face = document.createElement("img");
            face.alt = "";
            face.src = shell.avatarFallback(profile.name, profile.role === "vendor" ? "vendor" : "user");
            const texto = document.createElement("span");
            const nome = document.createElement("b"); nome.textContent = profile.name;
            const mail = document.createElement("small"); mail.textContent = profile.email;
            texto.append(nome, mail);
            quem.append(face, texto);
            const presenca = profile.onlineSince ? tag("Conectado há " + elapsed(profile.onlineSince), "ok", "i-pino") : tag("Offline", "", "i-pino");
            const login = document.createElement("span");
            login.className = "u-sub";
            login.textContent = profile.lastLogin ? clock.format(profile.lastLogin) : "Ainda não entrou";
            const sit = [profile.suspended ? tag("Suspenso", "erro") : tag("Ativo", "ok")];
            const assin = subTag(profile);
            const acoes = document.createElement("div");
            acoes.className = "u-acoes";
            if (profile.role === "vendor") {
                const button = document.createElement("button");
                button.type = "button";
                button.className = "btn sm " + (profile.suspended ? "ink" : "perigo");
                button.textContent = profile.suspended ? "Reativar" : "Suspender";
                button.setAttribute("aria-label", (profile.suspended ? "Reativar acesso de " : "Suspender acesso de ") + profile.name);
                button.dataset.profileId = profile.id;
                button.disabled = busy;
                listen(button, "click", () => {
                    if (profile.suspended) changeAccess(profile, false);
                    else { selected = profile; shell.sheet.open("access", "Suspender " + profile.name); }
                });
                acoes.append(button);
            }
            tr.append(td(quem), td(roleNames[profile.role]), td(presenca), td(...sit, ...(assin ? [assin] : [])), td(login), td(acoes));
            return tr;
        }
        function tabela(rows) {
            const table = document.createElement("table");
            table.className = "tabela-usuarios";
            const head = document.createElement("thead");
            const tr = document.createElement("tr");
            tr.append(th("Usuário"), th("Tipo"), th("Presença"), th("Situação"), th("Último login"), th("", "u-acoes"));
            head.append(tr);
            const bodyEl = document.createElement("tbody");
            bodyEl.append(...rows.map(row));
            table.append(head, bodyEl);
            return table;
        }

        // Junta a lista de contas com a fila da Rede de Apoio: quem tem cadastro de empresa vira "Rede de Apoio".
        function todos() {
            const porId = new Map(apoio.lista.map(e => [e.id, e]));
            const lista = profiles.map(p => porId.has(p.id) ? { ...p, role: "support", apoio: porId.get(p.id) } : p);
            for (const e of apoio.lista) {
                if (!profiles.some(p => p.id === e.id)) lista.push({ id: e.id, name: e.responsible || e.company_name, email: e.email || "", role: "support", apoio: e, lastLogin: null });
            }
            return lista;
        }
        const atrasado = item => Boolean(subs[item.id]?.st.atraso || subs[item.id]?.st.bloqueado);
        function passaExtras(item) {
            if (extra.online && !item.onlineSince) return false;
            if (extra.suspended && !item.suspended) return false;
            if (extra.atraso && !atrasado(item)) return false;
            if (tipo === "support" && extra.apoio && item.apoio?.status !== extra.apoio) return false;
            if (tipo === "support" && extra.area && !(item.apoio?.areas ?? []).includes(extra.area)) return false;
            return true;
        }
        function busca(item) {
            const text = query.trim().toLowerCase();
            return !text || (item.name + " " + item.email + " " + (item.apoio?.company_name ?? "")).toLowerCase().includes(text);
        }
        function visible() {
            return todos().filter(item => busca(item) && (tipo === "all" || item.role === tipo) && passaExtras(item));
        }
        const TIPOS = [["all", "Todos"], ["vendor", "Vendedores"], ["consumer", "Clientes"], ["support", "Rede de Apoio"], ["admin", "Super Admin"]];
        function contaExtras() {
            return ["online", "suspended", "atraso"].filter(k => extra[k]).length + (tipo === "support" ? Number(Boolean(extra.apoio)) + Number(Boolean(extra.area)) : 0);
        }
        function renderTipos() {
            const base = todos().filter(item => busca(item) && passaExtras(item));
            const nodes = TIPOS.map(([k, nome]) => {
                const n = k === "all" ? base.length : base.filter(x => x.role === k).length;
                const b = document.createElement("button");
                b.type = "button";
                b.className = "u-tipo-btn";
                b.dataset.tipo = k;
                b.setAttribute("aria-pressed", String(tipo === k));
                const c = document.createElement("span"); c.className = "u-n"; c.textContent = String(n);
                b.append(nome, c);
                return b;
            });
            el("adminTipos").replaceChildren(...nodes);
        }
        const EXTRA_NOMES = { online: "Online agora", suspended: "Suspensos", atraso: "Assinatura em atraso" };
        function chip(texto, ligado, aoClicar) {
            const b = document.createElement("button");
            b.type = "button";
            b.className = "filtro";
            b.textContent = texto;
            b.setAttribute("aria-pressed", String(ligado));
            listen(b, "click", aoClicar);
            return b;
        }
        function grupoPop(titulo, chips) {
            const g = document.createElement("fieldset");
            g.className = "u-pop-grupo";
            const l = document.createElement("legend"); l.textContent = titulo;
            const wrap = document.createElement("div"); wrap.className = "u-pop-chips"; wrap.append(...chips);
            g.append(l, wrap);
            return g;
        }
        function renderPop() {
            const pop = el("adminFiltrosPop");
            const topo = document.createElement("div");
            topo.className = "u-pop-topo";
            const t = document.createElement("h3"); t.id = "adminFiltrosTitulo"; t.textContent = "Filtros";
            const fechar = document.createElement("button");
            fechar.type = "button"; fechar.className = "icone-btn"; fechar.setAttribute("aria-label", "Fechar filtros");
            fechar.append(shell.icon("i-fechar"));
            listen(fechar, "click", () => abrirPop(false));
            topo.append(t, fechar);
            const toggle = k => () => { extra[k] = !extra[k]; atualizar(); };
            const grupos = [
                grupoPop("Presença", [chip(EXTRA_NOMES.online, extra.online, toggle("online"))]),
                grupoPop("Situação", [chip(EXTRA_NOMES.suspended, extra.suspended, toggle("suspended")), chip(EXTRA_NOMES.atraso, extra.atraso, toggle("atraso"))]),
            ];
            if (tipo === "support") {
                grupos.push(grupoPop("Status do cadastro", Object.entries(APOIO_ST).map(([k, v]) => chip(v[0], extra.apoio === k, () => { extra.apoio = extra.apoio === k ? "" : k; atualizar(); }))));
                const areas = apoio.areas.filter(a => apoio.lista.some(e => (e.areas ?? []).includes(a.slug)));
                if (areas.length) grupos.push(grupoPop("Área de atuação", areas.map(a => chip(a.label, extra.area === a.slug, () => { extra.area = extra.area === a.slug ? "" : a.slug; atualizar(); }))));
            } else {
                const dica = document.createElement("p"); dica.className = "u-pop-dica";
                dica.textContent = "Escolha o tipo Rede de Apoio para filtrar por status do cadastro e área.";
                grupos.push(dica);
            }
            const pe = document.createElement("div");
            pe.className = "u-pop-pe";
            const limpar = document.createElement("button");
            limpar.type = "button"; limpar.className = "btn claro sm"; limpar.textContent = "Limpar filtros";
            limpar.disabled = !contaExtras();
            listen(limpar, "click", () => { limparExtras(); atualizar(); });
            const ver = document.createElement("button");
            ver.type = "button"; ver.className = "btn ink sm";
            const n = visible().length;
            ver.textContent = "Ver " + n + (n === 1 ? " resultado" : " resultados");
            listen(ver, "click", () => abrirPop(false));
            pe.append(limpar, ver);
            const fundo = document.createElement("div");
            fundo.className = "u-pop-fundo";
            listen(fundo, "click", () => abrirPop(false));
            const caixa = document.createElement("div");
            caixa.className = "u-pop-caixa";
            caixa.append(topo, ...grupos, pe);
            pop.replaceChildren(fundo, caixa);
        }
        function limparExtras() { Object.assign(extra, { online: false, suspended: false, atraso: false, apoio: "", area: "" }); }
        function renderAtivos() {
            const box = el("adminAtivos");
            const itens = [];
            for (const k of ["online", "suspended", "atraso"]) if (extra[k]) itens.push([EXTRA_NOMES[k], () => { extra[k] = false; }]);
            if (tipo === "support" && extra.apoio) itens.push([APOIO_ST[extra.apoio][0], () => { extra.apoio = ""; }]);
            if (tipo === "support" && extra.area) itens.push([apoio.areas.find(a => a.slug === extra.area)?.label ?? extra.area, () => { extra.area = ""; }]);
            box.hidden = !itens.length;
            box.replaceChildren(...itens.map(([nome, tirar]) => {
                const b = document.createElement("button");
                b.type = "button"; b.className = "u-ativo";
                b.setAttribute("aria-label", "Tirar filtro: " + nome);
                b.append(nome, shell.icon("i-fechar"));
                listen(b, "click", () => { tirar(); atualizar(); });
                return b;
            }), ...(itens.length > 1 ? [Object.assign(document.createElement("button"), { type: "button", className: "u-limpar", textContent: "Limpar tudo" })] : []));
            box.querySelector(".u-limpar")?.addEventListener("click", () => { limparExtras(); atualizar(); }, { signal: events.signal });
            const conta = contaExtras();
            el("adminFiltrosConta").hidden = !conta;
            el("adminFiltrosConta").textContent = String(conta);
            el("adminFiltrosBtn").setAttribute("aria-label", conta ? "Filtros, " + conta + (conta === 1 ? " ativo" : " ativos") : "Filtros");
        }
        function abrirPop(abrir) {
            const pop = el("adminFiltrosPop");
            if (abrir) renderPop();
            pop.hidden = !abrir;
            el("adminFiltrosBtn").setAttribute("aria-expanded", String(abrir));
            if (abrir) pop.querySelector(".u-pop-caixa button")?.focus({ preventScroll: true });
            else if (pop.contains(document.activeElement) || document.activeElement === document.body) el("adminFiltrosBtn").focus({ preventScroll: true });
        }
        function atualizar() {
            renderTipos();
            renderAtivos();
            if (!el("adminFiltrosPop").hidden) {
                const foco = document.activeElement?.textContent;
                renderPop();
                [...el("adminFiltrosPop").querySelectorAll("button")].find(b => b.textContent === foco)?.focus({ preventScroll: true });
            }
            renderList();
        }
        // Atalho da Visão geral ("Empresas em verificação"): abre Usuários já filtrado.
        window.TCUsuarios = { filtrar(novoTipo, novosExtras = {}) { tipo = novoTipo; limparExtras(); Object.assign(extra, novosExtras); atualizar(); } };
        function renderList() {
            const focusId = body.contains(document.activeElement) ? document.activeElement.dataset.profileId : null;
            const rows = visible();
            body.replaceChildren(...(rows.length ? (desk() ? [tabela(rows)] : rows.map(card))
                : [emptyState("Nenhum perfil encontrado", "Ajuste a busca ou o filtro.")]));
            if (focusId) {
                [...body.querySelectorAll("button[data-profile-id]")]
                    .find(button => button.dataset.profileId === focusId)?.focus({ preventScroll: true });
            }
        }
        async function refresh() {
            const request = ++version;
            try {
                const next = await api.listProfiles(token);
                if (!closed && request === version) {
                    if (!backend && A) subs = await loadSubs(next);
                if (closed || request !== version) return;
                profiles = next;
                    renderKpis();
                    renderTipos();
                    renderList();
                    if (viewing && shell.sheet.current === "user") renderUser();
                }
            } catch (error) {
                if (!closed && request === version) status(error.message, true);
            }
        }

        listen(form, "submit", event => {
            event.preventDefault();
            if (selected) changeAccess(selected, true, el("accessReason").value.trim());
        });
        listen(el("accessCancel"), "click", closeForm);
        listen(document, "tc:desk", () => { renderList(); });
        listen(el("adminSearch"), "input", event => { query = event.target.value; renderTipos(); renderList(); });
        listen(el("adminTipos"), "click", event => {
            const button = event.target.closest("[data-tipo]");
            if (!button) return;
            tipo = button.dataset.tipo;
            if (tipo !== "support") { extra.apoio = ""; extra.area = ""; }
            atualizar();
        });
        listen(el("adminFiltrosBtn"), "click", () => abrirPop(el("adminFiltrosPop").hidden));
        listen(document, "keydown", event => { if (event.key === "Escape" && !el("adminFiltrosPop").hidden) { event.stopPropagation(); abrirPop(false); } }, true);
        listen(document, "pointerdown", event => {
            if (el("adminFiltrosPop").hidden || !document.documentElement.hasAttribute("data-desk")) return;
            if (!event.target.closest(".u-mais")) abrirPop(false);
        });
        listen(document, "tc:apoio-lista", event => { apoio = event.detail; atualizar(); });
        // Busca no topo: no computador e no tablet o campo fica na barra; no celular, a lupa abre o campo no lugar do título.
        const barra = document.querySelector(".shell");
        const buscar = abrir => {
            barra.toggleAttribute("data-buscando", abrir);
            el("topBuscaAbrir").setAttribute("aria-expanded", String(abrir));
            if (abrir) el("adminSearch").focus();
            else { if (query) { query = ""; el("adminSearch").value = ""; renderTipos(); renderList(); } el("topBuscaAbrir").focus({ preventScroll: true }); }
        };
        listen(el("topBuscaAbrir"), "click", () => buscar(true));
        listen(el("topBuscaFechar"), "click", () => buscar(false));
        listen(el("adminSearch"), "keydown", event => { if (event.key === "Escape" && barra.hasAttribute("data-buscando")) buscar(false); });
        renderTipos();
        el("adminKpis").replaceChildren(...shell.skeleton("kpi", 4));
        if (document.documentElement.hasAttribute("data-desk")) {
            const tabela = document.createElement("div");
            tabela.className = "esq-tabela";
            tabela.append(...shell.skeleton("tabela", 4));
            body.replaceChildren(tabela);
        } else body.replaceChildren(...shell.skeleton("cartao", 3));
        el("adminRecent").replaceChildren(...shell.skeleton("cartao", 2));
        const interval = setInterval(refresh, 3_000);
        const unwatch = api.watchAccess(refresh);
        refresh();
        return () => {
            closed = true;
            viewing = null;
            shell.sheet.close("user");
            clearInterval(interval);
            unwatch();
            events.abort();
            body.replaceChildren();
            el("adminKpis").replaceChildren();
            el("adminRecent").replaceChildren();
            el("adminFiltrosPop").hidden = true;
            delete window.TCUsuarios;
            document.querySelector(".shell")?.removeAttribute("data-buscando");
            el("adminSearch").value = "";
            closeForm();
        };
    }

    window.tachegandoAdminUi = { connect };
})();
