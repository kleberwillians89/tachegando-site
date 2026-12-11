(() => {
    const el = id => document.getElementById(id);
    const roleNames = { vendor: "Vendedor", consumer: "Cliente", admin: "Super Admin" };
    const clock = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short" });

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
        let filter = "all";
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

        function card(profile) {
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
            row.append(badge, text, shell.icon("i-seta"));
            const meta = document.createElement("div");
            meta.className = "usuario-meta";
            meta.append(
                profile.onlineSince ? tag("Conectado há " + elapsed(profile.onlineSince), "ok", "i-pino") : tag("Offline", "", "i-pino"),
                profile.suspended ? tag("Suspenso", "erro") : tag("Ativo", "ok"),
                tag(profile.lastLogin ? "Último login " + clock.format(profile.lastLogin) : "Ainda não entrou")
            );
            const subChip = subTag(profile);
            if (subChip) meta.append(subChip);
            article.append(row, meta);
            if (profile.suspended && profile.reason) {
                const reason = document.createElement("small");
                reason.textContent = "Motivo: " + profile.reason;
                article.append(reason);
            }
            if (profile.role === "vendor") {
                const actions = document.createElement("div");
                actions.className = "cartao-acoes";
                const button = document.createElement("button");
                button.type = "button";
                button.className = "btn sm " + (profile.suspended ? "ink" : "perigo");
                button.textContent = profile.suspended ? "Reativar acesso" : "Suspender acesso";
                button.dataset.profileId = profile.id;
                button.disabled = busy;
                listen(button, "click", () => {
                    if (profile.suspended) changeAccess(profile, false);
                    else {
                        selected = profile;
                        shell.sheet.open("access", "Suspender " + profile.name);
                    }
                });
                actions.append(button);
                article.append(actions);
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
                kpi("Receita mensal", A.brl(paying * A.PRECO_CENTAVOS)),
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
                receita: A.brl(pagantes * A.PRECO_CENTAVOS),
            });
            window.TCPainel?.definirReceita?.(Object.keys(subs).length ? {
                preco: A.PRECO_CENTAVOS,
                porCodigo: Object.values(subs).reduce((o, i) => { o[i.st.code] = (o[i.st.code] || 0) + 1; return o; }, {}),
                lista: profiles.filter(p => subs[p.id]).map(p => { const st = subs[p.id].st, [rotulo, tom] = subLabels[st.code]; return { nome: p.name, rotulo, tom, quando: st.venceEm || null, atraso: Boolean(st.atraso) }; }),
            } : null);
            window.TCPainel?.definirPendencias({ suspensos: suspended.length, atraso: profiles.filter(item => subs[item.id]?.st.atraso || subs[item.id]?.st.bloqueado).length });
            const recent = profiles.filter(item => item.lastLogin).sort((a, b) => b.lastLogin - a.lastLogin).slice(0, 5);
            el("adminRecent").replaceChildren(...(recent.length ? recent.map(card)
                : [emptyState("Ninguém entrou ainda", "Os acessos aparecem aqui assim que alguém fizer login.")]));
        }

        // Computador: usuários em tabela (a mesma linha clicável abre o detalhe no painel lateral).
        const desk = () => document.documentElement.hasAttribute("data-desk");
        function th(text, cls = "") { const n = document.createElement("th"); n.scope = "col"; n.textContent = text; if (cls) n.className = cls; return n; }
        function td(...nodes) { const n = document.createElement("td"); n.append(...nodes); return n; }
        function row(profile) {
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

        function visible() {
            const text = query.trim().toLowerCase();
            return profiles.filter(item => {
                if (text && !(item.name + " " + item.email).toLowerCase().includes(text)) return false;
                if (filter === "vendor" || filter === "consumer") return item.role === filter;
                if (filter === "online") return Boolean(item.onlineSince);
                if (filter === "suspended") return item.suspended;
                if (filter === "atraso") return Boolean(subs[item.id]?.st.atraso || subs[item.id]?.st.bloqueado);
                return true;
            });
        }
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
        listen(el("adminSearch"), "input", event => { query = event.target.value; renderList(); });
        listen(el("adminFilters"), "click", event => {
            const button = event.target.closest("[data-filter]");
            if (!button) return;
            filter = button.dataset.filter;
            for (const node of el("adminFilters").children) node.setAttribute("aria-pressed", String(node === button));
            renderList();
        });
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
            closeForm();
        };
    }

    window.tachegandoAdminUi = { connect };
})();
