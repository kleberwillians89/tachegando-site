/* Tá Chegando · cadastro dentro do app.
 * Depois de entrar, quem ainda não tem perfil escolhe como vai usar o app (vender, comprar ou Rede de Apoio) e
 * completa o que falta em etapas curtas, uma pergunta por tela. No fim, uma chamada só grava tudo (app_onboarding).
 * O rascunho fica no aparelho: dá para fechar o app e continuar de onde parou.
 *
 * TCOnboarding.abrir({ client, user, account, kind?, salvar?, areas?, concluir, aoSair? })
 *   client   cliente do Supabase (conta real). Sem ele, passe salvar/areas (modo de teste).
 *   kind     perfil já definido (ex.: "vendor" para quem começou o cadastro no site): pula a escolha.
 *   concluir chamada depois de salvar; o app volta a ler o perfil e abre as abas. */
(() => {
    const el = id => document.getElementById(id);
    const CATEGORIAS = ["Pães", "Frutas", "Salgados", "Doces de padaria", "Lanches naturais", "Sorvetes", "Temperos", "Produtos de limpeza prontos"];
    const MAX_PRODUTOS = 30;
    const RAIOS = [2, 5, 10, 25, 50, 150];
    const ALCANCES = [
        { id: "km", titulo: "Perto de mim", texto: "Só quem estiver por perto. Bom para oficina e serviço no local." },
        { id: "cidade", titulo: "Minha cidade", texto: "Quem estiver na mesma cidade da empresa." },
        { id: "estado", titulo: "Meu estado", texto: "Quem estiver em qualquer cidade do estado." },
        { id: "brasil", titulo: "Brasil todo", texto: "Atendo por telefone ou internet, de qualquer lugar." },
    ];
    const PERFIS = {
        vendor: { icone: "i-bike", cor: "brand", titulo: "Quero vender",
            texto: "Você vende andando pela rua, a pé, de bike, moto, carro ou carrinho? Mostre por onde passa e receba pedidos de parada." },
        consumer: { icone: "i-mapa", cor: "ink", titulo: "Quero comprar",
            texto: "Veja quem está vendendo perto de você e peça pra passar aí. É de graça." },
        support: { icone: "i-predio", cor: "grafite", titulo: "Rede de Apoio",
            texto: "Para profissionais e empresas com CPF ou CNPJ e endereço fixo (escritório, oficina, loja) que querem ajudar quem vende na rua. Não é para quem vende. A equipe confere antes de liberar." },
    };
    const PARAM_PERFIL = { vender: "vendor", comprar: "consumer", apoio: "support" };

    let ctx = null;
    let kind = null;
    let kindFixo = false;
    let passos = [];
    let indice = 0;
    let dados = {};
    let enviando = false;
    let mapa = null;
    let areasCache = null;

    // ---------- utilidades ----------
    function h(tag, props = {}, ...filhos) {
        const nodo = document.createElement(tag);
        for (const [chave, valor] of Object.entries(props)) {
            if (valor == null || valor === false) continue;
            if (chave === "class") nodo.className = valor;
            else if (chave === "text") nodo.textContent = valor;
            else if (chave.startsWith("on")) nodo.addEventListener(chave.slice(2), valor);
            else nodo.setAttribute(chave, valor === true ? "" : valor);
        }
        nodo.append(...filhos.flat().filter(item => item != null && item !== false));
        return nodo;
    }
    const icone = id => window.appShell.icon(id);
    const digitos = valor => String(valor ?? "").replace(/\D/g, "");
    const limpo = valor => String(valor ?? "").replace(/\s+/g, " ").trim();

    function cnpjOk(valor) {
        const d = digitos(valor);
        if (d.length !== 14 || /^(\d)\1+$/.test(d)) return false;
        const conta = n => {
            let soma = 0;
            let peso = n - 7;
            for (let k = 0; k < n; k++) { soma += Number(d[k]) * peso; peso = peso === 2 ? 9 : peso - 1; }
            const resto = soma % 11;
            return resto < 2 ? 0 : 11 - resto;
        };
        return conta(12) === Number(d[12]) && conta(13) === Number(d[13]);
    }
    function telefoneOk(valor) {
        let d = digitos(valor);
        if (d.length >= 12 && d.startsWith("55")) d = d.slice(2);
        return d.length === 10 || d.length === 11;
    }
    const mascaraCnpj = v => { const d = digitos(v).slice(0, 14); return d.replace(/^(\d{2})(\d)/, "$1.$2").replace(/^(\d{2})\.(\d{3})(\d)/, "$1.$2.$3").replace(/\.(\d{3})(\d)/, ".$1/$2").replace(/(\d{4})(\d)/, "$1-$2"); };
    const mascaraCep = v => { const d = digitos(v).slice(0, 8); return d.length > 5 ? d.slice(0, 5) + "-" + d.slice(5) : d; };
    const mascaraTelefone = v => {
        const d = digitos(v).slice(0, 11);
        if (d.length <= 2) return d;
        if (d.length <= 6) return "(" + d.slice(0, 2) + ") " + d.slice(2);
        if (d.length <= 10) return "(" + d.slice(0, 2) + ") " + d.slice(2, 6) + "-" + d.slice(6);
        return "(" + d.slice(0, 2) + ") " + d.slice(2, 7) + "-" + d.slice(7);
    };

    // ---------- rascunho ----------
    const chaveRascunho = () => "tc_onb:" + (ctx.user?.id ?? "teste");
    function lerRascunho() {
        try { return JSON.parse(localStorage.getItem(chaveRascunho())); } catch { return null; }
    }
    function guardar() {
        try { localStorage.setItem(chaveRascunho(), JSON.stringify({ kind, i: indice, dados: { ...dados, documento: undefined, cpfResponsavel: undefined } })); } catch { /* sem armazenamento */ }
    }
    function limparRascunho() {
        try { localStorage.removeItem(chaveRascunho()); } catch { /* ignora */ }
    }

    // O que já sabemos da conta (Google, ou cadastro começado no site) entra como sugestão.
    function sugestoes() {
        const meta = ctx.user?.user_metadata ?? {};
        const out = { nome: limpo(meta.name || meta.full_name || ctx.account?.name || "") };
        if (meta.business_name || ctx.account?.business_name) out.negocio = limpo(meta.business_name || ctx.account.business_name);
        if (CATEGORIAS.includes(meta.category || ctx.account?.category)) out.categoria = meta.category || ctx.account.category;
        if (meta.phone) out.telefone = limpo(meta.phone);
        if (Array.isArray(meta.onboarding_products)) out.produtos = meta.onboarding_products.map(limpo).filter(Boolean).slice(0, MAX_PRODUTOS);
        return out;
    }

    // ---------- campos ----------
    function erroCampo(id, texto) {
        const input = el(id);
        const aviso = el(id + "Erro");
        if (!input || !aviso) { erroRodape(texto); return; }
        input.setAttribute("aria-invalid", "true");
        aviso.textContent = texto;
        aviso.hidden = false;
        input.focus();
    }
    function erroRodape(texto) {
        el("onbErro").textContent = texto || "";
        el("onbErro").hidden = !texto;
    }
    function limparErros() {
        erroRodape("");
        for (const nodo of el("onbCorpo").querySelectorAll("[aria-invalid]")) nodo.removeAttribute("aria-invalid");
        for (const nodo of el("onbCorpo").querySelectorAll(".campo-erro")) nodo.hidden = true;
    }
    function campo({ id, rotulo, chave, tipo = "text", dica, mascara, extra = {} }) {
        const input = h("input", { id, type: tipo, value: dados[chave] ?? "", ...extra });
        input.addEventListener("input", () => {
            if (mascara) input.value = mascara(input.value);
            dados[chave] = input.value;
            input.removeAttribute("aria-invalid");
            el(id + "Erro").hidden = true;
            erroRodape("");
        });
        return h("label", { class: "campo", for: id },
            h("span", { text: rotulo }), input,
            dica && h("small", { class: "dica", text: dica }),
            h("span", { class: "campo-erro", id: id + "Erro", role: "alert", hidden: true }));
    }
    function chip(texto, ativo, aoTocar, papel = "pressed") {
        const botao = h("button", { type: "button", class: "onb-chip", onclick: aoTocar }, icone("i-check"), texto);
        botao.setAttribute(papel === "radio" ? "aria-checked" : "aria-pressed", String(ativo));
        if (papel === "radio") botao.setAttribute("role", "radio");
        return botao;
    }

    // ---------- etapas ----------
    const passoNome = (titulo, lede) => ({
        id: "nome", titulo, lede,
        montar: () => [campo({ id: "onbNome", rotulo: "Seu nome", chave: "nome", extra: { autocomplete: "name", maxlength: 60, placeholder: "Ex.: Maria Silva" } })],
        validar: () => limpo(dados.nome).length < 2 ? { id: "onbNome", texto: "Escreva seu nome." } : null,
    });

    const passoLocalizacao = () => ({
        id: "local", titulo: "Mostrar quem está por perto", rotulo: "Permitir localização", secundario: "Agora não",
        lede: "Pra achar quem vende perto de você, o app precisa saber onde você está. Só usamos com o app aberto.",
        montar: () => [
            h("div", { class: "onb-centro" }, h("span", { class: "onb-selo" }, icone("i-pino"))),
            h("p", { class: "onb-nota onb-nota-centro", text: "Você pode mudar isso depois, no Perfil." }),
        ],
        validar: () => null,
        antes: pedirLocalizacao,
    });
    function pedirLocalizacao() {
        return new Promise(resolve => {
            if (!navigator.geolocation) { resolve(); return; }
            navigator.geolocation.getCurrentPosition(() => resolve(), () => resolve(), { timeout: 8000, maximumAge: 60000 });
        });
    }

    const limparDocumento = (tipo, valor) => tipo === "pj"
        ? String(valor ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "")
        : digitos(valor);

    function documentoValido(tipo, valor) {
        const doc = limparDocumento(tipo, valor);
        const formato = tipo === "pf" ? /^\d{11}$/ : /^[A-Z0-9]{12}\d{2}$/;
        if (!formato.test(doc) || /^(\d)\1+$/.test(doc)) return false;
        const base = doc.length - 2;
        for (const n of [base, base + 1]) {
            let soma = 0;
            for (let i = 0; i < n; i++) {
                const peso = tipo === "pf" ? n + 1 - i : (n - 1 - i) % 8 + 2;
                soma += (doc.charCodeAt(i) - 48) * peso;
            }
            const resto = soma % 11;
            if (Number(doc[n]) !== (resto < 2 ? 0 : 11 - resto)) return false;
        }
        return true;
    }

    const passoDocumento = () => ({
        id: "documento", titulo: "Como você vende?",
        lede: "Escolha pessoa física se você vende usando CPF, ou pessoa jurídica se usa CNPJ.",
        montar: () => {
            const opcoes = h("select", { id: "onbTipoPessoa" },
                h("option", { value: "" }, "Selecione"),
                h("option", { value: "pf" }, "Pessoa física (CPF)"),
                h("option", { value: "pj" }, "Pessoa jurídica (CNPJ)"));
            opcoes.value = dados.tipoPessoa ?? "";
            const campoDoc = campo({ id: "onbDocumento", rotulo: "CPF", chave: "documento",
                extra: { maxlength: 22, autocomplete: "off", autocapitalize: "characters" } });
            const input = campoDoc.querySelector("input");
            function configurar() {
                const tipo = opcoes.value;
                campoDoc.hidden = !tipo;
                campoDoc.querySelector("span").textContent = tipo === "pj" ? "CNPJ" : "CPF";
                input.inputMode = tipo === "pj" ? "text" : "numeric";
            }
            opcoes.addEventListener("change", () => {
                dados.tipoPessoa = opcoes.value;
                dados.documento = input.value = "";
                limparErros();
                configurar();
            });
            configurar();
            return [
                h("label", { class: "campo", for: "onbTipoPessoa" }, "Tipo de pessoa", opcoes,
                    h("span", { class: "campo-erro", id: "onbTipoPessoaErro", role: "alert", hidden: true })),
                campoDoc,
            ];
        },
        validar: () => {
            if (!["pf", "pj"].includes(dados.tipoPessoa)) return { id: "onbTipoPessoa", texto: "Escolha pessoa física ou jurídica." };
            if (!documentoValido(dados.tipoPessoa, dados.documento)) return {
                id: "onbDocumento", texto: dados.tipoPessoa === "pj" ? "Confira o CNPJ informado." : "Confira o CPF informado.",
            };
            return null;
        },
    });

    const passoNegocio = () => ({
        id: "negocio", titulo: "Seu negócio", lede: "O nome e o tipo do que você vende. O cliente vê isso no mapa.",
        montar: () => [
            campo({ id: "onbNegocio", rotulo: "Nome do negócio", chave: "negocio", extra: { maxlength: 60, placeholder: "Ex.: Pão do Zé", autocomplete: "organization" } }),
            h("div", { class: "campo" },
                h("span", { id: "onbCatRotulo", text: "O que você vende?" }),
                h("div", { class: "onb-chips", role: "radiogroup", "aria-labelledby": "onbCatRotulo", id: "onbCat" },
                    CATEGORIAS.map(nome => chip(nome, dados.categoria === nome, evento => {
                        dados.categoria = nome;
                        for (const botao of el("onbCat").children) botao.setAttribute("aria-checked", String(botao === evento.currentTarget));
                        el("onbCatErro").hidden = true;
                    }, "radio"))),
                h("span", { class: "campo-erro", id: "onbCatErro", role: "alert", hidden: true })),
            campo({ id: "onbTelefone", rotulo: "Telefone com DDD (opcional)", chave: "telefone", tipo: "tel", mascara: mascaraTelefone, extra: { autocomplete: "tel", inputmode: "tel", placeholder: "(11) 99999-9999" } }),
        ],
        validar: () => {
            if (limpo(dados.negocio).length < 2) return { id: "onbNegocio", texto: "Dê um nome ao seu negócio." };
            if (!CATEGORIAS.includes(dados.categoria)) return { id: "onbCat", texto: "Escolha o que você vende." };
            if (limpo(dados.telefone) && !telefoneOk(dados.telefone)) return { id: "onbTelefone", texto: "Esse telefone está faltando número. Use o DDD." };
            return null;
        },
    });

    function listaProdutos() {
        const caixa = h("div", { class: "onb-produtos", id: "onbProdutos" });
        const pintar = (foco = -1) => {
            caixa.replaceChildren(...dados.produtos.map((valor, posicao) => {
                const input = h("input", { type: "text", maxlength: 120, placeholder: posicao ? "Outro produto" : "Ex.: Pão francês", value: valor, "aria-label": "Produto " + (posicao + 1), autocomplete: "off", enterkeyhint: "next" });
                input.addEventListener("input", () => { dados.produtos[posicao] = input.value; el("onbProdutosErro").hidden = true; erroRodape(""); });
                input.addEventListener("keydown", evento => {
                    if (evento.key !== "Enter") return;
                    evento.preventDefault();
                    if (posicao === dados.produtos.length - 1 && dados.produtos.length < MAX_PRODUTOS && limpo(input.value)) adicionar();
                    else caixa.children[Math.min(posicao + 1, dados.produtos.length - 1)]?.querySelector("input")?.focus();
                });
                const tirar = h("button", { type: "button", class: "icone-btn", "aria-label": "Tirar produto " + (posicao + 1), onclick: () => {
                    dados.produtos.splice(posicao, 1);
                    if (!dados.produtos.length) dados.produtos.push("");
                    pintar(Math.max(0, posicao - 1));
                } }, icone("i-fechar"));
                return h("div", { class: "onb-produto" }, input, dados.produtos.length > 1 ? tirar : null);
            }));
            if (foco >= 0) caixa.children[foco]?.querySelector("input")?.focus();
            el("onbMaisProduto")?.toggleAttribute("hidden", dados.produtos.length >= MAX_PRODUTOS);
        };
        const adicionar = () => {
            if (dados.produtos.length >= MAX_PRODUTOS) return;
            dados.produtos.push("");
            pintar(dados.produtos.length - 1);
        };
        pintar();
        return { caixa, adicionar };
    }
    const passoProdutos = () => ({
        id: "produtos", titulo: "O que você vende?",
        lede: "Coloque pelo menos 1 produto. É só o nome: a foto você adiciona depois, na aba Produtos.",
        rotulo: "Concluir",
        montar: () => {
            if (!Array.isArray(dados.produtos) || !dados.produtos.length) dados.produtos = [""];
            const lista = listaProdutos();
            return [
                lista.caixa,
                h("span", { class: "campo-erro", id: "onbProdutosErro", role: "alert", hidden: true }),
                h("button", { type: "button", class: "btn claro sm", id: "onbMaisProduto", onclick: lista.adicionar }, icone("i-mais"), "Adicionar outro produto"),
            ];
        },
        validar: () => {
            const nomes = dados.produtos.map(limpo).filter(Boolean);
            if (!nomes.length) return { id: "onbProdutos", texto: "Coloque pelo menos 1 produto." };
            const vistos = new Set();
            for (const nome of nomes) {
                const chave = nome.toLocaleLowerCase("pt-BR");
                if (vistos.has(chave)) return { id: "onbProdutos", texto: "“" + nome + "” aparece duas vezes. Tire uma." };
                vistos.add(chave);
            }
            dados.produtos = nomes;
            return null;
        },
    });

    // Rede de Apoio
    function camposDocumentoApoio() {
        const tipo = h("select", { id: "onbTipoApoio" },
            h("option", { value: "pf" }, "Pessoa física (CPF)"),
            h("option", { value: "pj" }, "Pessoa jurídica (CNPJ)"));
        dados.tipoApoio ??= "pj";
        tipo.value = dados.tipoApoio;
        const cpf = campo({ id: "onbCpfResponsavel", rotulo: "CPF", chave: "cpfResponsavel",
            extra: { inputmode: "numeric", autocomplete: "off", maxlength: 14, placeholder: "000.000.000-00" } });
        const cnpj = campo({ id: "onbCnpj", rotulo: "CNPJ", chave: "cnpj", mascara: mascaraCnpj,
            extra: { inputmode: "numeric", autocomplete: "off", placeholder: "00.000.000/0000-00" } });
        function mostrar() {
            cpf.hidden = tipo.value !== "pf";
            cnpj.hidden = tipo.value !== "pj";
        }
        tipo.addEventListener("change", () => {
            dados.tipoApoio = tipo.value;
            limparErros();
            mostrar();
        });
        mostrar();
        return [h("label", { class: "campo", for: "onbTipoApoio" }, "Como você vai se cadastrar?", tipo), cpf, cnpj];
    }

    const passoEmpresa = () => ({
        id: "empresa", titulo: "Sobre sua atividade", lede: "A equipe usa esses dados para verificar seu cadastro.",
        montar: () => [
            campo({ id: "onbEmpresa", rotulo: "Nome do negócio ou nome profissional", chave: "empresa", extra: { maxlength: 100, autocomplete: "organization", placeholder: "Ex.: Silva Contabilidade" } }),
            ...camposDocumentoApoio(),
            campo({ id: "onbWhats", rotulo: "WhatsApp de contato", chave: "whatsapp", tipo: "tel", mascara: mascaraTelefone, dica: "Os vendedores vão falar com você por esse número.", extra: { inputmode: "tel", autocomplete: "tel", placeholder: "(11) 99999-9999" } }),
            campo({ id: "onbSite", rotulo: "Site ou rede social (opcional)", chave: "site", dica: "Ajuda a equipe a conferir.", extra: { maxlength: 200, inputmode: "url", autocapitalize: "none", placeholder: "Ex.: www.suaempresa.com.br" } }),
            campo({ id: "onbNome", rotulo: "Seu nome", chave: "nome", dica: "Quem a equipe pode chamar para conferir.", extra: { autocomplete: "name", maxlength: 60 } }),
        ],
        validar: () => {
            if (limpo(dados.empresa).length < 2) return { id: "onbEmpresa", texto: "Informe o nome do negócio ou o nome profissional." };
            if (dados.tipoApoio === "pj" && !(ctx.cnpjLivre ? digitos(dados.cnpj).length === 14 : cnpjOk(dados.cnpj))) return { id: "onbCnpj", texto: "Esse CNPJ não bateu. Confira os 14 números." };
            if (dados.tipoApoio === "pf" && !documentoValido("pf", dados.cpfResponsavel)) return { id: "onbCpfResponsavel", texto: "Confira o CPF do responsável." };
            if (!telefoneOk(dados.whatsapp)) return { id: "onbWhats", texto: "Falta o WhatsApp, com DDD." };
            if (limpo(dados.nome).length < 2) return { id: "onbNome", texto: "Escreva o seu nome." };
            return null;
        },
    });

    const passoAreas = () => ({
        id: "areas", titulo: "Com o que você trabalha?", lede: "Escolha sua principal área de atuação.",
        montar: () => {
            const caixa = h("div", { class: "onb-chips", id: "onbAreas", role: "radiogroup", "aria-label": "Área de atuação" }, h("p", { class: "onb-nota", text: "Carregando…" }));
            (async () => {
                try {
                    areasCache ??= await ctx.areas();
                    if (!caixa.isConnected) return;
                    if (dados.areas.length > 1) dados.areas = dados.areas.slice(0, 1);
                    caixa.replaceChildren(...areasCache.map(area => chip(area.label, dados.areas[0] === area.slug, evento => {
                        dados.areas = [area.slug];
                        for (const botao of caixa.children) botao.setAttribute("aria-checked", String(botao === evento.currentTarget));
                        el("onbAreasErro").hidden = true;
                    }, "radio")));
                } catch {
                    caixa.replaceChildren(h("p", { class: "onb-nota", text: "Não deu pra carregar as áreas. Volte e tente de novo." }));
                }
            })();
            return [caixa, h("span", { class: "campo-erro", id: "onbAreasErro", role: "alert", hidden: true })];
        },
        validar: () => dados.areas.length === 1 ? null : { id: "onbAreas", texto: "Escolha uma área." },
    });

    const passoEndereco = () => ({
        id: "endereco", titulo: "Onde você atende?", lede: "É daqui que a gente mede a distância até o vendedor.",
        montar: () => {
            const nota = h("p", { class: "onb-nota", id: "onbPinNota", role: "status" });
            const caixaMapa = h("div", { class: "onb-mapa", id: "onbMapa" });
            caixaMapa.hidden = true;
            queueMicrotask(() => {
                mapaCtx = { caixa: caixaMapa, nota };
                ligarEndereco();
                if (dados.pinOk) revelarMapa();
                else nota.textContent = "Toque em “Usar minha localização” e o mapa aparece pra você confirmar o ponto.";
            });
            return [
                campo({ id: "onbCep", rotulo: "CEP", chave: "cep", mascara: mascaraCep, extra: { inputmode: "numeric", autocomplete: "postal-code", placeholder: "00000-000" } }),
                campo({ id: "onbRua", rotulo: "Rua", chave: "rua", extra: { maxlength: 120, autocomplete: "address-line1" } }),
                h("div", { class: "campos-2" },
                    campo({ id: "onbNumero", rotulo: "Número", chave: "numero", extra: { maxlength: 12, inputmode: "numeric", autocomplete: "off" } }),
                    campo({ id: "onbUf", rotulo: "Estado (UF)", chave: "uf", extra: { maxlength: 2, autocapitalize: "characters", autocomplete: "address-level1", placeholder: "SP" }, mascara: v => v.toUpperCase().replace(/[^A-Z]/g, "") })),
                campo({ id: "onbCidade", rotulo: "Cidade", chave: "cidade", extra: { maxlength: 80, autocomplete: "address-level2" } }),
                caixaMapa,
                h("div", { class: "onb-mapa-ajuda" }, nota,
                    h("button", { type: "button", class: "btn claro sm", onclick: usarMinhaLocalizacao }, icone("i-mira"), "Usar minha localização")),
            ];
        },
        validar: () => {
            if (digitos(dados.cep).length !== 8) return { id: "onbCep", texto: "Falta o CEP, com 8 números." };
            if (limpo(dados.rua).length < 2) return { id: "onbRua", texto: "Falta a rua." };
            if (!limpo(dados.numero)) return { id: "onbNumero", texto: "Falta o número. Se não tem, escreva S/N." };
            if (!/^[A-Z]{2}$/.test(dados.uf ?? "")) return { id: "onbUf", texto: "Use a sigla do estado, tipo SP." };
            if (limpo(dados.cidade).length < 2) return { id: "onbCidade", texto: "Falta a cidade." };
            if (!dados.pinOk) return { id: "onbMapa", texto: "Toque em “Usar minha localização” e confirme o ponto no mapa." };
            return null;
        },
        depois: () => { dados.endereco = limpo(dados.rua) + ", " + limpo(dados.numero) + (dados.bairro ? " - " + dados.bairro : ""); },
    });

    const passoAtendimento = () => ({
        id: "atendimento", titulo: "Até onde você atende?", lede: "Assim o vendedor só vê quem pode mesmo atender ele.",
        montar: () => {
            const raios = h("div", { class: "onb-chips", id: "onbRaios", role: "radiogroup", "aria-label": "Distância máxima" },
                RAIOS.map(km => chip(km + " km", dados.raio === km, evento => {
                    dados.raio = km;
                    for (const botao of el("onbRaios").children) botao.setAttribute("aria-checked", String(botao === evento.currentTarget));
                }, "radio")));
            const painel = h("div", { class: "onb-raios", id: "onbRaiosPainel", hidden: dados.alcance !== "km" },
                h("p", { class: "onb-raios-tit", text: "Até quantos km do seu endereço?" }), raios);
            const marcar = id => {
                for (const outro of el("onbAlcance").querySelectorAll(".onb-opcao")) outro.setAttribute("aria-checked", String(outro.dataset.alcance === id));
                el("onbAlcance").querySelector(".onb-opcao-km").classList.toggle("aberto", id === "km");
                painel.hidden = id !== "km";
                for (const botaoRaio of raios.children) botaoRaio.setAttribute("aria-checked", String(botaoRaio.textContent === dados.raio + " km"));
            };
            const opcoes = ALCANCES.map(opcao => {
                const botao = h("button", { type: "button", class: "onb-opcao", role: "radio", "data-alcance": opcao.id, "aria-checked": String(dados.alcance === opcao.id), onclick: () => {
                    dados.alcance = opcao.id;
                    if (opcao.id === "km" && !dados.raio) dados.raio = 10;
                    marcar(opcao.id);
                    el("onbAlcanceErro").hidden = true;
                } },
                    h("span", { class: "onb-opcao-tx" }, h("b", { text: opcao.titulo }), h("small", { text: opcao.texto })),
                    h("span", { class: "marca" }, icone("i-check")));
                return opcao.id === "km" ? h("div", { class: "onb-opcao-km" + (dados.alcance === "km" ? " aberto" : "") }, botao, painel) : botao;
            });
            return [
                h("div", { class: "onb-opcoes", role: "radiogroup", "aria-label": "Alcance", id: "onbAlcance" }, opcoes),
                h("span", { class: "campo-erro", id: "onbAlcanceErro", role: "alert", hidden: true }),
            ];
        },
        validar: () => {
            if (!ALCANCES.some(item => item.id === dados.alcance)) return { id: "onbAlcance", texto: "Escolha até onde você atende." };
            if (dados.alcance === "km" && !RAIOS.includes(dados.raio)) return { id: "onbAlcance", texto: "Escolha a distância." };
            return null;
        },
    });

    const passoRevisao = () => ({
        id: "revisao", titulo: "Tudo certo?", lede: "Confira antes de enviar. A equipe vai verificar seu cadastro e avisar você.", rotulo: "Enviar para verificação",
        montar: () => {
            const alcance = ALCANCES.find(item => item.id === dados.alcance);
            const nomes = (areasCache ?? []).filter(area => dados.areas.includes(area.slug)).map(area => area.label);
            const linha = (rotulo, valor, passo) => h("div", {}, h("dt", { text: rotulo }), h("dd", { text: valor }),
                h("button", { type: "button", onclick: () => irPara(passo) }, "Editar"));
            return [h("dl", { class: "onb-resumo" },
                linha("Nome profissional ou negócio", limpo(dados.empresa), 0),
                dados.tipoApoio === "pf" ? linha("CPF", "Final " + digitos(dados.cpfResponsavel).slice(-2), 0) : linha("CNPJ", mascaraCnpj(dados.cnpj), 0),
                linha("WhatsApp", dados.whatsapp, 0),
                linha("Área", nomes.join(", ") || "—", 1),
                linha("Endereço", dados.endereco + ", " + limpo(dados.cidade) + "/" + dados.uf, 2),
                linha("Atende", alcance ? alcance.titulo + (dados.alcance === "km" ? " (até " + dados.raio + " km)" : "") : "—", 3))];
        },
        validar: () => null,
    });

    const FLUXOS = {
        consumer: () => [passoNome("Como podemos te chamar?", "Esse nome aparece para os vendedores quando você chamar um."), passoLocalizacao()],
        vendor: () => [passoNome("Como você se chama?", "Seu nome, pra gente saber com quem fala."), passoNegocio(), passoDocumento(), passoProdutos()],
        support: () => [passoEmpresa(), passoAreas(), passoEndereco(), passoAtendimento(), passoRevisao()],
    };

    // ---------- mapa do endereço (Rede de Apoio) ----------
    const CENTRO_PADRAO = [-14.235, -51.925];
    function pino() {
        return window.L.divIcon({ className: "onb-pin", html: '<svg viewBox="0 0 24 24"><use href="#i-pino"/></svg>', iconSize: [38, 38], iconAnchor: [19, 36] });
    }
    function colocarPino(lat, lng, { zoom = 17, texto = "Ponto confirmado. Se precisar, arraste o pin." } = {}) {
        dados.lat = lat;
        dados.lng = lng;
        dados.pinOk = true;
        if (!mapa) return;
        mapa.marcador.setOpacity(1);
        mapa.marcador.setLatLng([lat, lng]);
        mapa.mapa.setView([lat, lng], zoom);
        mapa.nota.textContent = texto;
    }
    let mapaCtx = null;
    function revelarMapa() {
        if (!mapaCtx || mapa) return;
        mapaCtx.caixa.hidden = false;
        montarMapa(mapaCtx.caixa, mapaCtx.nota);
    }
    function montarMapa(caixa, nota) {
        if (!window.L || !caixa.isConnected) { nota.textContent = "O mapa não carregou. Use “Usar minha localização”."; return; }
        const telhas = document.querySelector('meta[name="tachegando-map-tiles"]')?.content;
        const centro = dados.lat != null ? [dados.lat, dados.lng] : CENTRO_PADRAO;
        const instancia = window.L.map(caixa, { zoomControl: true, attributionControl: true }).setView(centro, dados.lat != null ? 17 : 4);
        if (telhas) window.L.tileLayer(telhas, { maxZoom: 19, attribution: "© OpenStreetMap" }).addTo(instancia);
        const marcador = window.L.marker(centro, { draggable: true, icon: pino(), opacity: dados.lat != null ? 1 : 0 }).addTo(instancia);
        mapa = { mapa: instancia, marcador, nota };
        nota.textContent = dados.pinOk ? "Ponto confirmado. Se precisar, arraste o pin." : "Preencha o CEP e o número. O pin aparece aqui.";
        marcador.on("dragend", () => { const p = marcador.getLatLng(); dados.lat = p.lat; dados.lng = p.lng; dados.pinOk = true; nota.textContent = "Ponto confirmado."; });
        instancia.on("click", evento => colocarPino(evento.latlng.lat, evento.latlng.lng, { zoom: instancia.getZoom() }));
        requestAnimationFrame(() => instancia.invalidateSize());
    }
    function destruirMapa() {
        if (mapa) { mapa.mapa.remove(); mapa = null; }
        mapaCtx = null;
    }
    function usarMinhaLocalizacao() {
        if (!navigator.geolocation) { erroRodape("Este aparelho não informa a localização."); return; }
        if (mapaCtx) mapaCtx.nota.textContent = "Procurando você…";
        navigator.geolocation.getCurrentPosition(
            posicao => { revelarMapa(); colocarPino(posicao.coords.latitude, posicao.coords.longitude); },
            () => { revelarMapa(); if (mapa) mapa.nota.textContent = "Não conseguimos pegar sua localização. Toque no mapa para marcar o ponto."; },
            { enableHighAccuracy: true, timeout: 10000 });
    }
    async function buscar(url) {
        const resposta = await fetch(url, { signal: AbortSignal.timeout(8000), headers: { Accept: "application/json" } });
        if (!resposta.ok) throw new Error("falha");
        return resposta.json();
    }
    async function achaCep() {
        const cep = digitos(dados.cep);
        if (cep.length !== 8) return;
        if (mapa) mapa.nota.textContent = "Procurando o CEP…";
        try {
            const dadosCep = await buscar("https://viacep.com.br/ws/" + cep + "/json/");
            if (dadosCep.erro) { if (mapa) mapa.nota.textContent = "Não achamos esse CEP. Preencha o endereço."; return; }
            const preenche = (id, chave, valor) => { if (valor && el(id)) { el(id).value = valor; dados[chave] = valor; } };
            preenche("onbRua", "rua", dadosCep.logradouro);
            preenche("onbCidade", "cidade", dadosCep.localidade);
            preenche("onbUf", "uf", dadosCep.uf);
            dados.bairro = dadosCep.bairro || "";
            el("onbNumero")?.focus();
            await achaNoMapa();
        } catch {
            if (mapa) mapa.nota.textContent = "Não deu pra buscar o CEP agora. Preencha o endereço.";
        }
    }
    async function achaNoMapa() {
        if (!mapa || !limpo(dados.cidade) || !limpo(dados.rua)) return;
        mapa.nota.textContent = "Procurando no mapa…";
        const busca = [limpo(dados.rua) + (limpo(dados.numero) ? ", " + limpo(dados.numero) : ""), dados.bairro, limpo(dados.cidade), dados.uf, "Brasil"].filter(Boolean).join(", ");
        try {
            const achados = await buscar("https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&countrycodes=br&accept-language=pt-BR&q=" + encodeURIComponent(busca));
            if (!mapa) return;
            if (achados[0]) {
                colocarPino(Number(achados[0].lat), Number(achados[0].lon), { texto: "Achamos aqui. Se não for o lugar certo, arraste o pin." });
            } else mapa.nota.textContent = "Não achamos no mapa. Toque no lugar certo ou use sua localização.";
        } catch {
            if (mapa) mapa.nota.textContent = "Não deu pra achar no mapa. Toque no lugar certo ou use sua localização.";
        }
    }
    function ligarEndereco() {
        el("onbCep")?.addEventListener("input", () => { if (digitos(el("onbCep").value).length === 8) achaCep(); });
        el("onbNumero")?.addEventListener("change", achaNoMapa);
    }

    // ---------- navegação ----------
    function pintarTopo() {
        const emPasso = kind && passos.length && indice >= 0;
        el("onbProg").hidden = !emPasso;
        if (emPasso) {
            const pct = Math.round(((indice + 1) / passos.length) * 100);
            el("onbProg").firstElementChild.style.width = pct + "%";
            el("onbProg").setAttribute("aria-valuenow", String(pct));
        }
        el("onbVoltar").hidden = !(emPasso && (indice > 0 || !kindFixo));
    }
    function trocarTela(nodo, volta) {
        destruirMapa();
        if (volta) nodo.classList.add("volta");
        el("onbCorpo").replaceChildren(nodo);
        el("onbCorpo").scrollTop = 0;
        nodo.querySelector("h1")?.setAttribute("tabindex", "-1");
        nodo.querySelector("h1")?.focus({ preventScroll: true });
    }

    function mostrarEscolha(volta = false) {
        kind = null;
        passos = [];
        indice = -1;
        const preferido = PARAM_PERFIL[new URLSearchParams(location.search).get("perfil")];
        const cartoes = Object.entries(PERFIS).map(([id, perfil]) => h("button", { type: "button", class: "onb-card", "aria-pressed": String(preferido === id), onclick: () => escolher(id) },
            h("span", { class: "perfil-ico " + perfil.cor }, icone(perfil.icone)),
            h("span", { class: "onb-card-tx" }, h("b", { text: perfil.titulo }), h("span", { text: perfil.texto })),
            icone("i-seta")));
        trocarTela(h("div", { class: "onb-passo" },
            h("h1", {}, "Como você vai usar o ", h("span", { class: "sublinhado", text: "Tá Chegando" }), "?"),
            h("p", { class: "onb-lede", text: "Escolha o que combina com você." }),
            h("div", { class: "onb-cards" }, cartoes),
            h("p", { class: "onb-rodape-nota", text: "Dá pra voltar e trocar até concluir." })), volta);
        el("onbRodape").hidden = true;
        pintarTopo();
    }

    function escolher(id) {
        if (id === "support") { mostrarAvisoApoio(); return; }
        comecar(id);
    }
    function mostrarAvisoApoio() {
        indice = -1;
        trocarTela(h("div", { class: "onb-passo" },
            h("span", { class: "onb-selo" }, icone("i-predio")),
            h("h1", { text: "Você vende na rua?" }),
            h("p", { class: "onb-lede", text: "A Rede de Apoio é para profissionais e empresas com endereço fixo que ajudam quem vende. Se você vende andando pela rua, o seu lugar é em “Quero vender”." })));
        el("onbRodape").hidden = false;
        el("onbContinuar").textContent = "Continuar para o cadastro";
        el("onbContinuar").onclick = () => comecar("support");
        el("onbSecundario").hidden = false;
        el("onbSecundario").textContent = "Voltar";
        el("onbSecundario").onclick = () => mostrarEscolha(true);
        el("onbVoltar").hidden = false;
        el("onbVoltar").onclick = () => mostrarEscolha(true);
        el("onbProg").hidden = true;
        erroRodape("");
    }

    function comecar(id, posicao = 0) {
        const nomeAtual = dados.nome;
        const rascunho = lerRascunho();
        kind = id;
        passos = FLUXOS[id]();
        dados = { areas: [], produtos: [], ...sugestoes(), ...(nomeAtual ? { nome: nomeAtual } : {}), ...(rascunho?.kind === id ? rascunho.dados : {}), ...(ctx.preencher?.[id] ?? {}) };
        irPara(id === "vendor" && !dados.documento ? Math.min(posicao, 2)
            : id === "support" && dados.tipoApoio === "pf" && !dados.cpfResponsavel ? 0 : posicao);
    }

    function irPara(posicao, volta = false) {
        indice = Math.max(0, Math.min(passos.length - 1, posicao));
        const passo = passos[indice];
        if (ctx.client) window.TCTrack?.("onboarding_step", { step: kind + ":" + passo.id });
        guardar();
        limparErros();
        const formulario = h("form", { class: "form-app", novalidate: true, onsubmit: evento => { evento.preventDefault(); avancar(); } }, ...passo.montar(), h("button", { type: "submit", hidden: true }, "Continuar"));
        trocarTela(h("div", { class: "onb-passo" },
            h("p", { class: "onb-sobre", text: "Passo " + (indice + 1) + " de " + passos.length }),
            h("h1", { text: passo.titulo }),
            passo.lede && h("p", { class: "onb-lede", text: passo.lede }),
            formulario), volta);
        const ultimo = indice === passos.length - 1;
        el("onbRodape").hidden = false;
        el("onbContinuar").disabled = false;
        el("onbContinuar").textContent = passo.rotulo ?? (ultimo ? "Concluir" : "Continuar");
        el("onbContinuar").onclick = avancar;
        el("onbSecundario").disabled = false;
        el("onbSecundario").hidden = !passo.secundario;
        el("onbSecundario").textContent = passo.secundario ?? "";
        el("onbSecundario").onclick = () => avancar({ pular: true });
        el("onbVoltar").onclick = voltar;
        pintarTopo();
    }

    function voltar() {
        if (enviando) return;
        if (indice > 0) irPara(indice - 1, true);
        else if (!kindFixo) mostrarEscolha(true);
    }

    async function avancar({ pular = false } = {}) {
        if (enviando) return;
        const passo = passos[indice];
        limparErros();
        if (!pular) {
            const problema = passo.validar();
            if (problema) { erroCampo(problema.id, problema.texto); return; }
        }
        passo.depois?.();
        if (indice < passos.length - 1) { irPara(indice + 1); return; }
        await enviar(passo, pular);
    }

    function traduzir(erro) {
        const texto = String(erro?.message ?? "");
        if (/CPF do responsável inválido/i.test(texto)) return "Confira o CPF informado.";
        if (/CPF ou CNPJ inválido/i.test(texto)) return "Confira o CPF ou CNPJ informado.";
        if (/Invalid initial catalogue/i.test(texto)) return "Confira os produtos: de 1 a 30, sem nome repetido.";
        if (/Invalid business profile/i.test(texto)) return "Confira o nome do negócio e o que você vende.";
        if (/Confirmed account|confirmed/i.test(texto)) return "Confirme seu e-mail para continuar.";
        if (/já tem outro perfil|já está cadastrado|incompletos|Falta o seu nome/i.test(texto)) return texto;
        if (/network|fetch/i.test(texto)) return "Sem conexão agora. Confira a internet e tente de novo.";
        return "Não deu pra salvar agora. Tente de novo.";
    }

    function payload() {
        const nome = limpo(dados.nome);
        if (kind === "consumer") return { name: nome };
        if (kind === "vendor") return { name: nome, business_name: limpo(dados.negocio), category: dados.categoria, phone: limpo(dados.telefone) || null, products: dados.produtos.map(limpo).filter(Boolean), person_type: dados.tipoPessoa, document: limparDocumento(dados.tipoPessoa, dados.documento) };
        return {
            name: nome, company_name: limpo(dados.empresa), cnpj: dados.tipoApoio === "pj" ? digitos(dados.cnpj) : null, responsible_cpf: dados.tipoApoio === "pf" ? digitos(dados.cpfResponsavel) : null, whatsapp: digitos(dados.whatsapp),
            site: limpo(dados.site) || null, areas: dados.areas, cep: digitos(dados.cep), address: dados.endereco,
            city: limpo(dados.cidade), uf: dados.uf, lat: dados.lat, lng: dados.lng,
            scope: dados.alcance, radius_km: dados.alcance === "km" ? dados.raio : null,
        };
    }

    async function enviar(passo, pular) {
        enviando = true;
        const botao = el("onbContinuar");
        const texto = botao.textContent;
        botao.disabled = true;
        el("onbSecundario").disabled = true;
        botao.textContent = "Salvando…";
        try {
            if (!pular) await passo.antes?.();
            await ctx.salvar(kind, payload());
            limparRascunho();
            if (kind !== "support") { try { localStorage.setItem("tc_tour:" + (ctx.tourId ? ctx.tourId(kind) : ctx.user?.id ?? "teste"), "pendente"); } catch { /* sem armazenamento */ } }
            const feito = kind;
            if (ctx.client) window.TCTrack?.("onboarding_done", { step: kind });
            fechar();
            ctx.concluir(feito);
        } catch (erro) {
            erroRodape(traduzir(erro));
            botao.textContent = texto;
            botao.disabled = false;
            el("onbSecundario").disabled = false;
        } finally {
            enviando = false;
        }
    }

    // ---------- abrir / fechar ----------
    function fechar() {
        destruirMapa();
        el("onboarding").hidden = true;
    }
    async function sair() {
        if (enviando) return;
        try { await ctx.client?.auth.signOut({ scope: "local" }); } catch { /* sai mesmo assim */ }
        fechar();
        el("login").hidden = false;
        window.TCEntrar?.reiniciar();
        ctx.aoSair?.();
    }
    el("onbSair").addEventListener("click", () => sair());

    function abrir(opcoes) {
        const cliente = opcoes.client;
        ctx = {
            ...opcoes,
            salvar: opcoes.salvar ?? (async (tipo, dadosEnvio) => {
                const registrations = { vendor: "app_vendor_registration", support: "app_support_registration" };
                const rpc = registrations[tipo];
                const { data, error } = rpc
                    ? await cliente.rpc(rpc, { p_data: dadosEnvio })
                    : await cliente.rpc("app_onboarding", { p_kind: tipo, p_data: dadosEnvio });
                if (error) throw error;
                return data;
            }),
            areas: opcoes.areas ?? (async () => {
                const { data, error } = await cliente.rpc("app_support_areas");
                if (error) throw error;
                return data;
            }),
        };
        areasCache = null;
        dados = { areas: [], produtos: [] };
        kindFixo = Boolean(opcoes.kind);
        enviando = false;
        el("login").hidden = true;
        el("onboarding").hidden = false;
        const rascunho = lerRascunho();
        const tipo = opcoes.kind ?? rascunho?.kind ?? null;
        if (tipo) { comecar(tipo, rascunho?.kind === tipo ? rascunho.i : 0); }
        else mostrarEscolha();
    }

    window.TCOnboarding = { abrir, fechar, cnpjOk, telefoneOk };
})();
