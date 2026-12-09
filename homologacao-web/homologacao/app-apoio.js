// Rede de Apoio: status da candidatura, "Minha empresa", botão Ajuda do vendedor e fila do Super Admin.
// Empresas com endereço fixo (escritório, oficina, loja). Não é para quem vende na rua.
(() => {
    "use strict";
    const el = id => document.getElementById(id);
    const sh = () => window.appShell;
    const h = (tag, cls, texto) => { const n = document.createElement(tag); if (cls) n.className = cls; if (texto != null) n.textContent = texto; return n; };
    const ESCOPO = { km: "Perto da empresa", cidade: "Só na cidade", estado: "No estado todo", brasil: "O Brasil todo" };
    const AREAS_TESTE = ["Contabilidade", "Oficina mecânica"];

    // ---------- acesso aos dados: banco real ou memória (perfis de teste) ----------
    function real(client) {
        const rpc = async (nome, args) => {
            const { data, error } = await client.rpc(nome, args);
            if (error) throw new Error(error.message || "Não deu certo. Tente de novo.");
            return data;
        };
        return {
            status: () => rpc("app_support_status"),
            accepting: on => rpc("app_support_accepting", { p_on: on }),
            nearby: (area, p) => rpc("app_support_nearby", { p_area: area, p_lat: p.lat ?? null, p_lng: p.lng ?? null, p_city: p.city ?? null, p_uf: p.uf ?? null }),
            areas: () => rpc("app_support_areas"),
            adminList: () => rpc("app_admin_support", { p_action: "list", p_data: {} }),
            adminAct: (acao, dados) => rpc("app_admin_support", { p_action: acao, p_data: dados }),
        };
    }
    const memoria = { status: "approved", accepting: true, company_name: "Contábil Exemplo", whatsapp: "11999990000", areas: AREAS_TESTE, city: "São Paulo", uf: "SP", scope: "brasil", radius_km: null, review_note: null };
    const fila = [
        { id: "d-a", company_name: "Seguros Boa Estrada", cnpj: "11.222.333/0001-81", areas: ["Seguros"], city: "Campinas", uf: "SP", scope: "estado", status: "pending", responsible: "Ana Lima", email: "ana@exemplo.com" },
        { id: "d-b", company_name: "Oficina do Beto", cnpj: "45.723.174/0001-10", areas: ["Oficina mecânica"], city: "São Paulo", uf: "SP", scope: "km", radius_km: 5, status: "approved", responsible: "Beto", email: "beto@exemplo.com" },
    ];
    function demo() {
        return {
            status: async () => ({ ...memoria }),
            accepting: async on => { memoria.accepting = on; return { ...memoria }; },
            nearby: async area => [
                { id: "d1", company_name: "Contábil Exemplo", whatsapp: "11999990000", areas: ["Contabilidade"], city: "São Paulo", uf: "SP", scope: "brasil", distance_km: 2.3 },
                { id: "d2", company_name: "Oficina do Beto", whatsapp: "11988887777", areas: ["Oficina mecânica"], city: "São Paulo", uf: "SP", scope: "km", radius_km: 5, distance_km: 3.1 },
            ].filter(x => x.areas.some(a => a.toLowerCase().startsWith(area.slice(0, 4).replace("-", " ")))) ,
            areas: async () => [{ slug: "contabilidade", label: "Contabilidade" }, { slug: "oficina-mecanica", label: "Oficina mecânica" }, { slug: "advocacia", label: "Advocacia" }, { slug: "seguros", label: "Seguros" }],
            adminList: async () => fila,
            adminAct: async (acao, d) => { const e = fila.find(x => x.id === d.id); if (e) e.status = acao === "approve" ? "approved" : "rejected"; return true; },
        };
    }

    const soDigitos = s => String(s ?? "").replace(/\D/g, "");
    const zap = (numero, texto) => {
        let n = soDigitos(numero);
        if (!n.startsWith("55")) n = "55" + n;
        return "https://wa.me/" + n + "?text=" + encodeURIComponent(texto);
    };
    const alcance = e => e.scope === "km" ? "Atende até " + e.radius_km + " km" : ESCOPO[e.scope] ?? "";
    const dist = e => e.distance_km != null ? "a " + String(e.distance_km).replace(".", ",") + " km" : e.scope === "brasil" ? "atende o Brasil todo" : e.scope === "estado" ? "atende o estado todo" : "atende sua cidade";

    // ---------- 1. status da candidatura (tela cheia, antes de entrar nas abas) ----------
    function abrirStatus(ctx) {
        const api = ctx.demo ? demo() : real(ctx.client);
        let raiz = el("apoioStatus");
        if (!raiz) { raiz = h("main", "onb"); raiz.id = "apoioStatus"; document.body.append(raiz); }
        raiz.hidden = false;
        raiz.replaceChildren(h("p", "onb-sobre", "Carregando…"));
        const sair = async () => { if (ctx.sair) ctx.sair(); else { await ctx.client?.auth.signOut({ scope: "local" }); location.reload(); } };
        const pintar = e => {
            if (e?.status === "approved" && !ctx.demo) { raiz.hidden = true; ctx.recarregar?.(); return; }
            const recusada = e?.status === "rejected";
            const topo = h("div", "onb-topo");
            const bs = h("button", "onb-link", "Sair");
            bs.type = "button"; bs.addEventListener("click", sair);
            topo.append(bs);
            const passo = (estado, titulo, texto) => {
                const li = h("li", "apoio-passo");
                li.dataset.estado = estado;
                const marca = h("span", "apoio-marca", estado === "feito" ? "✓" : estado === "agora" ? "●" : "○");
                marca.setAttribute("aria-hidden", "true");
                const tx = h("div");
                tx.append(h("b", "", titulo), h("p", "", texto));
                const ph = h("span", "sr", estado === "feito" ? "Feito. " : estado === "agora" ? "Agora. " : "Depois. ");
                li.append(marca, ph, tx);
                return li;
            };
            const lista = h("ol", "apoio-linha");
            lista.append(
                passo("feito", "Cadastro enviado", "Recebemos os dados de " + (e?.company_name || "sua empresa") + "."),
                passo(recusada ? "feito" : "agora", recusada ? "Não deu pra aprovar agora" : "Em verificação", recusada ? "Veja o recado da equipe abaixo." : "A equipe confere se a empresa existe e está funcionando. Pode ser que a gente entre em contato."),
                passo("depois", "Entrar na rede", "Aprovada, sua empresa aparece para quem vende na rua pedir ajuda."),
            );
            const corpo = h("section", "onb-corpo");
            const titulo = h("h1", "onb-titulo", recusada ? "Precisamos conversar" : "Sua empresa está em verificação");
            corpo.append(titulo);
            if (recusada && e.review_note) { const n = h("p", "aviso", e.review_note); n.setAttribute("role", "status"); corpo.append(n); }
            corpo.append(lista);
            const fala = h("a", "btn claro cheio", "Falar com a gente");
            fala.href = "/contato"; fala.target = "_blank"; fala.rel = "noopener";
            const atual = h("button", "btn brand cheio", "Ver se já foi aprovada");
            atual.type = "button";
            atual.addEventListener("click", async () => { atual.disabled = true; try { pintar(await api.status()); } catch { atual.disabled = false; } });
            corpo.append(atual, fala);
            raiz.replaceChildren(topo, corpo);
            corpo.setAttribute("tabindex", "-1"); corpo.focus({ preventScroll: true });
        };
        api.status().then(e => pintar(ctx.demo ? { ...e, status: "pending" } : e)).catch(() => raiz.replaceChildren(h("p", "aviso", "Não deu pra carregar agora. Atualize a página.")));
    }

    // ---------- 2. aba "Minha empresa" ----------
    function conectarEmpresa(ctx) {
        const api = ctx.demo ? demo() : real(ctx.client);
        const sec = document.querySelector('.telas > [data-view="empresa"]');
        if (!sec) return () => {};
        let ativo = true;
        const pintar = e => {
            if (!ativo) return;
            const chave = h("button", "apoio-chave");
            chave.type = "button";
            chave.setAttribute("role", "switch");
            chave.setAttribute("aria-checked", String(!!e.accepting));
            chave.dataset.on = e.accepting ? "1" : "0";
            const ico = h("span", "apoio-chave-ico"); ico.append(sh().icon(e.accepting ? "i-check" : "i-fechar"));
            const tx = h("span", "apoio-chave-tx");
            tx.append(h("b", "", "Estou aceitando novos clientes"), h("span", "", e.accepting ? "Sim. Os vendedores veem sua empresa." : "Não. Sua empresa fica fora da lista."));
            chave.append(ico, tx);
            chave.addEventListener("click", async () => {
                chave.disabled = true;
                try { pintar(await api.accepting(!e.accepting)); } catch (x) { sh().toast(x.message, true); chave.disabled = false; }
            });
            const nota = h("p", "tela-sub", "Desligado, a empresa some da lista de ajuda. Ligue quando quiser: serve para férias ou época de muito trabalho.");
            const previa = h("article", "cartao apoio-previa");
            previa.append(h("h3", "secao-titulo", "Como os vendedores te veem"), h("b", "", e.company_name), h("p", "", (e.areas ?? []).join(", ")), h("p", "", alcance(e) + (e.city ? " · " + e.city + "/" + e.uf : "")));
            const zapb = h("span", "selo no-marca", "Chamar no WhatsApp"); previa.append(zapb);
            sec.replaceChildren(h("h2", "tela-titulo", "Minha empresa"), chave, nota, previa);
        };
        api.status().then(pintar).catch(() => sec.replaceChildren(h("p", "aviso", "Não deu pra carregar agora.")));
        return () => { ativo = false; sec.replaceChildren(); };
    }

    // ---------- 3. botão Ajuda do vendedor ----------
    async function cidadeUf(lat, lng) {
        try {
            const r = await fetch("https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=10&accept-language=pt-BR&lat=" + lat + "&lon=" + lng);
            const j = await r.json();
            const a = j.address ?? {};
            const uf = (a["ISO3166-2-lvl4"] ?? "").split("-")[1] ?? null;
            return { city: a.city ?? a.town ?? a.village ?? a.municipality ?? null, uf };
        } catch { return {}; }
    }

    function ligarAjuda(ctx) {
        const api = ctx.demo ? demo() : real(ctx.client);
        const botao = el("topAjuda");
        if (!botao) return () => {};
        botao.hidden = false;
        const corpo = el("apoioFolha");
        const abrir = async () => {
            sh().sheet.open("apoio", "Você precisa de ajuda com o quê?");
            corpo.replaceChildren(h("p", "tela-sub", "Carregando…"));
            let areas = [];
            try { areas = await api.areas(); } catch { corpo.replaceChildren(h("p", "aviso", "Não deu pra carregar agora.")); return; }
            const grade = h("div", "apoio-areas");
            for (const a of areas) {
                const b = h("button", "btn claro cheio", a.label); b.type = "button";
                b.addEventListener("click", () => buscar(a));
                grade.append(b);
            }
            corpo.replaceChildren(h("p", "tela-sub", "Escolha uma área. A gente mostra as empresas mais perto de você."), grade);
        };
        const buscar = async area => {
            sh().sheet.open("apoio", area.label);
            corpo.replaceChildren(h("p", "tela-sub", "Procurando perto de você…"));
            let pos = {};
            try { const [lat, lng] = await ctx.ler(); pos = { lat, lng, ...(await cidadeUf(lat, lng)) }; } catch { /* sem GPS: só quem atende cidade/estado/Brasil, se der */ }
            let lista = [];
            try { lista = await api.nearby(area.slug, pos); } catch (x) { corpo.replaceChildren(h("p", "aviso", x.message)); return; }
            const voltar = h("button", "btn claro cheio", "Escolher outra área"); voltar.type = "button"; voltar.addEventListener("click", abrir);
            if (!lista.length) { corpo.replaceChildren(h("p", "aviso", "Ainda não tem ninguém dessa área perto de você. A rede está crescendo."), voltar); return; }
            const itens = lista.map(e => {
                const c = h("article", "cartao apoio-resultado");
                const a = h("a", "btn brand cheio", "Chamar no WhatsApp");
                a.href = zap(e.whatsapp, "Oi! Vi vocês no Tá Chegando e preciso de ajuda com " + area.label.toLowerCase() + ".");
                a.target = "_blank"; a.rel = "noopener";
                c.append(h("b", "", e.company_name), h("p", "", (e.areas ?? []).join(", ")), h("p", "tela-sub", dist(e)), a);
                return c;
            });
            corpo.replaceChildren(h("h3", "secao-titulo", "Mais perto de você"), ...itens, voltar);
        };
        botao.addEventListener("click", abrir);
        return () => { botao.hidden = true; botao.removeEventListener("click", abrir); };
    }

    // ---------- 4. Super Admin: fila de candidaturas ----------
    function admin(client) {
        const raiz = el("adminApoio");
        if (!raiz) return () => {};
        const api = client ? real(client) : demo();
        let ativo = true, filtro = "pending";
        const NOMES = { pending: "Em verificação", approved: "Aprovadas", rejected: "Recusadas" };
        const carregar = async () => {
            let lista = [];
            try { lista = await api.adminList(); } catch { lista = []; }
            if (!ativo) return;
            const f = h("div", "filtros"); f.setAttribute("role", "group"); f.setAttribute("aria-label", "Filtrar empresas");
            for (const k of Object.keys(NOMES)) {
                const b = h("button", "filtro", NOMES[k] + " (" + lista.filter(x => x.status === k).length + ")");
                b.type = "button"; b.setAttribute("aria-pressed", String(filtro === k));
                b.addEventListener("click", () => { filtro = k; carregar(); });
                f.append(b);
            }
            const cards = lista.filter(x => x.status === filtro).map(e => {
                const c = h("article", "cartao");
                c.append(h("b", "", e.company_name), h("p", "", "CNPJ " + e.cnpj + " · " + (e.responsible || e.email || "")), h("p", "", (e.areas ?? []).join(", ") + " · " + (e.city || "") + "/" + (e.uf || "") + " · " + (ESCOPO[e.scope] ?? "")));
                if (e.site) c.append(h("p", "", e.site));
                const acoes = h("div", "form-acoes");
                const mk = (txt, cls, acao) => {
                    const b = h("button", "btn " + cls, txt); b.type = "button";
                    b.addEventListener("click", async () => {
                        const note = acao === "reject" ? window.prompt("Recado para a empresa (opcional)") : null;
                        if (acao === "reject" && note === null) return;
                        b.disabled = true;
                        try { await api.adminAct(acao, { id: e.id, note }); sh().toast(acao === "approve" ? "Empresa aprovada." : "Empresa recusada."); } catch (x) { sh().toast(x.message, true); }
                        carregar();
                    });
                    return b;
                };
                if (e.status !== "approved") acoes.append(mk("Aprovar", "brand", "approve"));
                if (e.status !== "rejected") acoes.append(mk("Recusar", "claro", "reject"));
                c.append(acoes);
                return c;
            });
            raiz.replaceChildren(h("h3", "secao-titulo", "Rede de Apoio"), f, ...(cards.length ? cards : [h("p", "tela-sub", "Nenhuma empresa aqui.")]));
        };
        carregar();
        return () => { ativo = false; raiz.replaceChildren(); };
    }

    window.TCApoio = { abrirStatus, conectarEmpresa, ligarAjuda, admin };
})();
