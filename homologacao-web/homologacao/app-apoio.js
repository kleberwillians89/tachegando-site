// Rede de Apoio: status da candidatura, "Minha empresa", botão Ajuda do vendedor e fila do Super Admin.
// Empresas com endereço fixo (escritório, oficina, loja). Não é para quem vende na rua.
(() => {
    "use strict";
    const el = id => document.getElementById(id);
    const sh = () => window.appShell;
    const h = (tag, cls, texto) => { const n = document.createElement(tag); if (cls) n.className = cls; if (texto != null) n.textContent = texto; return n; };
    // Monta um nó com filhos (texto vira nó de texto).
    const n = (tag, cls, ...filhos) => { const no = h(tag, cls); no.append(...filhos.flat().filter(f => f != null && f !== false)); return no; };
    const ic = id => sh().icon(id);
    // Foto da empresa (JPEG em base64, vinda do servidor ou escolhida agora). Sem foto, fica o ícone de prédio.
    const fotoUrl = f => !f ? "" : /^data:/.test(f) ? f : "data:image/jpeg;base64," + f;
    const iconeEmpresa = (e, nome) => {
        const no = n("span", "apoio-emp-ico", ic("i-predio"));
        const url = fotoUrl(e?.photo);
        if (url) { const img = h("img"); img.alt = ""; img.src = url; no.classList.add("com-foto"); no.replaceChildren(img); }
        return no;
    };
    // Quadrada 256 px (recorte central) em JPEG, o mesmo formato das fotos do vendedor e do cliente.
    async function prepararFoto(file) {
        if (!/^image\/(jpeg|png|webp)$/.test(file.type)) throw Error("Escolha uma foto em JPEG, PNG ou WebP.");
        let bitmap;
        try {
            bitmap = await createImageBitmap(file);
            const lado = Math.min(bitmap.width, bitmap.height);
            const canvas = document.createElement("canvas");
            canvas.width = canvas.height = 256;
            const c = canvas.getContext("2d");
            c.fillStyle = "#fff"; c.fillRect(0, 0, 256, 256);
            c.drawImage(bitmap, (bitmap.width - lado) / 2, (bitmap.height - lado) / 2, lado, lado, 0, 0, 256, 256);
            return canvas.toDataURL("image/jpeg", 0.85);
        } catch { throw Error("Não foi possível abrir a foto."); } finally { bitmap?.close(); }
    }
    // .aviso é verde (deu certo) por padrão: erro fica tomate, informação fica neutra.
    const erro = no => { no.dataset.erro = "true"; no.setAttribute("role", "alert"); return no; };
    const info = no => { no.dataset.info = "true"; return no; };
    const ESCOPO = { km: "Perto da empresa", cidade: "Só na cidade", estado: "No estado todo", brasil: "O Brasil todo" };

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
            visit: on => rpc("app_support_visit", { p_on: on ?? null }),
            photo: foto => rpc("app_support_save_photo", { p_photo: foto ? foto.replace(/^data:image\/jpeg;base64,/, "") : null }),
            nearby: (area, p) => rpc("app_support_nearby", { p_area: area, p_lat: p.lat ?? null, p_lng: p.lng ?? null, p_city: p.city ?? null, p_uf: p.uf ?? null }),
            areas: () => rpc("app_support_areas"),
            adminList: () => rpc("app_admin_support", { p_action: "list", p_data: {} }),
            adminAct: (acao, dados) => rpc("app_admin_support", { p_action: acao, p_data: dados }),
        };
    }
    const AREAS_DEMO = [
        { slug: "contabilidade", label: "Contabilidade" }, { slug: "advocacia", label: "Advocacia" }, { slug: "marketing", label: "Marketing" },
        { slug: "seguros", label: "Seguros" }, { slug: "planos-de-saude", label: "Planos de saúde" }, { slug: "oficina-mecanica", label: "Oficina mecânica" },
    ];
    const memoria = {
        status: "approved", accepting: true, visit_enabled: false, company_name: "Contábil Exemplo", cnpj: "11222333000181", whatsapp: "11999990000",
        site: "contabilexemplo.com.br", areas: ["contabilidade"], address: "Avenida Paulista, 1000 - Bela Vista", city: "São Paulo", uf: "SP",
        scope: "brasil", radius_km: null, review_note: null, created_at: Date.now() - 2 * 864e5,
    };
    const fila = [
        { id: "d-a", company_name: "Seguros Boa Estrada", cnpj: "11222333000181", areas: ["seguros"], city: "Campinas", uf: "SP", scope: "estado", status: "pending", responsible: "Ana Lima", email: "ana@exemplo.com" },
        { id: "d-b", company_name: "Oficina do Beto", cnpj: "45723174000110", areas: ["oficina-mecanica"], city: "São Paulo", uf: "SP", scope: "km", radius_km: 5, status: "approved", responsible: "Beto", email: "beto@exemplo.com" },
        { id: "d-c", company_name: "Contabilidade Prado", cnpj: "33444555000190", areas: ["contabilidade"], city: "Guarulhos", uf: "SP", scope: "cidade", status: "pending", responsible: "Marina Prado", email: "contato@pradocontabil.com.br" },
        { id: "d-d", company_name: "Vitrine Digital", cnpj: "22333444000155", areas: ["marketing"], city: "São Paulo", uf: "SP", scope: "brasil", status: "rejected", responsible: "Caio Souza", email: "caio@vitrinedigital.com.br", review_note: "O CNPJ não confere." },
    ];
    function demo() {
        return {
            status: async () => ({ ...memoria }),
            accepting: async on => { memoria.accepting = on; return { ...memoria }; },
            visit: async on => { if (on !== undefined) memoria.visit_enabled = on; return memoria.visit_enabled; },
            photo: async foto => { memoria.photo = foto || null; },
            nearby: async area => [
                { id: "d1", photo: memoria.photo || null, company_name: "Contábil Exemplo", whatsapp: "11999990000", slug: "contabilidade", areas: ["Contabilidade"], city: "São Paulo", uf: "SP", scope: "brasil", distance_km: 2.3 },
                { id: "d2", company_name: "Oficina do Beto", whatsapp: "11988887777", slug: "oficina-mecanica", areas: ["Oficina mecânica"], city: "São Paulo", uf: "SP", scope: "km", radius_km: 5, distance_km: 3.1, visit: { address: "Avenida Paulista, 1000", lat: -23.565, lng: -46.652 } },
            ].filter(x => x.slug === area),
            areas: async () => AREAS_DEMO,
            adminList: async () => fila,
            adminAct: async (acao, d) => { const e = fila.find(x => x.id === d.id); if (e) e.status = acao === "approve" ? "approved" : "rejected"; return true; },
        };
    }

    const soDigitos = s => String(s ?? "").replace(/\D/g, "");
    const zap = (numero, texto) => {
        let num = soDigitos(numero);
        if (!num.startsWith("55")) num = "55" + num;
        return "https://wa.me/" + num + "?text=" + encodeURIComponent(texto);
    };
    const cnpjFmt = v => soDigitos(v).replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5");
    const foneFmt = v => { const d = soDigitos(v).replace(/^55(?=\d{10,11}$)/, ""); return d.length === 11 ? `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}` : d.length === 10 ? `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}` : v; };
    const dataFmt = ms => ms ? new Date(ms).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" }) : "";
    const alcance = e => e.scope === "km" ? "Até " + e.radius_km + " km da empresa" : ({ cidade: "Toda a cidade de " + (e.city || "—"), estado: "Todo o estado (" + (e.uf || "—") + ")", brasil: "O Brasil todo" })[e.scope] ?? "";
    const dist = e => e.distance_km != null ? "a " + String(e.distance_km).replace(".", ",") + " km" : e.scope === "brasil" ? "atende o Brasil todo" : e.scope === "estado" ? "atende o estado todo" : "atende sua cidade";
    // Nomes das áreas (o banco guarda o código, ex.: "oficina-mecanica").
    async function rotulos(api, lista) {
        let todas = [];
        try { todas = await api.areas(); } catch { /* sem a lista, mostra o código mesmo */ }
        return (lista ?? []).map(slug => todas.find(a => a.slug === slug)?.label ?? slug);
    }
    // Cartão com os dados da empresa (status e Minha empresa).
    function cartaoEmpresa(e, nomes, { selo } = {}) {
        const marca = n("span", "apoio-emp-ico", ic("i-predio"));
        marca.setAttribute("aria-hidden", "true");
        const tx = n("div", "apoio-emp-tx",
            n("b", "apoio-emp-nome", e.company_name || "Sua empresa"),
            n("span", "apoio-emp-meta", [e.city, e.uf].filter(Boolean).join("/")));
        const topo = n("div", "apoio-emp-topo", marca, tx, selo || null);
        const chips = n("div", "apoio-tags", nomes.map(nome => n("span", "apoio-tag", nome)));
        return n("article", "apoio-emp", topo, chips);
    }

    // ---------- 1. status da candidatura (tela cheia, antes de entrar nas abas) ----------
    function abrirStatus(ctx) {
        const api = ctx.demo ? demo() : real(ctx.client);
        let raiz = el("apoioStatus");
        if (!raiz) { raiz = h("main", "onb apoio-st"); raiz.id = "apoioStatus"; document.body.append(raiz); }
        raiz.hidden = false;
        raiz.replaceChildren(n("section", "onb-corpo", n("p", "onb-nota apoio-carregando", "Carregando…")));
        const sair = async () => { if (ctx.sair) ctx.sair(); else { await ctx.client?.auth.signOut({ scope: "local" }); location.reload(); } };

        const pintar = async (e, aviso) => {
            if (e?.status === "approved" && !ctx.demo) { raiz.hidden = true; ctx.recarregar?.(); return; }
            const recusada = e?.status === "rejected";
            const nomes = await rotulos(api, e?.areas);

            const bsair = h("button", "link-btn", "Sair");
            bsair.type = "button"; bsair.addEventListener("click", sair);
            const marcaTopo = n("span", "apoio-st-marca", ic("i-boia"), "Rede de Apoio");
            const topo = n("header", "onb-topo", marcaTopo, bsair);

            const selo = n("span", "apoio-st-selo" + (recusada ? " recusada" : ""), ic(recusada ? "i-alerta" : "i-relogio"));
            selo.setAttribute("aria-hidden", "true");
            const titulo = h("h1", "apoio-st-titulo");
            if (recusada) titulo.textContent = "Não deu pra aprovar agora";
            else titulo.append("Sua empresa está em ", n("span", "sublinhado", "verificação"));
            const lede = h("p", "apoio-st-lede", recusada
                ? "A equipe deixou um recado. Fale com a gente para entender e tentar de novo."
                : "A equipe confere se a empresa existe e está funcionando. Assim que terminar, você fica sabendo por aqui.");
            const heroi = n("div", "apoio-st-heroi", selo, n("p", "onb-sobre", recusada ? "Cadastro recusado" : "Em verificação"), titulo, lede);

            const recado = recusada && e.review_note
                ? n("div", "apoio-recado", n("span", "apoio-recado-ico", ic("i-chat")), n("div", "", n("b", "", "Recado da equipe"), n("p", "", e.review_note)))
                : null;
            if (recado) recado.setAttribute("role", "status");

            const passo = (estado, titulo, texto, icone) => {
                const li = n("li", "", n("span", "bola", icone ? ic(icone) : null), n("div", "", n("b", "", titulo), n("span", "", texto)));
                li.dataset.estado = estado;
                li.prepend(h("span", "sr", estado === "feito" ? "Feito: " : estado === "agora" ? "Agora: " : estado === "recusada" ? "Recusado: " : "Depois: "));
                return li;
            };
            const enviado = e?.created_at ? "Enviado em " + dataFmt(e.created_at) + "." : "Recebemos seus dados.";
            const linha = n("ol", "linha-tempo",
                passo("feito", "Cadastro enviado", enviado, "i-check"),
                recusada
                    ? passo("recusada", "Verificação", "Não deu pra aprovar desta vez.", "i-fechar")
                    : passo("agora", "Em verificação", "Pode ser que a gente entre em contato.", "i-relogio"),
                passo("depois", "Entrar na rede", "Os vendedores perto de você passam a te encontrar.", null));
            const cartaoLinha = n("section", "apoio-bloco", n("h2", "apoio-bloco-tit", "Andamento"), linha);

            const contato = e?.whatsapp && !recusada
                ? n("p", "apoio-st-nota", ic("i-chat"), "Se precisar, a gente chama no WhatsApp " + foneFmt(e.whatsapp) + ".")
                : null;

            const corpo = n("section", "onb-corpo apoio-st-corpo", heroi, recado,
                cartaoEmpresa(e ?? {}, nomes, { selo: n("span", "selo " + (recusada ? "erro" : "alerta"), recusada ? "Recusada" : "Em análise") }),
                cartaoLinha, contato);
            corpo.tabIndex = -1;

            const msg = n("p", "apoio-st-msg", aviso || "");
            msg.setAttribute("role", "status");
            msg.hidden = !aviso;
            const fala = h("a", "btn " + (recusada ? "brand" : "claro") + " cheio", "Falar com a gente");
            fala.href = "https://wa.me/5511919208046?text=" + encodeURIComponent("Oi! Minha empresa está em verificação no Tá Chegando."); fala.target = "_blank"; fala.rel = "noopener";
            const atual = h("button", "btn brand cheio", "Ver se já foi aprovada");
            atual.type = "button";
            atual.addEventListener("click", async () => {
                atual.disabled = true; atual.textContent = "Conferindo…";
                try {
                    const novo = await api.status();
                    await pintar(ctx.demo ? { ...novo, status: "pending" } : novo, novo?.status === "approved" ? "" : "Ainda está em verificação. A gente avisa quando terminar.");
                } catch { atual.disabled = false; atual.textContent = "Ver se já foi aprovada"; }
            });
            const rodape = n("footer", "onb-rodape", msg, recusada ? null : atual, fala);
            raiz.replaceChildren(topo, corpo, rodape);
            if (!aviso) corpo.focus({ preventScroll: true });
        };
        api.status().then(e => pintar(ctx.demo ? { ...e, status: "pending" } : e))
            .catch(() => raiz.replaceChildren(n("section", "onb-corpo", erro(n("p", "aviso", "Não deu pra carregar agora. Atualize a página.")))));
    }

    // ---------- 2. aba "Minha empresa" ----------
    function conectarEmpresa(ctx) {
        const api = ctx.demo ? demo() : real(ctx.client);
        const sec = document.querySelector('.telas > [data-view="empresa"]');
        if (!sec) return () => {};
        let ativo = true;
        let nomes = [];
        let comoAberto = null;
        let visita;
        const pintar = e => {
            if (!ativo) return;
            if (comoAberto === null) {
                const chaveVisto = "tc_apoio_como:" + (e.user_id ?? "demo");
                try { comoAberto = localStorage.getItem(chaveVisto) !== "1"; localStorage.setItem(chaveVisto, "1"); } catch { comoAberto = true; }
            }
            const ligado = !!e.accepting;

            const selo = n("span", "selo ok apoio-verificada", ic("i-check"), "Verificada");
            const heroi = cartaoEmpresa(e, nomes, { selo });
            heroi.classList.add("apoio-emp-heroi");
            const verDados = n("button", "btn claro sm apoio-ver-dados", ic("i-documento"), "Ver dados");
            verDados.type = "button";
            verDados.setAttribute("aria-label", "Ver dados da empresa");
            heroi.querySelector(".apoio-tags").append(verDados);

            // Chave grande: aceitando novos clientes.
            const chave = n("button", "apoio-chave",
                n("span", "apoio-chave-tx", n("b", "", "Aceitando novos clientes"),
                    n("span", "", ligado ? "Sim. Sua empresa aparece na lista de ajuda." : "Não. Sua empresa está fora da lista por enquanto.")),
                n("span", "apoio-trilho", n("span", "apoio-bolinha")));
            chave.type = "button";
            chave.setAttribute("role", "switch");
            chave.setAttribute("aria-checked", String(ligado));
            chave.dataset.on = ligado ? "1" : "0";
            chave.addEventListener("click", async () => {
                chave.disabled = true;
                try { pintar(await api.accepting(!ligado)); sh().toast(!ligado ? "Pronto: você está recebendo novos clientes." : "Pausado: sua empresa saiu da lista."); }
                catch (x) { sh().toast(x.message, true); chave.disabled = false; }
            });
            const cartaoChave = n("section", "apoio-chave-cartao", chave,
                n("p", "apoio-chave-nota", "Desligue nas férias ou quando estiver com muito trabalho. Ligue de novo quando quiser."));

            const receber = n("button", "apoio-chave",
                n("span", "apoio-chave-tx", n("b", "", "Atendo no meu endereço"),
                    n("span", "", visita ? "O endereço aparece no botão Como chegar." : "O endereço fica oculto na lista de ajuda.")),
                n("span", "apoio-trilho", n("span", "apoio-bolinha")));
            receber.type = "button";
            receber.setAttribute("role", "switch");
            receber.setAttribute("aria-checked", String(Boolean(visita)));
            receber.dataset.on = visita ? "1" : "0";
            receber.addEventListener("click", async () => {
                receber.disabled = true;
                try {
                    visita = await api.visit(!visita);
                    pintar(e);
                    sh().toast(visita ? "Atendimento presencial ativado." : "Endereço ocultado da lista de ajuda.");
                } catch {
                    sh().toast("Não foi possível alterar o atendimento presencial.", true);
                    receber.disabled = false;
                }
            });
            const cartaoReceber = visita === undefined ? null : n("section", "apoio-chave-cartao", receber,
                n("p", "apoio-chave-nota", "Ative se quiser mostrar aos vendedores o endereço cadastrado e como chegar."));

            // Prévia: igual ao cartão que o vendedor vê no botão Ajuda.
            const previaBotao = n("span", "btn brand cheio apoio-previa-btn", ic("i-chat"), "Chamar no WhatsApp");
            previaBotao.setAttribute("aria-hidden", "true");
            const previa = n("article", "apoio-previa" + (ligado ? "" : " apagada"),
                n("div", "apoio-previa-topo",
                    iconeEmpresa(e),
                    n("div", "apoio-emp-tx", n("b", "apoio-emp-nome", e.company_name), n("span", "apoio-emp-meta", nomes.join(" · ")))),
                n("p", "apoio-previa-dist", ic("i-pino"), e.scope === "brasil" ? "Atende o Brasil todo" : e.scope === "estado" ? "Atende o estado todo" : e.scope === "cidade" ? "Atende a cidade toda" : "a 1,2 km do vendedor"),
                previaBotao,
                visita ? n("span", "btn claro cheio apoio-previa-btn", ic("i-pino"), "Como chegar") : null,
                ligado ? null : n("span", "apoio-previa-faixa", "Fora da lista agora"));

            // Foto da empresa: aparece no cartão que o vendedor vê. Sem foto, fica o ícone.
            const entrada = h("input"); entrada.type = "file"; entrada.accept = "image/jpeg,image/png,image/webp"; entrada.hidden = true;
            const trocar = h("button", "btn claro cheio", e.photo ? "Trocar foto" : "Adicionar foto"); trocar.type = "button";
            const tirar = e.photo ? h("button", "link-btn", "Remover foto") : null; if (tirar) tirar.type = "button";
            const gravar = async foto => {
                trocar.disabled = true; if (tirar) tirar.disabled = true;
                try { await api.photo(foto); sh().toast(foto ? "Foto salva. Já aparece para os vendedores." : "Foto removida."); pintar({ ...e, photo: foto || null }); }
                catch (x) { sh().toast(x.message || "Não foi possível salvar a foto.", true); trocar.disabled = false; if (tirar) tirar.disabled = false; }
            };
            trocar.addEventListener("click", () => entrada.click());
            entrada.addEventListener("change", async () => {
                const arquivo = entrada.files?.[0]; entrada.value = "";
                if (!arquivo) return;
                try { await gravar(await prepararFoto(arquivo)); } catch (x) { sh().toast(x.message, true); }
            });
            if (tirar) tirar.addEventListener("click", () => gravar(null));
            const cartaoFoto = n("div", "apoio-foto-acoes", trocar, tirar, entrada);

            // Dados da empresa.
            const linha = (icone, rotulo, valor) => n("div", "linha", n("span", "linha-ico", ic(icone)), n("span", "linha-tx", rotulo), n("span", "linha-valor", valor || "—"));
            const dados = n("div", "grupo apoio-dados",
                linha("i-chat", "WhatsApp", foneFmt(e.whatsapp)),
                linha("i-pino", "Endereço", [e.address, [e.city, e.uf].filter(Boolean).join("/")].filter(Boolean).join(", ")),
                linha("i-mira", "Atende", alcance(e)),
                linha("i-documento", "Documento", e.cnpj ? cnpjFmt(e.cnpj) : "CPF cadastrado"),
                e.site ? linha("i-globo", "Site", e.site) : null);
            const mudar = h("a", "link-btn apoio-mudar", "Precisa mudar algum dado? Fale com a gente");
            mudar.href = "https://wa.me/5511919208046?text=" + encodeURIComponent("Oi! Preciso mudar dados da minha empresa no Tá Chegando."); mudar.target = "_blank"; mudar.rel = "noopener";

            // Como funciona, em 3 passos.
            const passo = (num, icone, titulo, texto) => n("li", "", n("span", "apoio-passo-ico", ic(icone)), n("div", "", n("b", "", titulo), n("span", "", texto)), n("span", "apoio-passo-num", String(num)));
            const lista = n("ol", "apoio-como",
                passo(1, "i-ajuda", "O vendedor pede ajuda", "Na rua, ele toca em Ajuda e escolhe a área."),
                passo(2, "i-pino", "Vê quem está perto", "A lista mostra as empresas que atendem onde ele está."),
                passo(3, "i-chat", "Chama você no WhatsApp", "A conversa já começa dizendo com o que ele precisa de ajuda."));
            // Explicação de início de uso: aberta só na primeira visita; depois fica recolhida.
            const como = n("details", "apoio-como-det", n("summary", "", n("span", "", "Como funciona"), ic("i-seta")), lista);
            como.open = comoAberto;

            verDados.addEventListener("click", () => {
                const corpo = el("apoioDados");
                corpo.replaceChildren(dados, mudar);
                sh().sheet.open("dadosEmpresa", "Dados da empresa");
            });
            sec.replaceChildren(
                heroi,
                cartaoChave,
                cartaoReceber,
                n("h3", "secao-titulo", "Como os vendedores te veem"), previa, cartaoFoto,
                como);
        };
        (async () => {
            try {
                const e = await api.status();
                nomes = await rotulos(api, e?.areas);
                visita = await api.visit().catch(() => undefined);
                pintar(e);
            } catch { if (ativo) sec.replaceChildren(erro(h("p", "aviso", "Não deu pra carregar agora."))); }
        })();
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
            try { areas = await api.areas(); } catch { corpo.replaceChildren(erro(h("p", "aviso", "Não deu pra carregar agora."))); return; }
            const grade = h("div", "apoio-areas");
            for (const a of areas) {
                const b = h("button", "btn claro cheio", a.label); b.type = "button";
                b.addEventListener("click", () => buscar(a));
                grade.append(b);
            }
            corpo.replaceChildren(h("p", "tela-sub", "Escolha uma área. A gente mostra quem atende onde você está."), grade);
        };
        const buscar = async area => {
            sh().sheet.open("apoio", area.label);
            corpo.replaceChildren(h("p", "tela-sub", "Procurando perto de você…"));
            let pos = {};
            try { const [lat, lng] = await ctx.ler(); pos = { lat, lng, ...(await cidadeUf(lat, lng)) }; } catch { /* sem GPS: só quem atende cidade/estado/Brasil, se der */ }
            let lista = [];
            if (ctx.client) window.TCTrack?.("apoio_lookup", { area: area.slug });
            try { lista = await api.nearby(area.slug, pos); } catch (x) { corpo.replaceChildren(erro(h("p", "aviso", x.message))); return; }
            const voltar = h("button", "btn claro cheio", "Escolher outra área"); voltar.type = "button"; voltar.addEventListener("click", abrir);
            if (!lista.length) { corpo.replaceChildren(info(h("p", "aviso", "Ainda não tem ninguém dessa área perto de você. A rede está crescendo.")), voltar); return; }
            // Mesmo cartão da prévia "como os vendedores te veem" (tela da empresa de apoio).
            const itens = lista.map(e => {
                const zapLink = h("a", "btn brand cheio");
                zapLink.append(ic("i-chat"), "Chamar no WhatsApp");
                zapLink.href = zap(e.whatsapp, "Oi! Vi vocês no Tá Chegando e preciso de ajuda com " + area.label.toLowerCase() + ".");
                zapLink.target = "_blank"; zapLink.rel = "noopener";
                const c = n("article", "apoio-previa apoio-resultado",
                    n("div", "apoio-previa-topo",
                        iconeEmpresa(e),
                        n("div", "apoio-emp-tx", n("b", "apoio-emp-nome", e.company_name), n("span", "apoio-emp-meta", (e.areas ?? []).join(" · ")))),
                    n("p", "apoio-previa-dist", ic("i-pino"), dist(e)),
                    zapLink);
                const visit = e.visit;
                if (Number.isFinite(visit?.lat) && Math.abs(visit.lat) <= 90 &&
                    Number.isFinite(visit?.lng) && Math.abs(visit.lng) <= 180) {
                    const maps = new URL("https://www.google.com/maps/dir/");
                    maps.searchParams.set("api", "1");
                    maps.searchParams.set("destination", visit.lat + "," + visit.lng);
                    const rota = h("a", "btn claro cheio");
                    rota.append(ic("i-pino"), "Como chegar");
                    rota.href = maps.href; rota.target = "_blank"; rota.rel = "noopener noreferrer";
                    const endereco = [visit.address, e.city, e.uf].filter(Boolean).join(", ");
                    c.append(rota);
                    if (endereco) c.append(h("p", "tela-sub", endereco));
                }
                return c;
            });
            corpo.replaceChildren(h("h3", "secao-titulo", "Quem pode ajudar"), ...itens, voltar);
        };
        botao.addEventListener("click", abrir);
        return () => { botao.hidden = true; botao.removeEventListener("click", abrir); };
    }

    // ---------- 4. Super Admin: fila de candidaturas ----------
    function admin(client) {
        // A fila da Rede de Apoio entra na lista de Usuários (tipo "Rede de Apoio"): aqui só carregamos os dados
        // e abrimos o cadastro da empresa para decidir.
        const api = client ? real(client) : demo();
        let ativo = true, lista = [], todas = [];
        const carregar = async () => {
            try { lista = await api.adminList(); } catch { lista = []; }
            try { todas = await api.areas(); } catch { todas = []; }
            if (!ativo) return;
            document.dispatchEvent(new CustomEvent("tc:apoio-fila", { detail: { pendentes: lista.filter(x => x.status === "pending").length } }));
            document.dispatchEvent(new CustomEvent("tc:apoio-lista", { detail: { lista, areas: todas } }));
        };
        {
            const nomeAreas = e => (e.areas ?? []).map(slug => todas.find(x => x.slug === slug)?.label ?? slug).join(", ");
            const decidir = async (e, acao, note, botoes) => {
                botoes.forEach(b => { b.disabled = true; });
                try { await api.adminAct(acao, { id: e.id, note }); sh().toast(acao === "approve" ? "Empresa aprovada." : "Empresa recusada."); sh().sheet.close("apoioAdmin"); }
                catch (x) { sh().toast(x.message, true); botoes.forEach(b => { b.disabled = false; }); return; }
                carregar();
            };
            // Cadastro completo da empresa: tudo que ela preencheu, e a decisão (aprovar ou recusar com recado) logo abaixo.
            const abrirEmpresa = e => {
                const ST = { pending: ["Em verificação", ""], approved: ["Aprovada", "ok"], rejected: ["Recusada", "erro"] }[e.status] ?? ["", ""];
                const ico = h("span", "iniciais"); ico.append(sh().icon("i-predio"));
                const meta = h("div", "usuario-meta"); const selo = h("span", "selo " + ST[1], ST[0]); meta.append(selo);
                if (e.status === "approved") meta.append(h("span", "selo " + (e.accepting ? "ok" : ""), e.accepting ? "Recebendo clientes" : "Pausada"));
                const topo = h("div", "usuario-topo"); topo.append(ico, h("b", "", e.company_name), h("small", "", "Candidatura à Rede de Apoio"), meta);
                const fato = (ic, rotulo, valor) => { const l = h("div", "linha"); const i2 = h("span", "linha-ico"); i2.append(sh().icon(ic)); l.append(i2, h("span", "linha-tx", rotulo), h("span", "linha-valor", valor || "—")); return l; };
                const grupo = h("div", "grupo apoio-admin-dados");
                grupo.append(
                    fato("i-usuario", "Responsável", e.responsible), fato("i-email", "E-mail", e.email), fato("i-chat", "WhatsApp", foneFmt(e.whatsapp)),
                    fato("i-documento", "Documento", e.cnpj ? cnpjFmt(e.cnpj) : "CPF cadastrado"), fato("i-globo", "Site", e.site),
                    fato("i-pino", "Endereço", [e.address, [e.city, e.uf].filter(Boolean).join("/")].filter(Boolean).join(", ")),
                    fato("i-mira", "Atende", alcance(e)), fato("i-caixa", "Áreas de atuação", nomeAreas(e)),
                    fato("i-relogio", "Enviada em", e.created_at ? new Date(e.created_at).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }) : ""),
                    ...(e.review_note ? [fato("i-alerta", "Recado enviado", e.review_note)] : []));
                const corpo = [topo, h("h3", "secao-titulo", "Dados preenchidos no cadastro"), grupo];
                const rotuloNota = h("label", "apoio-admin-nota"); rotuloNota.append(h("span", "", "Recado para a empresa (usado só se você recusar)"));
                const nota = h("textarea"); nota.rows = 3; nota.maxLength = 300; nota.placeholder = "Ex.: O CNPJ não confere. Mande o cartão CNPJ pelo WhatsApp."; rotuloNota.append(nota);
                const acoes = h("div", "form-acoes");
                const botoes = [];
                if (e.status !== "approved") { const b = h("button", "btn brand cheio", "Aprovar empresa"); b.type = "button"; b.addEventListener("click", () => decidir(e, "approve", null, botoes)); botoes.push(b); acoes.append(b); }
                if (e.status !== "rejected") { const b = h("button", "btn claro cheio", "Recusar com recado"); b.type = "button"; b.addEventListener("click", () => decidir(e, "reject", nota.value.trim() || null, botoes)); botoes.push(b); acoes.append(b); }
                corpo.push(h("h3", "secao-titulo", "Decisão"), rotuloNota, acoes);
                el("apoioAdminCorpo").replaceChildren(...corpo);
                sh().sheet.open("apoioAdmin", "Cadastro da empresa");
            };
            window.TCApoio.abrirEmpresa = id => { const e = lista.find(x => x.id === id); if (e) abrirEmpresa(e); };
            window.TCApoio.nomeAreas = nomeAreas;
        }
        carregar();
        return () => { ativo = false; window.TCApoio.abrirEmpresa = null; };
    }

    window.TCApoio = { abrirStatus, conectarEmpresa, ligarAjuda, admin };
})();
