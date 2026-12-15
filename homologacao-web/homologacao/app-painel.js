/* Tá Chegando · painel dos sócios (Super Admin, computador).
 * Telas de dados: Visão geral (bloco do período), Crescimento, Uso da rede, Mapa e categorias.
 * Gráficos em SVG próprio, sem biblioteca. Cores por papel (--g1/--g2/--g3, validadas nos dois temas).
 * Fonte dos números:
 *  - perfil de teste (/homologacao): histórico de exemplo gerado no navegador (determinístico);
 *  - conta real: `backend.metrics()` (RPCs app_admin_metrics e app_admin_heat, em app-real.js). Sem ela, as telas dizem que o histórico ainda não é registrado.
 * Forma esperada de metrics(): { desde:'AAAA-MM-DD', dias:[ISO...], vendedor:[], cliente:[], empresa:[], contasInicio, ativos:[], aoVivo:[], horas:[],
 *   chamados:[], respondidos:[], tempo:[], mensagens:[], coortes:[{semana,tamanho,pct:[]}], categorias:[{nome,n}], cidades:[{nome,n}], areas:[{nome,n}],
 *   instalacoes:{android,ios,desktop}, calor:{passo,celulas:[{lat,lng,v}]} } (v = minutos ao vivo na quadra) */
(() => {
    "use strict";
    const el = id => document.getElementById(id);
    const NS = "http://www.w3.org/2000/svg";
    const DIA = 86_400_000;
    const TOTAL = 180;
    // "Tudo": desde o primeiro dia com movimento (o servidor guarda até 400 dias por consulta).
    const TUDO = 9999;
    const HISTORICO = 400;
    const PERIODOS = [[7, "7 dias"], [30, "30 dias"], [90, "90 dias"], [TOTAL, "180 dias"], [TUDO, "Tudo"]];
    const TELAS = { inicio: "painelVisao", crescimento: "painelCrescimento", uso: "painelUso", rede: "painelRede", jornadas: "painelJornadas" };
    const PAPEIS = { vendedor: ["Vendedores", "var(--g1)"], cliente: ["Clientes", "var(--g2)"], empresa: ["Empresas de apoio", "var(--g3)"] };
    const KEY = "tc_admin_periodo";

    const num = n => Math.round(n).toLocaleString("pt-BR");
    const dec = n => (Math.round(n * 10) / 10).toLocaleString("pt-BR");
    const dm = d => d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });
    const soma = a => a.reduce((t, x) => t + x, 0);
    const media = a => (a.length ? soma(a) / a.length : 0);
    const h = (tag, cls = "", text = "") => { const n = document.createElement(tag); if (cls) n.className = cls; if (text) n.textContent = text; return n; };
    const s = (tag, attrs = {}) => { const n = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v)); return n; };

    // ---------- dados de exemplo (perfil de teste) ----------
    function rng(seed) {
        let a = seed >>> 0;
        return () => { a = (a + 0x6D2B79F5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    }
    function exemplo() {
        const r = rng(20261209);
        const hoje = new Date(); hoje.setHours(0, 0, 0, 0);
        // exemplo: 400 dias, com o lançamento há 300 (antes disso, tudo zero)
        const LANC = 300;
        const dias = Array.from({ length: HISTORICO }, (_, i) => new Date(hoje.getTime() - (HISTORICO - 1 - i) * DIA));
        const m = { vendedor: [], cliente: [], empresa: [], ativos: [], aoVivo: [], horas: [], chamados: [], respondidos: [], tempo: [], mensagens: [] };
        let contas = 6, vend = 3;
        dias.forEach((d, i) => {
            const vida = i - (HISTORICO - LANC);
            if (vida < 0) { for (const k of Object.keys(m)) m[k].push(0); return; }
            const cresce = 0.6 + (vida / LANC) * 1.8;
            const fds = d.getDay() === 0 || d.getDay() === 6 ? 1.25 : 1;
            const v = Math.round(cresce * 0.38 * fds * (0.5 + r()));
            const c = Math.round(cresce * 1.1 * fds * (0.5 + r()));
            const e = r() < 0.05 * cresce ? 1 : 0;
            m.vendedor.push(v); m.cliente.push(c); m.empresa.push(e);
            contas += v + c + e; vend += v;
            const dau = Math.round(contas * (0.28 + 0.12 * r()) * fds);
            const live = Math.round(vend * (0.38 + 0.15 * r()) * fds);
            const ch = Math.round(dau * (0.22 + 0.08 * r()));
            m.ativos.push(dau); m.aoVivo.push(live);
            m.horas.push(Math.round(live * (3.2 + 2 * r()) * 10) / 10);
            m.chamados.push(ch); m.respondidos.push(Math.round(ch * (0.62 + 0.18 * r())));
            m.tempo.push(Math.round((5 + 7 * r() + (1 - vida / LANC) * 4) * 10) / 10);
            m.mensagens.push(Math.round(ch * (2.5 + 1.5 * r())));
        });
        const curva = [100, 54, 43, 38, 35, 33, 31, 30];
        const coortes = Array.from({ length: 8 }, (_, k) => {
            const ini = new Date(hoje.getTime() - (8 - k) * 7 * DIA);
            return { semana: "Sem. de " + dm(ini), tamanho: Math.round(20 + k * 4 + r() * 6), pct: curva.slice(0, 8 - k).map((p, j) => (j === 0 ? 100 : Math.max(8, Math.round(p + (r() - 0.5) * 6)))) };
        });
        const gauss = (x, y, cx, cy, sx, sy) => Math.exp(-(((x - cx) ** 2) / (2 * sx * sx) + ((y - cy) ** 2) / (2 * sy * sy)));
        // Quadras de exemplo no centro de São Paulo (passo de 0,005° ≈ 500 m), como as do servidor.
        const celulas = [];
        for (let y = 0; y < 18; y++) for (let x = 0; x < 28; x++) {
            const v = 100 * gauss(x, y, 8, 6, 3, 2.4) + 70 * gauss(x, y, 19, 11, 3.4, 2.8) + 45 * gauss(x, y, 6, 14, 2.2, 1.8) + r() * 6;
            if (v > 7) celulas.push({ lat: -23.5025 - y * 0.005, lng: -46.7275 + x * 0.005, v: Math.round(v * 6) });
        }
        return {
            desde: dias[HISTORICO - LANC].toISOString().slice(0, 10), dias, ...m, contasInicio: 6,
            coortes,
            categorias: [["Pães", 31], ["Frutas", 22], ["Salgados", 18], ["Doces de padaria", 12], ["Lanches naturais", 9], ["Sorvetes", 6], ["Temperos", 3], ["Produtos de limpeza prontos", 2]].map(([nome, n]) => ({ nome, n })),
            cidades: [["São Paulo/SP", 46], ["Guarulhos/SP", 21], ["Osasco/SP", 14], ["Santo André/SP", 9], ["São Bernardo do Campo/SP", 6], ["Outras", 4]].map(([nome, n]) => ({ nome, n })),
            areas: [["Seguros", 8], ["Mecânica", 6], ["Contabilidade", 5], ["Jurídico", 3], ["Saúde", 2], ["Crédito", 2]].map(([nome, n]) => ({ nome, n })),
            instalacoes: { android: 58, ios: 31, desktop: 11 }, exemplo: true,
            calor: { passo: 0.005, celulas },
        };
    }

    // ---------- estado ----------
    let dados = null;            // null = sem histórico (conta real ainda sem a migração)
    let carregando = true;
    let periodo = 30;
    try { const p = Number(localStorage.getItem(KEY)); if (PERIODOS.some(([d]) => d === p)) periodo = p; } catch { /* ok */ }
    let atual = null;            // tela em exibição
    let csvAtual = null;
    let pendencias = { apoio: 0, suspensos: 0, atraso: 0 };
    let journeyApi;
    let journeyCache = new Map();
    let agora = null;   // números "agora" que a lista de usuários já tem (online, contas, assinantes)
    let ligado = false;
    let off = [];

    // Primeiro dia com algum movimento (cadastros ou uso): "Tudo" começa nele, sem meses vazios no gráfico.
    const inicio = () => {
        if (!dados?.dias) return 0;
        const n = dados.dias.length;
        for (let i = 0; i < n; i++) if ((dados.vendedor[i] || 0) + (dados.cliente[i] || 0) + (dados.empresa[i] || 0) + (dados.ativos[i] || 0) > 0) return i;
        return Math.max(0, n - 1);
    };
    const tudo = () => periodo === TUDO;
    const fatia = a => (tudo() ? a.slice(inicio()) : a.slice(-periodo));
    const antes = a => (tudo() ? [] : a.slice(-2 * periodo, -periodo));
    const rotuloPeriodo = () => (tudo() ? "desde o início" : "vs " + periodo + " dias antes");

    // ---------- peças ----------
    function kpi(rotulo, valor, atualV, anteriorV, { baixoEhBom = false, pp = false, semDelta = false } = {}) {
        const box = h("div", "kpi");
        box.append(h("small", "", rotulo), h("b", "", valor));
        if (semDelta) return box;
        const d = h("span", "delta");
        if (anteriorV != null && anteriorV > 0 && !tudo()) {
            const dif = pp ? atualV - anteriorV : ((atualV - anteriorV) / anteriorV) * 100;
            const arred = Math.round(dif * 10) / 10;
            const bom = baixoEhBom ? arred < 0 : arred > 0;
            d.classList.add(arred === 0 ? "neutro" : bom ? "ok" : "erro");
            d.textContent = (arred > 0 ? "+" : arred < 0 ? "−" : "") + dec(Math.abs(arred)) + (pp ? " p.p." : "%") + " " + rotuloPeriodo();
        } else {
            d.classList.add("neutro");
            d.textContent = tudo() ? "desde o início" : "sem período anterior";
        }
        box.append(d);
        return box;
    }
    function cartao(titulo, sub, corpo, span = 12) {
        const c = h("section", "graf-card");
        c.style.gridColumn = "span " + span;
        const cab = h("header", "graf-cab");
        cab.append(h("h3", "", titulo));
        if (sub) cab.append(h("p", "", sub));
        c.append(cab, corpo);
        return c;
    }
    function legenda(series) {
        const l = h("ul", "graf-legenda");
        for (const x of series) { const li = h("li"); const sw = h("i"); sw.style.background = x.cor; li.append(sw, document.createTextNode(x.nome)); l.append(li); }
        return l;
    }
    function tabelaAlt(cab, linhas) {
        const d = h("details", "graf-tabela");
        d.append(h("summary", "", "Ver como tabela"));
        const rolagem = h("div", "graf-tabela-rolagem");
        const t = h("table", "tabela-alt");
        const th = h("thead"), tr = h("tr");
        for (const c of cab) { const x = h("th", "", c); x.scope = "col"; tr.append(x); }
        th.append(tr);
        const tb = h("tbody");
        for (const l of linhas) { const row = h("tr"); l.forEach(v => row.append(h("td", "", String(v)))); tb.append(row); }
        t.append(th, tb); rolagem.append(t); d.append(rolagem);
        return d;
    }
    function dica(wrap) {
        const d = h("div", "graf-dica"); d.hidden = true; wrap.append(d);
        return {
            mostra(xPct, titulo, linhas) {
                d.replaceChildren(h("b", "", titulo));
                for (const [cor, nome, valor] of linhas) { const row = h("span"); if (cor) { const sw = h("i"); sw.style.background = cor; row.append(sw); } row.append(document.createTextNode(nome + ": "), h("strong", "", valor)); d.append(row); }
                d.hidden = false;
                d.style.left = xPct + "%";
                d.classList.toggle("a-esquerda", xPct > 60);
            },
            esconde() { d.hidden = true; },
        };
    }
    const passoBonito = x => { if (x <= 0) return 1; const e = 10 ** Math.floor(Math.log10(x)); const f = x / e; return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * e; };
    const bonito = max => passoBonito(max / 4) * 4;   // 4 divisões iguais, rótulos redondos

    const H = 220, L = 42, R = 10, T = 10, B = 24;
    function eixos(svg, W, dias, max, fmtY) {
        for (let i = 0; i <= 4; i++) {
            const y = T + ((H - T - B) * i) / 4;
            svg.append(s("line", { x1: L, x2: W - R, y1: y, y2: y, class: "g-grade" }));
            const t = s("text", { x: L - 6, y: y + 4, class: "g-rotulo", "text-anchor": "end" });
            t.textContent = fmtY(max * (1 - i / 4));
            svg.append(t);
        }
        const n = dias.length, passos = Math.min(5, n);
        for (let k = 0; k < passos; k++) {
            const i = passos === 1 ? 0 : Math.round((k * (n - 1)) / (passos - 1));
            const x = n === 1 ? L : L + ((W - L - R) * i) / (n - 1);
            const t = s("text", { x, y: H - 6, class: "g-rotulo", "text-anchor": k === 0 ? "start" : k === passos - 1 ? "end" : "middle" });
            t.textContent = dm(dias[i]);
            svg.append(t);
        }
    }

    // Celular: o gráfico é desenhado na largura real da tela (os rótulos de 11 px ficam legíveis); no computador, na largura do cartão.
    const larg = padrao => (matchMedia("(max-width: 767px)").matches ? Math.max(280, Math.min(window.innerWidth - 72, 560)) : padrao);
    function linha({ dias, series, fmtY = num, fmtV = num, area = false, ancho = 640 }) {
        const W = larg(ancho);
        const wrap = h("div", "graf");
        const svg = s("svg", { viewBox: `0 0 ${W} ${H}`, class: "grafico", role: "img", "aria-label": series.map(x => x.nome).join(", ") + " por dia" });
        const max = bonito(Math.max(1, ...series.flatMap(x => x.v)));
        eixos(svg, W, dias, max, fmtY);
        const n = dias.length;
        const X = i => (n === 1 ? L : L + ((W - L - R) * i) / (n - 1));
        const Y = v => T + (H - T - B) * (1 - v / max);
        series.forEach((x, k) => {
            const pts = x.v.map((v, i) => [X(i), Y(v)]);
            if (area && k === 0) {
                const a = s("path", { d: `M${pts[0][0]} ${H - B} ` + pts.map(p => `L${p[0]} ${p[1]}`).join(" ") + ` L${pts[pts.length - 1][0]} ${H - B} Z`, class: "g-area" });
                a.style.fill = x.cor; svg.append(a);
            }
            const p = s("path", { d: "M" + pts.map(q => q.join(" ")).join(" L"), class: "g-linha" });
            p.style.stroke = x.cor; svg.append(p);
        });
        const cruz = s("line", { y1: T, y2: H - B, class: "g-cruz" }); cruz.style.display = "none";
        const pontos = series.map(x => { const c = s("circle", { r: 4, class: "g-ponto" }); c.style.stroke = x.cor; c.style.display = "none"; return c; });
        const alvo = s("rect", { x: L, y: T, width: W - L - R, height: H - T - B, fill: "transparent" });
        svg.append(cruz, ...pontos, alvo);
        wrap.append(svg);
        const d = dica(wrap);
        alvo.addEventListener("pointermove", ev => {
            const box = svg.getBoundingClientRect();
            const px = ((ev.clientX - box.left) / box.width) * W;
            const i = Math.max(0, Math.min(n - 1, Math.round(((px - L) / (W - L - R)) * (n - 1))));
            cruz.setAttribute("x1", X(i)); cruz.setAttribute("x2", X(i)); cruz.style.display = "";
            pontos.forEach((c, k) => { c.setAttribute("cx", X(i)); c.setAttribute("cy", Y(series[k].v[i])); c.style.display = ""; });
            d.mostra((X(i) / W) * 100, dias[i].toLocaleDateString("pt-BR", { weekday: "short", day: "2-digit", month: "2-digit" }), series.map(x => [x.cor, x.nome, fmtV(x.v[i])]));
        });
        alvo.addEventListener("pointerleave", () => { cruz.style.display = "none"; pontos.forEach(c => { c.style.display = "none"; }); d.esconde(); });
        return wrap;
    }

    function barras({ rotulos, datas, series, ancho = 640 }) {
        const W = larg(ancho);
        const wrap = h("div", "graf");
        const svg = s("svg", { viewBox: `0 0 ${W} ${H}`, class: "grafico", role: "img", "aria-label": "Cadastros por " + (datas.length > 31 ? "semana" : "dia") });
        const n = rotulos.length;
        const totais = rotulos.map((_, i) => soma(series.map(x => x.v[i])));
        const max = bonito(Math.max(1, ...totais));
        eixos(svg, W, datas, max, num);
        const slot = (W - L - R) / n, bw = Math.max(2, slot * 0.68);
        const Y = v => T + (H - T - B) * (1 - v / max);
        const d = dica(wrap);
        rotulos.forEach((rot, i) => {
            let base = 0;
            const x = L + slot * i + (slot - bw) / 2;
            series.forEach(sr => {
                const v = sr.v[i]; if (!v) return;
                const r = s("rect", { x, width: bw, y: Y(base + v), height: Y(base) - Y(base + v) - (series.length > 1 ? 1 : 0), class: "g-barra" });
                r.style.fill = sr.cor; svg.append(r); base += v;
            });
            const alvo = s("rect", { x: L + slot * i, y: T, width: slot, height: H - T - B, fill: "transparent" });
            alvo.addEventListener("pointerenter", () => d.mostra(((x + bw / 2) / W) * 100, rot, [...series.map(sr => [sr.cor, sr.nome, num(sr.v[i])]), [null, "Total", num(totais[i])]]));
            alvo.addEventListener("pointerleave", () => d.esconde());
            svg.append(alvo);
        });
        wrap.append(svg);
        return wrap;
    }
    // junta dias em semanas quando o período é longo
    function agrupar(dias, series) {
        if (dias.length <= 35) return { datas: dias, rotulos: dias.map(d => d.toLocaleDateString("pt-BR", { weekday: "short", day: "2-digit", month: "2-digit" })), series };
        const datas = [], rotulos = [], novo = series.map(x => ({ ...x, v: [] }));
        for (let i = 0; i < dias.length; i += 7) {
            const fim = Math.min(dias.length - 1, i + 6);
            datas.push(dias[i]); rotulos.push("Semana de " + dm(dias[i]));
            series.forEach((x, k) => novo[k].v.push(soma(x.v.slice(i, fim + 1))));
        }
        return { datas, rotulos, series: novo };
    }

    function ranking(itens, { unidade = "", total = null } = {}) {
        const l = h("ol", "ranking");
        const max = Math.max(1, ...itens.map(x => x.n));
        const tot = total ?? soma(itens.map(x => x.n));
        for (const x of itens) {
            const li = h("li");
            const topo = h("span", "rk-topo"); topo.append(h("span", "", x.nome), h("b", "", num(x.n) + unidade + (tot ? " · " + Math.round((x.n / tot) * 100) + "%" : "")));
            const barra = h("span", "rk-barra"); const i = h("i"); i.style.width = (x.n / max) * 100 + "%"; barra.append(i);
            li.append(topo, barra); l.append(li);
        }
        return l;
    }
    function funil(passos) {
        const l = h("ol", "funil");
        const base = Math.max(1, passos[0].n);
        passos.forEach((p, i) => {
            const li = h("li");
            const topo = h("span", "rk-topo"); topo.append(h("span", "", p.nome), h("b", "", num(p.n) + (i ? " · " + Math.round((p.n / base) * 100) + "%" : "")));
            const barra = h("span", "rk-barra"); const f = h("i"); f.style.width = (p.n / base) * 100 + "%"; barra.append(f);
            li.append(topo, barra); l.append(li);
        });
        return l;
    }
    function coortes(lista) {
        const cols = Math.max(...lista.map(c => c.pct.length));
        const t = h("table", "coortes");
        const hd = h("thead"), tr = h("tr");
        tr.append(h("th", "", "Cadastro"), h("th", "", "Contas"));
        for (let j = 0; j < cols; j++) tr.append(h("th", "", j === 0 ? "Sem. 0" : "Sem. " + j));
        hd.append(tr);
        const tb = h("tbody");
        for (const c of lista) {
            const row = h("tr");
            row.append(h("th", "", c.semana), h("td", "", num(c.tamanho)));
            for (let j = 0; j < cols; j++) {
                const v = c.pct[j]; const td = h("td", v == null ? "sem-dado" : "", v == null ? "" : v + "%");
                if (v != null) td.style.background = `color-mix(in srgb, var(--g2) ${Math.round(v * 0.85)}%, var(--c-surface))`;
                if (v != null && v > 55) td.style.color = "var(--c-on-brand)";
                row.append(td);
            }
            tb.append(row);
        }
        t.append(hd, tb);
        const w = h("div", "coortes-rolagem"); w.append(t);
        return w;
    }
    // Mapa de calor sobre o mapa de verdade (Google nos domínios liberados; OpenStreetMap como reserva).
    // Cada quadra (~500 m) vira um retângulo mais forte onde os vendedores ficaram mais tempo ao vivo.
    let mapaVivo = null;
    function soltarMapa() {
        if (mapaVivo) { try { window.tachegandoMap?.release(mapaVivo); } catch { /* ok */ } mapaVivo = null; }
    }
    const centrosCidade = new Map();
    async function centroDaCidade(nome) {
        if (centrosCidade.has(nome)) return centrosCidade.get(nome);
        // Só o nome da cidade vai para a busca do OpenStreetMap (nenhum dado de pessoa).
        const q = new URLSearchParams({ q: nome.replace("/", ", ") + ", Brasil", format: "json", limit: "1" });
        const p = fetch("https://nominatim.openstreetmap.org/search?" + q, { headers: { Accept: "application/json" } })
            .then(r => (r.ok ? r.json() : [])).then(a => (a[0] ? [Number(a[0].lat), Number(a[0].lon)] : null)).catch(() => null);
        centrosCidade.set(nome, p);
        return p;
    }
    function mapaCalor(calor) {
        const wrap = h("div", "calor-mapa");
        const alvo = h("div", "calor-mapa-alvo");
        wrap.append(alvo);
        const celulas = calor?.celulas ?? [];
        const passo = Number(calor?.passo) || 0.005;
        const max = Math.max(1, ...celulas.map(c => c.v));
        const fmtMin = v => (v >= 60 ? dec(v / 60) + " h" : num(v) + " min");
        const zonas = celulas.map(c => ({
            bounds: [[c.lat - passo / 2, c.lng - passo / 2], [c.lat + passo / 2, c.lng + passo / 2]],
            intensity: 0.15 + 0.85 * (c.v / max), color: "#BB4938", label: "Quadra de ~500 m · " + fmtMin(c.v) + " ao vivo",
        }));
        if (!celulas.length) {
            const aviso = h("div", "calor-vazio");
            aviso.append(h("b", "", "Ainda sem quadras com 10 min ao vivo"), h("span", "", "O mapa enche conforme os vendedores trabalham com a rota ligada."));
            wrap.append(aviso);
        }
        const api = window.tachegandoMap;
        if (!api) { alvo.textContent = "Mapa indisponível. Recarregue a página."; return wrap; }
        soltarMapa();
        mapaVivo = alvo;
        // Monta depois de entrar na página (o mapa precisa do tamanho real do elemento).
        requestAnimationFrame(() => {
            if (mapaVivo !== alvo || !alvo.isConnected) return;
            api.mount(alvo, () => {}, () => {});
            api.update(alvo, JSON.stringify({ user: null, vendors: [], route: [], traveled: [], locations: [], heatZones: zonas }));
            if (celulas.length) api.fit(alvo, celulas.map(c => [c.lat, c.lng]));
            else {
                const cidade = (dados?.cidades ?? []).find(x => x.nome && x.nome !== "Outras");
                api.focus(alvo, [-23.5505, -46.6333], 11);
                if (cidade) centroDaCidade(cidade.nome).then(p => { if (p && mapaVivo === alvo) api.focus(alvo, p, 12); });
            }
        });
        wrap.focarCidade = async nome => {
            const p = await centroDaCidade(nome);
            if (p && mapaVivo === alvo) api.focus(alvo, p, 12);
            else if (p === null && window.appShell?.toast) window.appShell.toast("Não deu para localizar " + nome + " no mapa agora.", true);
        };
        return wrap;
    }

    // ---------- CSV ----------
    function exportar() {
        if (!csvAtual) return;
        const linhas = csvAtual();
        const esc = v => { const t = String(v ?? ""); return /[;"\n]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t; };
        const texto = "﻿" + linhas.map(l => l.map(esc).join(";")).join("\r\n");
        const a = document.createElement("a");
        a.href = URL.createObjectURL(new Blob([texto], { type: "text/csv;charset=utf-8" }));
        a.download = "tachegando-" + atual + "-" + (tudo() ? "tudo" : periodo + "d") + ".csv";
        document.body.append(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 1000);
        window.appShell?.toast("Planilha baixada.");
    }
    const csvDiario = (cabecalho, colunas) => () => {
        const dias = fatia(dados.dias);
        return [["Data", ...cabecalho], ...dias.map((d, i) => [d.toISOString().slice(0, 10), ...colunas.map(c => fatia(c)[i])])];
    };

    // ---------- telas ----------
    const grade = () => h("div", "painel-grade");
    function kpis(...itens) { const k = h("div", "kpis painel-kpis"); k.append(...itens); k.style.gridColumn = "span 12"; return k; }
    const taxa = (resp, cham) => (soma(cham) ? (soma(resp) / soma(cham)) * 100 : 0);

    function cadastrosCard() {
        const dias = fatia(dados.dias);
        const sr = Object.keys(PAPEIS).map(k => ({ nome: PAPEIS[k][0], cor: PAPEIS[k][1], v: fatia(dados[k]) }));
        const g = agrupar(dias, sr);
        const corpo = h("div"); corpo.append(legenda(g.series), barras({ ...g, ancho: 1100 }), tabelaAlt(["Período", ...g.series.map(x => x.nome)], g.rotulos.map((r, i) => [r, ...g.series.map(x => x.v[i])])));
        return cartao("Cadastros", periodo > 35 ? "Somados por semana" : "Por dia", corpo, 12);
    }
    function pendenciasCard() {
        const itens = [["Empresas da Rede de Apoio em verificação", pendencias.apoio], ["Contas suspensas", pendencias.suspensos], ["Assinaturas em atraso", pendencias.atraso]];
        const l = h("ul", "pendencias");
        const filtros = [["support", { apoio: "pending" }], ["all", { suspended: true }], ["vendor", { atraso: true }]];
        for (const [i, [nome, n]] of itens.entries()) {
            const li = h("li", n ? "tem" : "");
            li.append(h("span", "", nome), h("b", "", num(n)));
            if (n) {
                const a = h("a", "btn sm claro", "Ver"); a.href = "#/usuarios";
                a.addEventListener("click", () => setTimeout(() => window.TCUsuarios?.filtrar(...filtros[i]), 0));
                li.append(a);
            }
            l.append(li);
        }
        return cartao("Precisa de atenção", "O que espera uma decisão sua", l, 12);
    }

    // Um só cartão-resumo no lugar de uma fileira de cartões: "agora" e "no período", com números médios.
    const stat = (...args) => { const b = kpi(...args); b.className = "stat"; return b; };
    function statTexto(rotulo, valor, extra, barraPct) {
        const b = h("div", "stat");
        b.append(h("small", "", rotulo), h("b", "", valor));
        if (barraPct != null) { const barra = h("div", "barra"); barra.setAttribute("role", "img"); barra.setAttribute("aria-label", Math.round(barraPct) + "% dos vendedores online"); const i = h("i"); i.style.width = Math.round(barraPct) + "%"; barra.append(i); b.append(barra); }
        if (extra) b.append(h("span", "delta neutro", extra));
        return b;
    }
    function resumoLinha(titulo, itens) {
        const r = h("div", "resumo-linha"), g = h("div", "resumo-itens");
        g.append(...itens);
        r.append(h("h3", "", titulo), g);
        return r;
    }
    function resumoCard(cad, cadAnt) {
        const c = h("section", "graf-card resumo"); c.style.gridColumn = "span 12";
        const a = agora;
        const totalCad = soma(cad.map(soma)), totalAnt = soma(cadAnt.map(soma));
        const itensAgora = a ? [
            statTexto("Vendedores online", a.vendOnline + " de " + a.vendTotal, null, a.vendTotal ? (a.vendOnline / a.vendTotal) * 100 : 0),
            statTexto("Conectados agora", num(a.conectados), "vendedores e clientes"),
            statTexto("Contas", num(a.contas), num(a.clientes) + (a.clientes === 1 ? " cliente" : " clientes")),
            a.assinantes != null ? statTexto("Assinantes", num(a.assinantes), num(a.teste) + " em teste") : statTexto("Assinaturas", "—", "Cobrança ainda não ligada"),
        ] : ["Vendedores online", "Conectados agora", "Contas", "Assinantes"].map(r => statTexto(r, "—"));
        const taxaAtual = taxa(fatia(dados.respondidos), fatia(dados.chamados));
        c.append(
            resumoLinha("Agora na rede", itensAgora),
            resumoLinha(tudo() ? "Desde o início" : "Últimos " + periodo + " dias", [
                stat("Novos cadastros", num(totalCad), totalCad, totalAnt),
                stat("Ativos por dia (média)", num(media(fatia(dados.ativos))), media(fatia(dados.ativos)), media(antes(dados.ativos)) || null),
                stat("Chamados", num(soma(fatia(dados.chamados))), soma(fatia(dados.chamados)), soma(antes(dados.chamados)) || null),
                stat("Taxa de resposta", dec(taxaAtual) + "%", taxaAtual, antes(dados.chamados).length ? taxa(antes(dados.respondidos), antes(dados.chamados)) : null, { pp: true }),
            ]));
        return c;
    }

    function telaInicio(raiz) {
        const g = grade();
        const cad = [...Object.keys(PAPEIS)].map(k => fatia(dados[k]));
        const cadAnt = [...Object.keys(PAPEIS)].map(k => antes(dados[k]));
        const r = resumoCard(cad, cadAnt); r.dataset.parte = "resumo";
        g.append(r);
        const c1 = cadastrosCard(); c1.style.gridColumn = "span 8";
        const c2 = pendenciasCard(); c2.style.gridColumn = "span 4"; c2.dataset.parte = "pendencias";
        g.append(c1, c2);
        raiz.replaceChildren(g);
        csvAtual = csvDiario(["Vendedores", "Clientes", "Empresas", "Ativos", "Chamados", "Respondidos"], [dados.vendedor, dados.cliente, dados.empresa, dados.ativos, dados.chamados, dados.respondidos]);
    }
    const rotuloLongo = () => (tudo() ? "desde o início" : "últimos " + periodo + " dias");

    function telaCrescimento(raiz) {
        const g = grade();
        const v = fatia(dados.vendedor), c = fatia(dados.cliente), e = fatia(dados.empresa);
        g.append(kpis(
            kpi("Novos vendedores", num(soma(v)), soma(v), soma(antes(dados.vendedor)) || null),
            kpi("Novos clientes", num(soma(c)), soma(c), soma(antes(dados.cliente)) || null),
            kpi("Novas empresas de apoio", num(soma(e)), soma(e), soma(antes(dados.empresa)) || null),
            kpi("Contas no total", num(dados.contasInicio + soma(dados.vendedor) + soma(dados.cliente) + soma(dados.empresa)), 0, null, { semDelta: true })
        ));
        g.append(cadastrosCard());
        const dias = fatia(dados.dias);
        let acum = dados.contasInicio + soma(dados.vendedor.slice(0, dados.dias.length - dias.length)) + soma(dados.cliente.slice(0, dados.dias.length - dias.length)) + soma(dados.empresa.slice(0, dados.dias.length - dias.length));
        const acumulado = dias.map((_, i) => { acum += v[i] + c[i] + e[i]; return acum; });
        const corpoA = h("div"); corpoA.append(linha({ dias, series: [{ nome: "Contas", cor: "var(--g1)", v: acumulado }], area: true, ancho: 1100 }), tabelaAlt(["Data", "Contas"], dias.map((d, i) => [dm(d), acumulado[i]])));
        g.append(cartao("Contas acumuladas", "Total de contas ao fim de cada dia", corpoA, 12));
        const fv = [{ nome: "Conta criada", n: soma(v) }, { nome: "Perfil escolhido", n: Math.round(soma(v) * 0.88) }, { nome: "Cadastro concluído", n: Math.round(soma(v) * 0.64) }, { nome: "Primeiro dia ao vivo", n: Math.round(soma(v) * 0.43) }];
        const fc = [{ nome: "Conta criada", n: soma(c) }, { nome: "Primeiro chamado", n: Math.round(soma(c) * 0.31) }];
        if (dados.real && dados.funis) {
            const f = dados.funis[String(periodo)] ?? dados.funis[String(TOTAL)];
            g.append(cartao("Funil do vendedor", "Do cadastro ao primeiro dia na rua", funil([{ nome: "Conta criada", n: f.vendedor[0] }, { nome: "Cadastro concluído", n: f.vendedor[1] }, { nome: "Primeiro dia ao vivo", n: f.vendedor[2] }]), 6),
                cartao("Funil do cliente", "Da conta ao primeiro chamado", funil([{ nome: "Conta criada", n: f.cliente[0] }, { nome: "Primeiro chamado", n: f.cliente[1] }]), 6));
        } else if (dados.real) g.append(cartao("Funis do cadastro", "Do cadastro ao primeiro dia na rua (vendedor) e ao primeiro chamado (cliente)", h("p", "graf-nota", "Não foi possível carregar os funis agora. Tente de novo em instantes."), 12));
        else g.append(cartao("Funil do vendedor", "Do cadastro ao primeiro dia na rua", funil(fv), 6), cartao("Funil do cliente", "Da conta ao primeiro chamado", funil(fc), 6));
        const ins = dados.instalacoes, abs = dados.instalacoesAbs;
        const itens = abs ? [{ nome: "Android", n: abs.android }, { nome: "iPhone", n: abs.ios }, { nome: "Computador", n: abs.desktop }]
            : [{ nome: "Android", n: Math.round(totalSign() * ins.android / 100) }, { nome: "iPhone", n: Math.round(totalSign() * ins.ios / 100) }, { nome: "Computador", n: Math.round(totalSign() * ins.desktop / 100) }];
        g.append(cartao("Instalações do app", abs ? "Instalações registradas desde que o histórico começou" : "Por plataforma, no período", ranking(itens), 12));
        raiz.replaceChildren(g);
        csvAtual = csvDiario(["Vendedores", "Clientes", "Empresas", "Contas acumuladas"], [dados.vendedor, dados.cliente, dados.empresa, acumuladoCompleto()]);
    }
    const totalSign = () => soma(fatia(dados.vendedor)) + soma(fatia(dados.cliente)) + soma(fatia(dados.empresa));
    function acumuladoCompleto() { let t = dados.contasInicio; return dados.dias.map((_, i) => { t += dados.vendedor[i] + dados.cliente[i] + dados.empresa[i]; return t; }); }

    function telaUso(raiz) {
        const g = grade();
        const dias = fatia(dados.dias);
        const tx = taxa(fatia(dados.respondidos), fatia(dados.chamados));
        g.append(kpis(
            kpi("Ativos por dia (média)", num(media(fatia(dados.ativos))), media(fatia(dados.ativos)), media(antes(dados.ativos)) || null),
            kpi("Vendedores ao vivo por dia", num(media(fatia(dados.aoVivo))), media(fatia(dados.aoVivo)), media(antes(dados.aoVivo)) || null),
            kpi("Horas na rua", num(soma(fatia(dados.horas))), soma(fatia(dados.horas)), soma(antes(dados.horas)) || null),
            kpi("Taxa de resposta", dec(tx) + "%", tx, antes(dados.chamados).length ? taxa(antes(dados.respondidos), antes(dados.chamados)) : null, { pp: true }),
            kpi("Tempo até responder", dec(media(fatia(dados.tempo))) + " min", media(fatia(dados.tempo)), media(antes(dados.tempo)) || null, { baixoEhBom: true })
        ));
        const um = (titulo, sub, series, opts = {}) => {
            const corpo = h("div");
            if (series.length > 1) corpo.append(legenda(series));
            corpo.append(linha({ dias, series, ancho: 540, ...opts }), tabelaAlt(["Data", ...series.map(x => x.nome)], dias.map((d, i) => [dm(d), ...series.map(x => x.v[i])])));
            return cartao(titulo, sub, corpo, 6);
        };
        g.append(
            um("Usuários ativos por dia", "Quem abriu o app no dia", [{ nome: "Ativos", cor: "var(--g1)", v: fatia(dados.ativos) }], { area: true }),
            um("Vendedores ao vivo por dia", "Vendedores que compartilharam a rota", [{ nome: "Ao vivo", cor: "var(--g2)", v: fatia(dados.aoVivo) }], { area: true }),
            um("Chamados e respostas", "Pedidos dos clientes e \"estou a caminho\"", [{ nome: "Chamados", cor: "var(--g1)", v: fatia(dados.chamados) }, { nome: "Respondidos", cor: "var(--g2)", v: fatia(dados.respondidos) }]),
            um("Tempo até responder", "Mediana do dia, em minutos", [{ nome: "Minutos", cor: "var(--g3)", v: fatia(dados.tempo) }], { fmtY: dec, fmtV: v => dec(v) + " min" }),
            um("Horas na rua", "Soma das horas ao vivo dos vendedores", [{ nome: "Horas", cor: "var(--g2)", v: fatia(dados.horas) }], { area: true }),
            um("Mensagens", "Trocadas entre clientes e vendedores", [{ nome: "Mensagens", cor: "var(--g1)", v: fatia(dados.mensagens) }], { area: true })
        );
        g.append(cartao("Retenção por semana de cadastro", "Quantos voltaram em cada semana depois de entrar", coortes(dados.coortes), 12));
        raiz.replaceChildren(g);
        csvAtual = csvDiario(["Ativos", "Vendedores ao vivo", "Horas na rua", "Chamados", "Respondidos", "Minutos até responder", "Mensagens"], [dados.ativos, dados.aoVivo, dados.horas, dados.chamados, dados.respondidos, dados.tempo, dados.mensagens]);
    }

    function telaRede(raiz) {
        const g = grade();
        const corpo = h("div", "calor-corpo");
        const mapa = mapaCalor(dados.calor);
        const total = soma((dados.calor?.celulas ?? []).map(c => c.v));
        const leg = h("div", "calor-leg"); leg.append(h("span", "", "Menos"), h("i"), h("span", "", "Mais tempo ao vivo"));
        if (total) leg.append(h("span", "calor-total", num((dados.calor.celulas ?? []).length) + " quadras · " + (total >= 60 ? dec(total / 60) + " h" : total + " min") + " ao vivo desde o início"));
        corpo.append(mapa, leg, h("p", "graf-nota", "Cada quadra tem cerca de 500 m e só aparece depois de 10 min ao vivo. Mostra o tempo somado de todos os vendedores: nunca o ponto de uma pessoa."));
        // Cidades: tocar numa cidade leva o mapa até ela.
        const cidades = ranking(dados.cidades);
        [...cidades.children].forEach((li, k) => {
            const nome = dados.cidades[k]?.nome;
            if (!nome || nome === "Outras") return;
            const b = document.createElement("button"); b.type = "button"; b.className = "rk-botao";
            b.setAttribute("aria-label", "Ver " + nome + " no mapa");
            b.append(...li.childNodes); li.append(b);
            b.addEventListener("click", () => { mapa.focarCidade?.(nome); mapa.scrollIntoView({ block: "nearest", behavior: "smooth" }); });
        });
        g.append(cartao("Onde a rede circula", "Tempo ao vivo por quadra", corpo, 8), cartao("Cidades", "Vendedores por cidade · toque para ver no mapa", cidades, 4));
        g.append(cartao("Vendedores por categoria", "Categoria escolhida no cadastro", ranking(dados.categorias), 6), cartao("Rede de Apoio por área", "Empresas aprovadas, por área de atuação", ranking(dados.areas), 6));
        raiz.replaceChildren(g);
        csvAtual = () => [["Tipo", "Nome", "Quantidade"], ...dados.cidades.map(x => ["Cidade", x.nome, x.n]), ...dados.categorias.map(x => ["Categoria", x.nome, x.n]), ...dados.areas.map(x => ["Área de apoio", x.nome, x.n])];
    }
    const journeyStages = {
        vendor: [["account", "Conta criada", "Início do cadastro → conta"], ["catalog", "Primeiro produto", "Conta → catálogo"],
            ["route_start", "Primeira rota iniciada", "Catálogo → rota"], ["route_end", "Primeira rota percorrida e encerrada", "Início → fim da mesma rota"],
            ["received", "Primeiro recebimento confirmado", "Primeira rota → recebimento"], ["total", "Jornada completa", "Cadastro → recebimento"]],
        consumer: [["account", "Conta criada", "Início do cadastro → conta"], ["nearby", "Ambulante exibido por perto", "Conta → ambulante"],
            ["request", "Primeira solicitação", "Ambulante → solicitação"], ["arranged", "Primeiro atendimento confirmado", "Solicitação → atendimento"],
            ["received", "Primeiro recebimento confirmado", "Atendimento → recebimento"], ["total", "Jornada completa", "Cadastro → recebimento"]],
    };
    function exemploJornadas(days) {
        const make = (keys, counts, seconds) => Object.fromEntries(keys.map(([key], i) => [
            key, { count: counts[i], samples: counts[i], average: seconds[i], median: Math.round(seconds[i] * 0.8) },
        ]));
        const volumes = [8, 24, 45, 76];
        const volume = volumes[PERIODOS.findIndex(([period]) => period === days)] ?? 24;
        return { days, unclassified: 3, activity: { customers: volume, vendors: Math.ceil(volume / 3), receipts: volume + 5 },
            vendor: make(journeyStages.vendor, [volume + 14, volume + 9, volume, volume - 2, volume - 4, volume - 4], [192, 460, 1280, 3750, 1540, 5090]),
            consumer: make(journeyStages.consumer, [volume + 20, volume + 8, volume + 4, volume + 2, volume, volume], [96, 310, 130, 194, 721, 1650]) };
    }
    function tempoJornada(seconds) {
        if (seconds == null || !Number.isFinite(Number(seconds))) return "—";
        const n = Math.round(Number(seconds));
        const units = [Math.floor(n / 86400) + " d", Math.floor(n % 86400 / 3600) + " h",
            Math.floor(n % 3600 / 60) + " min", n % 60 + " s"].filter(unit => !unit.startsWith("0 "));
        return units.slice(0, 2).join(" ") || "0 s";
    }
    function telaJornadas(raiz) {
        csvAtual = null;
        const range = periodo;
        const cache = journeyCache;
        if (!cache.has(range) && journeyApi) {
            cache.set(range, undefined);
            journeyApi(range).then(result => { cache.set(range, result); })
                .catch(() => { cache.set(range, null); }).finally(() => {
                    if (cache === journeyCache && atual === "jornadas" && periodo === range) desenhar();
                });
        }
        const report = cache.get(range);
        if (report === undefined) { esqueleto(raiz); return; }
        if (report === null) {
            const retry = h("button", "btn claro sm", "Tentar novamente");
            retry.type = "button";
            retry.onclick = () => { cache.delete(range); desenhar(); };
            const error = h("div", "graf-card painel-vazio");
            error.append(h("p", "", "As jornadas não puderam ser carregadas."), retry);
            raiz.replaceChildren(error);
            return;
        }

        const g = grade(), activity = report.activity;
        g.append(kpis(
            kpi("Clientes com recebimento confirmado", num(activity.customers), 0, null, { semDelta: true }),
            kpi("Vendedores com recebimento confirmado", num(activity.vendors), 0, null, { semDelta: true }),
            kpi("Recebimentos confirmados", num(activity.receipts), 0, null, { semDelta: true }),
            kpi("Contas sem perfil definido", num(report.unclassified ?? 0), 0, null, { semDelta: true })
        ));
        const headers = ["Etapa", "Intervalo medido", "Contas", "Tempo médio", "Mediana", "Amostra"];
        const raw = [];
        for (const [audience, title] of [["vendor", "Jornada do vendedor"], ["consumer", "Jornada do cliente"]]) {
            const lines = journeyStages[audience].map(([key, label, interval]) => {
                const item = report[audience]?.[key] ?? {};
                raw.push([title, label, interval, item.count ?? 0, item.average ?? "", item.median ?? "", item.samples ?? 0]);
                return [label, interval, num(item.count ?? 0), tempoJornada(item.average), tempoJornada(item.median), num(item.samples ?? 0)];
            });
            const table = tabelaAlt(headers, lines).lastElementChild;
            g.append(cartao(title, "Contas criadas no período selecionado", table));
        }
        g.append(cartao("Como os tempos são medidos", "", h("p", "graf-nota",
            "Os totais de recebimento consideram confirmações no período. Nas tabelas, cada conta é contada uma vez por etapa. A amostra inclui somente etapas com dois horários registrados. O tempo total começa na abertura do cadastro, quando registrada, ou na criação da conta. A rota percorrida exige ao menos 30 m de deslocamento e encerramento. A proximidade considera até 2 km com localização disponível. O recebimento depende da confirmação do cliente.")));
        raiz.replaceChildren(g);
        csvAtual = () => [["Perfil", ...headers.slice(0, 3), "Tempo médio (s)", "Mediana (s)", "Amostra"], ...raw];
    }
    const TELA_FN = { inicio: telaInicio, crescimento: telaCrescimento, uso: telaUso, rede: telaRede, jornadas: telaJornadas };

    // Carregando: blocos na forma da tela (resumo, gráfico largo e lateral), sem texto.
    function esqueleto(raiz) {
        const linha = h("div", "bp-linha");
        linha.append(h("span", "esq bp-grafico"), h("span", "esq bp-lateral"));
        const box = h("div", "painel-esq");
        box.setAttribute("aria-hidden", "true");
        box.append(h("span", "esq bp-resumo"), linha);
        raiz.replaceChildren(box);
        csvAtual = null;
    }
    function vazio(raiz) {
        if (carregando) { esqueleto(raiz); return; }
        const v = h("section", "graf-card painel-vazio");
        v.append(h("h3", "", carregando ? "Carregando os números…" : "O histórico ainda não está sendo registrado"),
            h("p", "", carregando ? "" : "Assim que o registro de eventos for ligado no servidor, o crescimento, o uso da rede e os mapas aparecem aqui, a partir daquele dia."));
        raiz.replaceChildren(v);
        csvAtual = null;
    }

    // Celular: período, "Exportar CSV" e o aviso de exemplo ficam no começo da própria tela (no computador moram no topo).
    function barraMovel() {
        const b = h("div", "painel-barra");
        const grupo = h("div", "periodo"); grupo.setAttribute("role", "group"); grupo.setAttribute("aria-label", "Período");
        for (const [dias, nome] of PERIODOS) {
            const x = h("button", "", nome); x.type = "button"; x.dataset.periodo = String(dias);
            x.setAttribute("aria-pressed", String(dias === periodo));
            x.addEventListener("click", () => { periodo = dias; try { localStorage.setItem(KEY, String(dias)); } catch { /* ok */ } pintarPeriodo(); desenhar(); });
            grupo.append(x);
        }
        const exp = h("button", "btn sm claro", "Exportar CSV"); exp.type = "button"; exp.disabled = !csvAtual;
        exp.addEventListener("click", exportar);
        b.append(grupo, exp);
        if (dados?.exemplo) { const chip = h("span", "chip-exemplo", "Dados de exemplo"); chip.dataset.dica = "Números inventados só para você ver o painel. Na conta real entram os números verdadeiros."; b.append(chip); }
        return b;
    }
    function desenhar() {
        if (!ligado || !atual || !TELAS[atual]) return;
        const raiz = el(TELAS[atual]);
        if (!raiz) return;
        if (atual !== "rede") soltarMapa();
        if (atual === "jornadas") telaJornadas(raiz);
        else if (!dados) vazio(raiz); else TELA_FN[atual](raiz);
        if (!document.documentElement.hasAttribute("data-desk")) {
            if (dados || atual === "jornadas") raiz.prepend(barraMovel());
            const exp = raiz.querySelector(".painel-barra .btn"); if (exp) exp.disabled = !csvAtual;
        }
        const exp = el("painelExportar");
        if (exp) exp.disabled = !csvAtual;
        if (el("painelExemplo")) el("painelExemplo").hidden = !dados?.exemplo;
    }

    // ---------- controles no cabeçalho ----------
    function montarControles() {
        const raiz = el("painelAcoes");
        if (!raiz || raiz.dataset.pronto) return;
        raiz.dataset.pronto = "1";
        const grupo = h("div", "periodo"); grupo.setAttribute("role", "group"); grupo.setAttribute("aria-label", "Período");
        for (const [dias, nome] of PERIODOS) {
            const b = h("button", "", nome); b.type = "button"; b.dataset.periodo = String(dias);
            b.addEventListener("click", () => { periodo = dias; try { localStorage.setItem(KEY, String(dias)); } catch { /* ok */ } pintarPeriodo(); desenhar(); });
            grupo.append(b);
        }
        const exp = h("button", "btn sm claro", "Exportar CSV"); exp.type = "button"; exp.id = "painelExportar";
        exp.addEventListener("click", exportar);
        const chip = h("span", "chip-exemplo", "Dados de exemplo"); chip.id = "painelExemplo"; chip.hidden = true;
        chip.dataset.dica = "Números inventados só para você ver o painel. Na conta real entram os números verdadeiros."; chip.tabIndex = 0;
        raiz.append(chip, grupo, exp);
        pintarPeriodo();
    }
    function pintarPeriodo() {
        for (const b of document.querySelectorAll("[data-periodo]")) b.setAttribute("aria-pressed", String(Number(b.dataset.periodo) === periodo));
    }
    function aoMudarTela(view) {
        atual = view;
        const desk = document.documentElement.hasAttribute("data-desk");
        const barra = el("painelAcoes");
        if (barra) barra.hidden = !(desk && TELAS[view]);
        desenhar();
    }

    function connect(session, backend) {
        ligado = true;
        journeyCache = new Map();
        journeyApi = backend ? days => backend.journeys(days) : async days => exemploJornadas(days);
        montarControles();
        const api = backend ? (typeof backend.metrics === "function" ? backend : null) : { metrics: async () => exemplo() };
        carregando = Boolean(api);
        dados = null;
        const onFila = ev => { pendencias.apoio = ev.detail?.pendentes ?? 0; if (atual === "inicio") desenhar(); };
        document.addEventListener("tc:apoio-fila", onFila);
        const onDesk = () => aoMudarTela(window.appShell?.view ?? atual);
        document.addEventListener("tc:desk", onDesk);
        off.push(window.appShell.onView(view => aoMudarTela(view)), () => document.removeEventListener("tc:apoio-fila", onFila), () => document.removeEventListener("tc:desk", onDesk));
        aoMudarTela(window.appShell.view);
        if (api) {
            api.metrics().then(d => { if (ligado) { dados = d; carregando = false; desenhar(); } }).catch(() => { if (ligado) { dados = null; carregando = false; desenhar(); } });
        } else { carregando = false; desenhar(); }
        return () => {
            ligado = false;
            soltarMapa();
            journeyApi = null;
            journeyCache = new Map();
            off.forEach(f => f()); off = [];
            for (const id of Object.values(TELAS)) el(id)?.replaceChildren();
            if (el("painelAcoes")) el("painelAcoes").hidden = true;
        };
    }
    // A presença chega a cada poucos segundos: só troca o resumo e o "Precisa de atenção", e só se algo mudou.
    // Redesenhar a tela inteira fechava a dica do gráfico e a tabela aberta e recriava os gráficos à toa.
    function trocarParte(parte, novo) {
        const raiz = el(TELAS.inicio);
        const velho = raiz?.querySelector(`[data-parte="${parte}"]`);
        if (!velho || !dados) { desenhar(); return; }
        novo.dataset.parte = parte;
        novo.style.gridColumn = velho.style.gridColumn;
        velho.replaceWith(novo);
    }
    function definirAgora(a) {
        if (JSON.stringify(a) === JSON.stringify(agora)) return;
        agora = a;
        if (atual !== "inicio" || !dados) { if (atual === "inicio") desenhar(); return; }
        const cad = [...Object.keys(PAPEIS)].map(k => fatia(dados[k]));
        const cadAnt = [...Object.keys(PAPEIS)].map(k => antes(dados[k]));
        trocarParte("resumo", resumoCard(cad, cadAnt));
    }
    function definirPendencias(p) {
        const novo = { ...pendencias, ...p };
        if (JSON.stringify(novo) === JSON.stringify(pendencias)) return;
        pendencias = novo;
        if (atual !== "inicio" || !dados) { if (atual === "inicio") desenhar(); return; }
        trocarParte("pendencias", pendenciasCard());
    }

    window.TCPainel = { connect, definirPendencias, definirAgora };
})();
