/*
 * Super Admin › Notificações (push): números, histórico de envios de todos os admins e "Nova notificação".
 * Também liga o menu do topo no celular (Uso da rede e Notificações) e passa o avatar para perto do sino.
 * Perfis de teste: dados de exemplo, envio guardado só no navegador. Conta real: RPC app_admin_push_* (backend.push).
 */
(() => {
    const el = id => document.getElementById(id);
    const NS = "http://www.w3.org/2000/svg";
    const h = (tag, cls = "", text = "") => { const n = document.createElement(tag); if (cls) n.className = cls; if (text) n.textContent = text; return n; };
    const LIMITE_DIA = 4, MAX_TITULO = 45, MAX_TEXTO = 120;
    const PUBLICOS = [["todos", "Todos"], ["vendor", "Vendedores"], ["consumer", "Clientes"], ["support", "Rede de Apoio"]];
    const NOME_PUBLICO = { todos: "Todos", vendor: "Vendedores", consumer: "Clientes", support: "Rede de Apoio" };
    const PERIODOS = [[7, "7 dias"], [30, "30 dias"], [90, "90 dias"], [0, "Tudo"]];
    const num = n => Number(n || 0).toLocaleString("pt-BR");
    const pct = n => Math.round(Number(n || 0)) + "%";
    // singular quando for exatamente 1: pl(1, "pessoa", "pessoas") → "pessoa"
    const pl = (n, um, varios) => Number(n || 0) === 1 ? um : varios;
    const QUEM_PLURAL = { todos: ["pessoa", "pessoas"], vendor: ["vendedor", "vendedores"], consumer: ["cliente", "clientes"], support: ["empresa da Rede de Apoio", "empresas da Rede de Apoio"] };

    let ligado = false, api = null, sessao = null, quem = {}, periodo = 30, dados = null, historico = [], erro = "", carregando = false;
    let off = [];
    let emExemplo = false;

    // ---------- dados de exemplo ----------
    const CHAVE_DEMO = "tc_notif_demo_envios";
    const CHAVE_OFF = "tc_notif_demo_off";
    function demoOff() { try { return JSON.parse(localStorage.getItem(CHAVE_OFF) || "[]"); } catch { return []; } }
    function lerDemo() { try { return JSON.parse(localStorage.getItem(CHAVE_DEMO) || "[]"); } catch { return []; } }
    function exemploVisao(dias) {
        const f = dias === 0 ? 4 : dias / 30;
        const serie = Array.from({ length: Math.min(dias || 90, 30) }, (_, i) => {
            const base = 70 + ((i * 37) % 60) + (i % 7 === 5 ? 40 : 0);
            return { dia: i, enviadas: base, abertas: Math.round(base * (0.32 + ((i * 13) % 12) / 100)) };
        });
        return {
            contas: { total: 640, push: 412 }, enviadas: Math.round(3214 * f), enviadasAnt: Math.round(2870 * f), abertas: Math.round(1221 * f), desligaram: Math.max(1, Math.round(9 * f)), desligaramPct: 1.4,
            porTipo: [["Vendedores", 81], ["Clientes", 58], ["Rede de Apoio", 70]], plataformas: [["Android", 71], ["iPhone", 18], ["Computador", 11]],
            convite: { aceitaram: 72, agoraNao: 21, recusaram: 7 }, serie,
            alcance: { todos: { push: 412, sino: 640 }, vendor: { push: 268, sino: 331 }, consumer: { push: 120, sino: 281 }, support: { push: 24, sino: 28 } },
            cenarios: [
                ["V1", "Novo chamado", "Vendedor", "Na hora", 1204, 71, "82% responderam em 5 min", true],
                ["C2", "Vendedor a caminho", "Cliente", "Na hora", 640, 64, "—", true],
                ["C5", "Vendedor que você chamou saiu", "Cliente", "Na hora · máx. 2/dia", 512, 27, "11% chamaram em 24 h", true],
                ["LV2", "Cadastro sem produto", "Vendedor", "24 h e 72 h", 46, 41, "38% cadastraram produto", true],
                ["LV3", "Nunca ficou ao vivo", "Vendedor", "1, 3 e 7 dias", 52, 35, "21% ficaram ao vivo", true],
                ["LC2", "Viu vendedor e não chamou", "Cliente", "3 dias", 120, 22, "9% chamaram", true],
                ["LV5", "Sumiu do mapa", "Vendedor", "7 e 14 dias", 33, 30, "15% voltaram", false],
            ].map(([id, nome, para, quando, enviadas, abertas, resultado, ligado]) => ({ id, nome, para, quando, enviadas, abertas, resultado, ligado: ligado && !demoOff().includes(id) })),
        };
    }
    function exemploHistorico() {
        const fixos = [
            { quando: new Date(Date.now() - 4 * 3600e3).toISOString(), quem: "Super Admin", para: "vendor", titulo: "Feriado com sol: dia de vender!", texto: "Os clientes estão na rua. Fique ao vivo e apareça para quem está perto.", alcancados: 268, entregues: 259, abertas: 41 },
            { quando: "2026-12-16T15:30:00-03:00", quem: "Rafael", para: "todos", titulo: "Novidade: Pix direto no app", texto: "Agora o vendedor mostra a chave Pix na conversa.", alcancados: 412, entregues: 398, abertas: 33 },
            { quando: "2026-12-12T09:15:00-03:00", quem: "Super Admin", para: "consumer", titulo: "Tem vendedor perto de você", texto: "Abra o mapa e veja quem está passando agora.", alcancados: 144, entregues: 139, abertas: 29 },
        ];
        return [...lerDemo(), ...fixos];
    }
    const exemploApi = {
        overview: async dias => exemploVisao(dias),
        history: async () => exemploHistorico(),
        send: async ({ title, text, audience, go }) => {
            const hoje = new Date().toDateString();
            if (exemploHistorico().filter(e => new Date(e.quando).toDateString() === hoje).length >= LIMITE_DIA) throw new Error("limite");
            const a = exemploVisao(30).alcance[audience] ?? exemploVisao(30).alcance.todos;
            const novo = { quando: new Date().toISOString(), quem: quem.nome || "Super Admin", para: audience, titulo: title, texto: text, alcancados: a.push, entregues: a.push, abertas: 0, go };
            try { localStorage.setItem(CHAVE_DEMO, JSON.stringify([novo, ...lerDemo()].slice(0, 20))); } catch { /* ok */ }
            return { ok: true, alcancados: a.push };
        },
    };

    // ---------- gráfico ----------
    function grafico(serie) {
        const W = 640, H = 150, pad = 22;
        const max = Math.max(1, ...serie.map(p => p.enviadas));
        const svg = document.createElementNS(NS, "svg");
        svg.setAttribute("viewBox", `0 0 ${W} ${H}`); svg.setAttribute("preserveAspectRatio", "none"); svg.setAttribute("class", "notif-graf"); svg.setAttribute("role", "img");
        svg.setAttribute("aria-label", "Notificações enviadas e abertas por dia");
        const w = (W - pad) / serie.length;
        serie.forEach((p, i) => {
            const alt = v => Math.max(2, (v / max) * (H - pad));
            for (const [v, cls, dx] of [[p.enviadas, "notif-b1", 0], [p.abertas, "notif-b2", 0]]) {
                const r = document.createElementNS(NS, "rect");
                r.setAttribute("x", String(pad + i * w + 1)); r.setAttribute("width", String(Math.max(2, w - 3)));
                r.setAttribute("y", String(H - 14 - alt(v))); r.setAttribute("height", String(alt(v))); r.setAttribute("rx", "2"); r.setAttribute("class", cls);
                svg.append(r);
            }
        });
        return svg;
    }

    // ---------- tela ----------
    const quando = iso => {
        const d = new Date(iso), hoje = new Date();
        const hora = d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
        if (d.toDateString() === hoje.toDateString()) return "Hoje, " + hora;
        return d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" }) + ", " + hora;
    };
    const usadosHoje = () => historico.filter(e => new Date(e.quando).toDateString() === new Date().toDateString()).length;

    function cartao(titulo, sub) {
        const c = h("section", "graf-card notif-card-p");
        const cab = h("header", "notif-cab"); cab.append(h("h3", "", titulo)); if (sub) cab.append(h("p", "", sub));
        c.append(cab); return c;
    }
    function kpi(rotulo, valor, nota) { const k = h("div", "kpi"); k.append(h("span", "kpi-r", rotulo), h("b", "kpi-v", valor), h("small", "kpi-n", nota || "")); return k; }

    function desenhar() {
        const raiz = el("painelNotif");
        if (!ligado || !raiz) return;
        raiz.replaceChildren();
        const desk = !mobile();
        sincronizarCabecalho();
        const topo = h("div", "notif-topo");
        const grupo = h("div", "periodo"); grupo.setAttribute("role", "group"); grupo.setAttribute("aria-label", "Período");
        for (const [d, nome] of PERIODOS) {
            const b = h("button", "", nome); b.type = "button"; b.setAttribute("aria-pressed", String(d === periodo));
            b.addEventListener("click", () => { periodo = d; carregar(); });
            grupo.append(b);
        }
        const novo = h("button", "btn brand sm notif-novo", "Nova notificação"); novo.type = "button";
        novo.addEventListener("click", abrirEnvio);
        topo.append(grupo, novo);
        if (emExemplo) topo.append(Object.assign(h("span", "chip-exemplo", "Dados de exemplo")));
        if (!desk) raiz.append(topo);
        if (carregando && !dados) { raiz.append(h("p", "notif-msg", "Carregando…")); return; }
        if (erro && !dados) { const c = cartao("Ainda não dá para mostrar", ""); c.append(h("p", "notif-msg", erro)); raiz.append(c); return; }
        if (!dados) return;
        const d = dados;
        if (desk) { desenharDesk(raiz, d); return; }
        const delta = d.enviadasAnt ? Math.round((d.enviadas / d.enviadasAnt - 1) * 100) : null;
        const kp = h("div", "kpis notif-kpis");
        kp.append(
            kpi("Com push ligado", pct(d.contas.total ? (d.contas.push / d.contas.total) * 100 : 0), `${num(d.contas.push)} de ${num(d.contas.total)} ${pl(d.contas.total, "conta", "contas")}`),
            kpi("Enviadas", num(d.enviadas), delta === null ? "" : `${delta >= 0 ? "+" : ""}${delta}% vs período anterior`),
            kpi("Abertas", pct(d.enviadas ? (d.abertas / d.enviadas) * 100 : 0), `${num(d.abertas)} toques`),
            kpi("Desligaram", num(d.desligaram), d.desligaramPct ? `${String(d.desligaramPct).replace(".", ",")}% de quem tinha` : ""));
        raiz.append(kp);

        const g = cartao("Enviadas e abertas", "Por dia, todos os avisos");
        const leg = h("div", "notif-leg"); leg.innerHTML = '<span><i class="notif-b1"></i>Enviadas</span><span><i class="notif-b2"></i>Abertas</span>';
        g.append(leg, grafico(d.serie)); raiz.append(g);

        const tipos = cartao("Push ligado por tipo", "Quem aceitou receber");
        for (const [nome, v] of d.porTipo) {
            const l = h("div", "notif-barra"); l.append(h("span", "", nome), Object.assign(h("i", ""), {}), h("b", "", pct(v)));
            l.querySelector("i").style.setProperty("--v", Math.min(100, v) + "%");
            tipos.append(l);
        }
        if (d.plataformas) tipos.append(h("p", "notif-nota", d.plataformas.map(([n, v]) => `${pct(v)} ${n}`).join(" · ")));
        if (d.convite) tipos.append(h("p", "notif-nota", `Convite no fim do cadastro: ${pct(d.convite.aceitaram)} aceitaram, ${pct(d.convite.agoraNao)} “Agora não”, ${pct(d.convite.recusaram)} recusaram no aparelho.`));
        raiz.append(tipos);

        const env = cartao("Enviadas pelos admins", "Histórico de todos os Super Admins. Não pode ser apagado.");
        env.append(h("p", "notif-contador", `Hoje: ${usadosHoje()} de ${LIMITE_DIA} envios`));
        const lista = h("ul", "notif-lista");
        for (const e of historico.slice(0, 8)) {
            const li = h("li", "");
            li.append(h("span", "notif-quando", `${quando(e.quando)} · ${e.quem} · ${NOME_PUBLICO[e.para] ?? e.para}`), h("b", "", e.titulo), h("span", "notif-txt", e.texto),
                h("small", "", `${num(e.alcancados)} ${pl(e.alcancados, "alcançado", "alcançados")}${e.abertas ? ` · ${pct(e.abertas)} abriram` : ""}`));
            lista.append(li);
        }
        if (!historico.length) lista.append(h("li", "notif-vazio", "Nenhum envio ainda."));
        env.append(lista); raiz.append(env);

        if (d.cenarios?.length) {
            const c = cartao("Por cenário", "Abertura e resultado de cada aviso automático");
            const tb = h("div", "notif-tabela"); tb.setAttribute("role", "table");
            for (const x of d.cenarios) {
                const l = h("div", "notif-linha"); l.setAttribute("role", "row");
                l.append(h("b", "", `${x.id} · ${x.nome}`), h("span", "", `${x.para} · ${x.quando}`), h("span", "", `${num(x.enviadas)} enviadas · ${pct(x.abertas)} abertas`), h("small", "", x.resultado && x.resultado !== "—" ? x.resultado : ""));
                tb.append(l);
            }
            c.append(tb); raiz.append(c);
        }
    }

    // ---------- computador: igual ao board (faixa de números, gráfico ao lado do push, tabelas) ----------
    const NOME_PERIODO = { 7: "Últimos 7 dias", 30: "Últimos 30 dias", 90: "Últimos 90 dias", 0: "Todo o período" };
    const COR_TIPO = ["var(--c-brand)", "var(--c-ink-fill)", "var(--c-accent)"];
    function th(...cols) { const tr = h("tr"); for (const c of cols) tr.append(h("th", "", c)); const t = h("thead"); t.append(tr); return t; }
    function td(...filhos) { const c = h("td"); c.append(...filhos); return c; }
    function chipTxt(txt, peq) { return h("span", "notif-chip" + (peq ? " peq" : ""), txt); }
    function graficoDesk(serie, dia) {
        const max = Math.max(1, ...serie.map(p => p.enviadas));
        const wrap = h("div", "graf notif-graf-d");
        const g = h("div", "notif-barras"); g.style.setProperty("--n", String(serie.length));
        g.setAttribute("role", "img"); g.setAttribute("aria-label", "Notificações enviadas e abertas por dia");
        const dica = h("div", "graf-dica"); dica.hidden = true;
        const mostra = i => {
            const p = serie[i], x = ((i + 0.5) / serie.length) * 100;
            dica.replaceChildren(h("b", "", dia(i)));
            for (const [cor, nome, v] of [["var(--c-border)", "Enviadas", num(p.enviadas)], ["var(--c-brand)", "Abertas", `${num(p.abertas)} (${pct(p.enviadas ? (p.abertas / p.enviadas) * 100 : 0)})`]]) {
                const r = h("span"); const sw = h("i"); sw.style.background = cor; r.append(sw, document.createTextNode(nome + ": "), h("strong", "", v)); dica.append(r);
            }
            dica.hidden = false; dica.style.left = x + "%"; dica.classList.toggle("a-esquerda", x > 60);
            [...g.children].forEach((c, k) => c.classList.toggle("sel", k === i));
        };
        const some = () => { dica.hidden = true; [...g.children].forEach(c => c.classList.remove("sel")); };
        serie.forEach((p, i) => {
            const b = h("span", "notif-bar"); b.style.height = Math.max(4, Math.round((p.enviadas / max) * 180)) + "px";
            b.tabIndex = 0; b.setAttribute("aria-label", `${dia(i)}: ${num(p.enviadas)} enviadas, ${num(p.abertas)} abertas`);
            const a = h("span", "notif-bar-a"); a.style.height = Math.round((p.abertas / (p.enviadas || 1)) * 100) + "%";
            b.append(a);
            b.addEventListener("pointerenter", () => mostra(i)); b.addEventListener("focus", () => mostra(i)); b.addEventListener("blur", some);
            g.append(b);
        });
        g.addEventListener("pointerleave", some);
        wrap.append(g, dica);
        return wrap;
    }
    const diaCurto = d => d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });
    function desenharDesk(raiz, d) {
        const delta = d.enviadasAnt ? Math.round((d.enviadas / d.enviadasAnt - 1) * 100) : null;
        const faixa = h("section", "graf-card notif-faixa");
        faixa.append(h("b", "notif-faixa-t", NOME_PERIODO[periodo] ?? "Período"));
        for (const [r, v, n, ok] of [
            ["Com push ligado", pct(d.contas.total ? (d.contas.push / d.contas.total) * 100 : 0), `${num(d.contas.push)} de ${num(d.contas.total)} ${pl(d.contas.total, "conta", "contas")}`],
            ["Enviadas", num(d.enviadas), delta === null ? "" : `${delta >= 0 ? "+" : ""}${delta}% vs ${periodo ? periodo + " dias antes" : "antes"}`, delta > 0],
            ["Abertas", pct(d.enviadas ? (d.abertas / d.enviadas) * 100 : 0), `${num(d.abertas)} toques`],
            ["Desligaram", num(d.desligaram), d.desligaramPct ? `${String(d.desligaramPct).replace(".", ",")}% de quem tinha` : ""],
        ]) {
            const c = h("div", "notif-faixa-c"); const nota = h("span", "notif-faixa-n" + (ok ? " bom" : ""), n);
            c.append(h("span", "notif-faixa-r", r), h("b", "notif-faixa-v", v), nota); faixa.append(c);
        }
        raiz.append(faixa);

        const duas = h("div", "notif-duas");
        const g = h("section", "graf-card notif-card-p");
        const cab = h("header", "notif-cab"); cab.append(h("h3", "", "Enviadas e abertas"), h("p", "", "Por dia, todos os avisos")); g.append(cab);
        const leg = h("div", "notif-leg"); leg.innerHTML = '<span><i class="notif-lg1"></i>Enviadas</span><span><i class="notif-lg2"></i>Abertas</span>'; g.append(leg);
        const hoje = new Date(), n = d.serie.length, dia = i => { const x = new Date(hoje); x.setDate(x.getDate() - (n - 1 - i)); return diaCurto(x); };
        g.append(graficoDesk(d.serie, dia));
        const eixo = h("div", "notif-eixo"); eixo.append(h("span", "", dia(0)), h("span", "", dia(Math.floor((n - 1) / 2))), h("span", "", dia(n - 1))); g.append(eixo);

        const p = h("section", "graf-card notif-card-p");
        p.append(h("h3", "notif-tit", "Push ligado"));
        d.porTipo.forEach(([nome, v], i) => {
            const l = h("div", "notif-pbarra"); const t = h("span", "notif-pbarra-t"); t.append(h("span", "", nome), h("span", "", pct(v)));
            const trilho = h("span", "notif-trilho"); const f = h("span", "notif-trilho-f"); f.style.width = Math.min(100, v) + "%"; f.style.background = COR_TIPO[i % COR_TIPO.length];
            trilho.append(f); l.append(t, trilho); p.append(l);
        });
        if (d.plataformas) {
            const pl = h("div", "notif-plat");
            for (const [nome, v] of d.plataformas) { const c = h("div"); c.append(h("b", "notif-faixa-v", pct(v)), h("span", "", nome)); pl.append(c); }
            p.append(pl);
        }
        if (d.convite) p.append(h("p", "notif-nota", `Convite no fim do cadastro: ${pct(d.convite.aceitaram)} aceitaram, ${pct(d.convite.agoraNao)} “Agora não”, ${pct(d.convite.recusaram)} recusaram no aparelho.`));
        duas.append(g, p); raiz.append(duas);

        if (d.cenarios?.length) {
            const c = h("section", "graf-card notif-tab-card");
            const cb = h("header", "notif-tab-cab"); cb.append(h("h3", "", "Por cenário"), h("span", "", "Resultado = fez a ação esperada até 72 h depois do aviso")); c.append(cb);
            const t = h("table", "notif-tab"); t.append(th("Aviso", "Para", "Quando", "Enviadas", "Abertas", "Resultado", "Ligado"));
            const tb = h("tbody");
            for (const x of d.cenarios) {
                const nome = h("span", "notif-aviso"); nome.append(chipTxt(x.id, true), h("b", "", x.nome));
                const sw = h("input"); sw.type = "checkbox"; sw.setAttribute("role", "switch"); sw.checked = x.ligado; sw.setAttribute("aria-label", x.nome); sw.disabled = !emExemplo && !api?.rule;
                sw.addEventListener("change", async () => {
                    if (emExemplo) {
                        const off = new Set(demoOff()); sw.checked ? off.delete(x.id) : off.add(x.id);
                        try { localStorage.setItem(CHAVE_OFF, JSON.stringify([...off])); } catch { /* ok */ }
                        return;
                    }
                    const quer = sw.checked;
                    const ok = await window.appShell.confirm({ title: quer ? "Ligar este aviso?" : "Pausar este aviso?", text: quer ? `“${x.nome}” volta a ser enviado.` : `“${x.nome}” deixa de ser enviado até você ligar de novo.`, ok: quer ? "Ligar" : "Pausar" });
                    if (!ok) { sw.checked = !quer; return; }
                    try { await api.rule(x.id, quer); x.ligado = quer; window.appShell.toast(quer ? "Aviso ligado." : "Aviso pausado."); }
                    catch { sw.checked = !quer; window.appShell.toast("Não deu para salvar agora. Tente de novo.", true); }
                });
                const tr = h("tr"); tr.append(td(nome), td(document.createTextNode(x.para)), td(Object.assign(h("span", "notif-mut"), { textContent: x.quando })), td(document.createTextNode(num(x.enviadas))),
                    td(h("b", "", pct(x.abertas))), td(document.createTextNode(x.resultado || "—")), td(sw));
                tb.append(tr);
            }
            t.append(tb); c.append(t); raiz.append(c);
        }

        const env = h("section", "graf-card notif-tab-card");
        const eb = h("header", "notif-tab-cab"); eb.append(h("h3", "", "Enviadas pelos admins"), Object.assign(h("span", "notif-tab-cab-x"), { textContent: "Histórico de todos os Super Admins. Não pode ser apagado." }),
            Object.assign(h("span", "notif-chip verde"), { textContent: `Hoje: ${usadosHoje()} de ${LIMITE_DIA} envios` })); env.append(eb);
        if (!historico.length) env.append(h("p", "notif-vazio notif-vazio-d", "Nenhum envio ainda."));
        else {
            const t = h("table", "notif-tab"); t.append(th("Quando", "Quem enviou", "Para", "Notificação", "Alcance", "Entregues", "Abertas"));
            const tb = h("tbody");
            for (const e of historico.slice(0, 8)) {
                const msg = h("div"); msg.append(Object.assign(h("b", "notif-bloco"), { textContent: e.titulo }), Object.assign(h("span", "notif-mut"), { textContent: e.texto }));
                const tr = h("tr", "alto"); tr.append(td(Object.assign(h("span", "notif-mut"), { textContent: quando(e.quando) })), td(Object.assign(h("b"), { textContent: e.quem })), td(chipTxt(NOME_PUBLICO[e.para] ?? e.para)), td(msg),
                    td(document.createTextNode(num(e.alcancados))), td(document.createTextNode(e.entregues == null ? "—" : num(e.entregues))), td(Object.assign(h("b"), { textContent: e.abertas ? pct(e.abertas) : "—" })));
                tb.append(tr);
            }
            t.append(tb); env.append(t);
        }
        raiz.append(env);
    }

    function mais() {
        const s = document.createElementNS("http://www.w3.org/2000/svg", "svg"); s.setAttribute("class", "notif-mais"); s.setAttribute("viewBox", "0 0 24 24"); s.setAttribute("aria-hidden", "true");
        s.setAttribute("fill", "none"); s.setAttribute("stroke", "currentColor"); s.setAttribute("stroke-width", "2.4"); s.setAttribute("stroke-linecap", "round");
        const p = document.createElementNS("http://www.w3.org/2000/svg", "path"); p.setAttribute("d", "M12 5v14M5 12h14"); s.append(p); return s;
    }
    // controles no cabeçalho (computador): período, selo de exemplo e "Nova notificação"
    function montarCabecalho() {
        const barra = el("painelAcoesNotif");
        if (!barra) return;
        barra.replaceChildren();
        const grupo = h("div", "periodo"); grupo.setAttribute("role", "group"); grupo.setAttribute("aria-label", "Período");
        for (const [d, nome] of PERIODOS) {
            const b = h("button", "", nome); b.type = "button"; b.dataset.nperiodo = String(d);
            b.addEventListener("click", () => { periodo = d; carregar(); });
            grupo.append(b);
        }
        const chip = h("span", "chip-exemplo", "Dados de exemplo"); chip.id = "notifExemplo"; chip.hidden = !emExemplo;
        const novo = h("button", "btn brand sm notif-novo", "Nova notificação"); novo.type = "button"; novo.prepend(mais()); novo.addEventListener("click", abrirEnvio);
        barra.append(grupo, chip, novo);
    }
    function sincronizarCabecalho() {
        const barra = el("painelAcoesNotif");
        if (!barra) return;
        barra.hidden = !(ligado && !mobile() && window.appShell?.view === "notificacoes");
        for (const b of barra.querySelectorAll("[data-nperiodo]")) b.setAttribute("aria-pressed", String(Number(b.dataset.nperiodo) === periodo));
    }

    async function carregar() {
        if (!api) return;
        carregando = true; erro = ""; desenhar();
        try {
            const [v, hist] = await Promise.all([api.overview(periodo), api.history()]);
            if (!ligado) return;
            dados = { serie: [], porTipo: [], cenarios: [], contas: { total: 0, push: 0 }, alcance: {}, ...v };
            historico = Array.isArray(hist) ? hist : [];
        } catch {
            if (!ligado) return;
            dados = null; erro = "As notificações ainda não estão ligadas no servidor. Quando estiverem, os números e os envios aparecem aqui.";
        }
        carregando = false; desenhar();
    }

    // ---------- nova notificação ----------
    function abrirEnvio() {
        const f = el("notifForm");
        if (!f) return;
        const titulo = el("notifTitulo"), texto = el("notifTexto"), abre = el("notifAbre"), alc = el("notifAlcance"), er = el("notifErro"), btn = el("notifEnviar");
        let publico = "todos";
        // Rascunho: o que foi digitado fica guardado neste navegador, mesmo se a janela fechar ou a página recarregar.
        const CHAVE = "tc_notif_rascunho";
        const ler = () => { try { return JSON.parse(localStorage.getItem(CHAVE) || "null"); } catch { return null; } };
        const guardar = () => { try { if (titulo.value || texto.value) localStorage.setItem(CHAVE, JSON.stringify({ t: titulo.value, x: texto.value, p: publico, a: abre.value })); else localStorage.removeItem(CHAVE); } catch { /* sem armazenamento */ } };
        const rasc = ler();
        titulo.value = rasc?.t || ""; texto.value = rasc?.x || ""; abre.value = ["mapa", "perfil", "chamados"].includes(rasc?.a) ? rasc.a : "mapa"; er.hidden = true;
        if (rasc && PUBLICOS.some(([id]) => id === rasc.p)) publico = rasc.p;
        const pub = el("notifPublico");
        pub.replaceChildren(...PUBLICOS.map(([id, nome]) => { const b = h("button", "", nome); b.type = "button"; b.setAttribute("role", "radio"); b.dataset.p = id; b.setAttribute("aria-checked", String(id === publico)); return b; }));
        const a = () => dados?.alcance?.[publico] ?? { push: 0, sino: 0 };
        function pintar() {
            el("notifTituloCont").textContent = `${titulo.value.length}/${MAX_TITULO}`;
            el("notifTextoCont").textContent = `${texto.value.length}/${MAX_TEXTO}`;
            el("notifPreviaT").textContent = titulo.value.trim() || "Título da notificação";
            el("notifPreviaX").textContent = texto.value.trim() || "O texto aparece aqui.";
            const al = a(), usados = usadosHoje(), esgotou = usados >= LIMITE_DIA;
            const quemEh = pl(al.push, ...QUEM_PLURAL[publico]);
            alc.replaceChildren(h("b", "", `Vai chegar a ${num(al.push)} ${quemEh}`), ` com push ligado e aparecer no sino de ${num(al.sino)}.` + (esgotou ? " O limite de hoje acabou." : ""));
            el("notifRegras").textContent = `Hoje: ${usados} de ${LIMITE_DIA} envios usados por todos os admins. Cada pessoa recebe no máximo 1 aviso dos admins por dia; acima disso, fica só no sino. Os admins só enviam entre 6h e 21h. Quem desligou “Novidades” não recebe.`;
            btn.textContent = `Enviar para ${num(al.push)} ${pl(al.push, "pessoa", "pessoas")}`;
            btn.disabled = esgotou || !titulo.value.trim() || !texto.value.trim();
            const salvo = el("notifRascunho"); if (salvo) salvo.hidden = !(titulo.value || texto.value);
            for (const b of pub.children) b.setAttribute("aria-checked", String(b.dataset.p === publico));
        }
        pub.onclick = e => { const b = e.target.closest("button"); if (b) { publico = b.dataset.p; guardar(); pintar(); } };
        titulo.oninput = texto.oninput = () => { guardar(); pintar(); };
        abre.onchange = guardar;
        el("notifCancelar").onclick = () => {
            titulo.value = ""; texto.value = ""; abre.value = "mapa"; publico = "todos"; er.hidden = true;
            try { localStorage.removeItem(CHAVE); } catch { /* sem armazenamento */ }
            pintar();
            window.appShell.sheet.close("notif-enviar");
        };
        el("notifTestar").onclick = async () => {
            const t = titulo.value.trim() || "Teste", x = texto.value.trim();
            try {
                if ("Notification" in window && Notification.permission === "default") await Notification.requestPermission();
                if (Notification.permission !== "granted") throw new Error("sem permissão");
                const reg = await navigator.serviceWorker.getRegistration();
                await (reg ? reg.showNotification(t, { body: x, icon: "/icon-192.png", tag: "tc-teste" }) : Promise.reject());
                window.appShell.toast("Enviada só para este aparelho.");
            } catch { window.appShell.toast("Ative as notificações deste aparelho em Perfil › Notificações para testar.", true); }
        };
        f.onsubmit = async ev => {
            ev.preventDefault();
            if (btn.disabled) return;
            const al = a();
            const ok = await window.appShell.confirm({ title: "Enviar notificação?", text: `“${titulo.value.trim()}” vai para ${num(al.push)} ${pl(al.push, "pessoa", "pessoas")} com push ligado e para o sino de ${num(al.sino)}. Não dá para desfazer.`, ok: "Enviar" });
            if (!ok) return;
            btn.disabled = true; er.hidden = true;
            try {
                await api.send({ title: titulo.value.trim(), text: texto.value.trim(), audience: publico, go: abre.value });
                try { localStorage.removeItem(CHAVE); } catch { /* sem armazenamento */ }
                titulo.value = ""; texto.value = ""; abre.value = "mapa"; publico = "todos";
                window.appShell.sheet.close("notif-enviar");
                window.appShell.toast("Notificação enviada.");
                carregar();
            } catch (e) {
                er.hidden = false;
                er.textContent = /limite/i.test(String(e?.message)) ? "O limite de 4 envios por dia já foi usado." : /horário|6h/i.test(String(e?.message)) ? "Os admins só enviam entre 6h e 21h." : "Não deu para enviar agora. Tente de novo.";
                pintar();
            }
        };
        pintar();
        window.appShell.sheet.open("notif-enviar", "Nova notificação");
    }

    // ---------- menu do topo (celular) ----------
    const mobile = () => !document.documentElement.hasAttribute("data-desk");
    function montarMenu() {
        const botao = el("topMenu");
        if (!botao) return () => {};
        let raiz = null, foco = null;
        const eu = el("topAvatar"), sino = el("topBell");
        const casa = eu.parentNode, vizinho = eu.nextSibling;
        function ajustar() {
            const m = mobile();
            botao.hidden = !m;
            if (m && eu.parentNode === casa) sino.after(eu);          // avatar perto do sino
            if (!m && eu.parentNode !== casa) casa.insertBefore(eu, vizinho);
            if (!m) fechar();
        }
        function abrir() {
            if (raiz) return;
            foco = document.activeElement;
            raiz = h("div", "menu-lateral");
            const nome = quem.nome || "Super Admin", email = quem.email || "";
            raiz.innerHTML = '<div class="menu-fundo" data-fechar></div><nav class="menu-painel" role="dialog" aria-modal="true" aria-label="Menu"><div class="menu-marca"><img src="/marca/logo/logo-compacta-tomate.svg" alt="Tá Chegando" width="150" height="30"></div><div class="menu-itens"></div><button type="button" class="menu-eu"><span class="vend-avatar sm" id="menuFace"></span><span class="menu-quem"><b></b><small></small></span></button></nav>';
            raiz.querySelector(".menu-quem b").textContent = nome; raiz.querySelector(".menu-quem small").textContent = email;
            const itens = raiz.querySelector(".menu-itens");
            for (const [view, rotulo, ic] of [["uso", "Uso da rede", "i-atividade"], ["notificacoes", "Notificações", "i-sino"]]) {
                const a = h("button", "menu-item"); a.type = "button"; a.dataset.ir = view;
                a.append(window.appShell.icon(ic), h("span", "", rotulo));
                if (window.appShell.view === view) a.setAttribute("aria-current", "page");
                itens.append(a);
            }
            raiz.querySelector("#menuFace").textContent = window.appShell.initials(nome);
            raiz.addEventListener("click", e => {
                if (e.target.closest("[data-fechar]")) { fechar(); return; }
                const a = e.target.closest("[data-ir]"); if (a) { fechar(); window.appShell.go(a.dataset.ir); return; }
                if (e.target.closest(".menu-eu")) { fechar(); window.appShell.go("perfil"); }
            });
            raiz.addEventListener("keydown", e => { if (e.key === "Escape") fechar(); });
            document.body.append(raiz);
            botao.setAttribute("aria-expanded", "true");
            requestAnimationFrame(() => { raiz.classList.add("aberto"); raiz.querySelector(".menu-item")?.focus(); });
        }
        function fechar() {
            if (!raiz) return;
            const r = raiz; raiz = null;
            r.classList.remove("aberto"); botao.setAttribute("aria-expanded", "false");
            setTimeout(() => r.remove(), 220);
            foco?.focus?.({ preventScroll: true });
        }
        botao.addEventListener("click", abrir);
        document.addEventListener("tc:desk", ajustar);
        window.addEventListener("resize", ajustar);
        ajustar();
        return () => {
            fechar(); botao.hidden = true; document.removeEventListener("tc:desk", ajustar); window.removeEventListener("resize", ajustar);
            if (eu.parentNode !== casa) casa.insertBefore(eu, vizinho);
        };
    }

    function connect(session, backend, who = {}) {
        ligado = true; sessao = session; quem = who;
        emExemplo = !backend;
        api = backend ?? exemploApi;
        dados = null; historico = []; erro = "";
        const desligaMenu = montarMenu();
        montarCabecalho();
        const aoDesk = () => { sincronizarCabecalho(); if (window.appShell.view === "notificacoes") desenhar(); };
        document.addEventListener("tc:desk", aoDesk);
        off.push(window.appShell.onView(v => { sincronizarCabecalho(); if (v === "notificacoes") { carregar(); } }), desligaMenu, () => document.removeEventListener("tc:desk", aoDesk));
        if (window.appShell.view === "notificacoes") carregar();
        return () => { ligado = false; api = null; off.forEach(f => f()); off = []; el("painelNotif")?.replaceChildren(); el("painelAcoesNotif")?.replaceChildren(); if (el("painelAcoesNotif")) el("painelAcoesNotif").hidden = true; };
    }
    window.TCNotif = { connect };
})();
