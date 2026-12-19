// Cadastro dentro do app: entrar, criar conta, escolha do perfil e etapas (conta real, servidor falso em memória).
const { test, expect } = require("@playwright/test");
const { abrirReal, aba } = require("./ajuda");

// Conta que acabou de entrar e ainda não escolheu o perfil.
const contaNova = extra => ({
    role: "consumer", me: { id: "u-novo", name: "", email: "novo@exemplo.com", meta: {} }, onboarding: "pending",
    convs: [], notices: [], products: [], profiles: [], markers: [], ...extra,
});
const semSessao = extra => contaNova({ semSessao: true, ...extra });

test("sem sessão: a tela de entrada é do app, não do site", async ({ context }) => {
    const p = await abrirReal(context, semSessao(), "#acessoForm");
    await expect(p).toHaveURL(/\/app\/$/);
    await expect(p.locator("#acessoTitulo")).toHaveText("Entrar na sua conta");
    // Google ainda desligado: o botão "Em breve" não aparece
    await expect(p.locator("#acessoGoogle")).toBeHidden();
    await expect(p.locator("#acessoVoltar")).toBeVisible();
    await expect(p.locator("#demoProfiles")).toBeHidden();
    await expect(p.locator("#acessoTermosLinha")).toBeHidden();
    await p.click("#acessoVoltar");
    await expect(p.locator("#acessoEscolha")).toBeVisible();
    await expect(p.locator("#acessoConta")).toBeHidden();
    expect(p.erros).toEqual([]);
});

test("entrar: senha errada avisa, senha certa leva à escolha do perfil", async ({ context }) => {
    const p = await abrirReal(context, semSessao(), "#acessoForm");
    await p.fill("#acessoEmail", "novo@exemplo.com");
    await p.fill("#acessoSenha", "errada");
    await p.click("#acessoEnviar");
    await expect(p.locator("#acessoMsg")).toHaveText("E-mail ou senha não conferem.");
    await p.fill("#acessoSenha", "senha-certa-123");
    await p.click("#acessoEnviar");
    await expect(p.getByRole("heading", { name: /Como você quer usar o app/ })).toBeVisible();
    await expect(p.locator(".onb-card")).toHaveCount(3);
    await expect(p.locator("#login")).toBeHidden();
    expect(p.erros).toEqual([]);
});

test("criar conta: pede os termos, valida a senha e mostra a tela do código", async ({ context }) => {
    const p = await abrirReal(context, semSessao(), "#acessoForm");
    await p.click("#acessoTroca");
    await expect(p.locator("#acessoTitulo")).toHaveText("Criar sua conta");
    await expect(p.locator("#acessoTermosLinha")).toBeVisible();
    await expect(p.locator("#acessoEsqueci")).toBeHidden();
    await p.fill("#acessoEmail", "maria@exemplo.com");
    await p.fill("#acessoSenha", "curta");
    await expect(p.locator("#acessoDica")).toContainText("faltam 3");
    await p.click("#acessoEnviar");
    await expect(p.locator("#acessoMsg")).toContainText("pelo menos 8 caracteres");
    await p.fill("#acessoSenha", "senha-longa-123");
    await p.click("#acessoEnviar");
    await expect(p.locator("#acessoMsg")).toContainText("aceite os Termos");
    await p.check("#acessoTermos");
    await p.click("#acessoEnviar");
    await expect(p.getByRole("heading", { name: "Digite o código" })).toBeVisible();
    await expect(p.locator("#confirmeEmail")).toHaveText("maria@exemplo.com");
    await expect(p.locator("#confirmeReenviar")).toBeDisabled(); // espera 60 s antes de reenviar
    await expect(p.locator("#confirmeReenviar")).toContainText("Reenviar em 0:");
    await expect(p.locator("#confirmeAbrir")).toBeHidden(); // exemplo.com não tem caixa de entrada conhecida
    const chamada = (await p.chamadas()).find(x => x.name === "signUp");
    expect(chamada.args.email).toBe("maria@exemplo.com");
    expect(chamada.args.options.emailRedirectTo).toMatch(/\/app\/$/);
    expect(chamada.args.options.data.role).toBeUndefined(); // quem escolhe o perfil é a pessoa, dentro do app
    await p.click("#confirmeVoltar");
    await expect(p.locator("#acessoTitulo")).toHaveText("Criar sua conta");
    await expect(p.locator("#acessoSenha")).toHaveValue("");
    expect(p.erros).toEqual([]);
});

test("esqueci a senha: pede o e-mail, manda o código e troca a senha dentro do app", async ({ context }) => {
    const p = await abrirReal(context, semSessao(), "#acessoForm");
    await p.click("#acessoEsqueci");
    await expect(p.locator("#acessoMsg")).toContainText("Escreva seu e-mail");
    await p.fill("#acessoEmail", "maria@exemplo.com");
    await p.click("#acessoEsqueci");
    await expect(p.getByRole("heading", { name: "Crie uma senha nova" })).toBeVisible();
    await expect(p.locator("#confirmeJaConfirmei")).toBeHidden();
    expect((await p.chamadas()).some(x => x.name === "resetPasswordForEmail")).toBe(true);
    await p.fill("#confirmeCodigo", "123456");
    await p.fill("#confirmeSenha", "curta");
    await p.click("#confirmeEnviar");
    await expect(p.locator("#confirmeMsg")).toContainText("pelo menos 8 caracteres");
    await p.fill("#confirmeSenha", "senha-nova-123");
    await p.click("#confirmeEnviar");
    await expect(p.getByRole("heading", { name: /Como você quer usar o app/ })).toBeVisible();
    const chamadas = await p.chamadas();
    expect(chamadas.find(x => x.name === "verifyOtp").args).toMatchObject({ email: "maria@exemplo.com", token: "123456", type: "recovery" });
    expect(chamadas.find(x => x.name === "updateUser").passwordProvided).toBe(true);
    expect(p.erros).toEqual([]);
});

async function criarConta(p) {
    await p.click("#acessoTroca");
    await p.fill("#acessoEmail", "maria@exemplo.com");
    await p.fill("#acessoSenha", "senha-longa-123");
    await p.check("#acessoTermos");
    await p.click("#acessoEnviar");
    await expect(p.getByRole("heading", { name: "Digite o código" })).toBeVisible();
}

test("código: errado e vencido avisam; os 6 números certos confirmam sozinhos e levam à escolha do perfil", async ({ context }) => {
    const p = await abrirReal(context, semSessao({ naoConfirmado: true }), "#acessoForm");
    await criarConta(p);
    await p.click("#confirmeEnviar");
    await expect(p.locator("#confirmeMsg")).toHaveText("Digite os 6 números do código.");
    await p.fill("#confirmeCodigo", "000000");
    await expect(p.locator("#confirmeMsg")).toHaveText("Código errado. Confira e tente de novo.");
    await p.fill("#confirmeCodigo", "999999");
    await expect(p.locator("#confirmeMsg")).toContainText("venceu");
    // colar com espaço e traço: o app limpa e confirma sozinho
    await p.fill("#confirmeCodigo", "123-456");
    await expect(p.getByRole("heading", { name: /Como você quer usar o app/ })).toBeVisible();
    await expect(p.locator("#login")).toBeHidden();
    const ultima = (await p.chamadas()).filter(x => x.name === "verifyOtp").pop();
    expect(ultima.args).toMatchObject({ email: "maria@exemplo.com", token: "123456", type: "signup" });
    expect(p.erros).toEqual([]);
});

test("entrar com conta não confirmada manda um código novo e abre a tela do código", async ({ context }) => {
    const p = await abrirReal(context, semSessao({ naoConfirmado: true }), "#acessoForm");
    await p.fill("#acessoEmail", "maria@exemplo.com");
    await p.fill("#acessoSenha", "senha-longa-123");
    await p.click("#acessoEnviar");
    await expect(p.getByRole("heading", { name: "Digite o código" })).toBeVisible();
    await expect(p.locator("#confirmeMsg")).toContainText("Mandamos um código novo");
    expect((await p.chamadas()).find(x => x.name === "resend").args).toMatchObject({ type: "signup", email: "maria@exemplo.com" });
    expect(p.erros).toEqual([]);
});

test("confirmou pelo link em outro lugar: o app entra sozinho ao voltar para a frente, ou pelo botão", async ({ context }) => {
    const p = await abrirReal(context, semSessao({ naoConfirmado: true }), "#acessoForm");
    await criarConta(p);
    // ainda não confirmado: o botão avisa e a tela continua
    await p.click("#confirmeJaConfirmei");
    await expect(p.locator("#confirmeMsg")).toContainText("Ainda não aparece como confirmado");
    // confirmou no navegador: ao voltar para o app, entra sozinho
    await p.evaluate(() => { window.__falso.naoConfirmado = false; });
    await p.evaluate(() => {
        Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true });
        document.dispatchEvent(new Event("visibilitychange"));
    });
    await expect(p.getByRole("heading", { name: /Como você quer usar o app/ })).toBeVisible({ timeout: 12_000 });
    expect(p.erros).toEqual([]);
});

test("comprar: nome, localização e direto para o mapa", async ({ context }) => {
    const p = await abrirReal(context, contaNova(), ".onb-cards");
    await expect(p.locator("#onbRodape")).toBeHidden();
    await p.getByRole("button", { name: /^Cliente/ }).click();
    await expect(p.locator(".onb-sobre")).toHaveText("Passo 1 de 2");
    await p.click("#onbContinuar");
    await expect(p.locator("#onbNomeErro")).toHaveText("Escreva seu nome.");
    await p.fill("#onbNome", "Marcelo Souza");
    await p.click("#onbContinuar");
    await expect(p.locator(".onb-sobre")).toHaveText("Passo 2 de 2");
    await expect(p.getByRole("heading", { name: "Mostrar quem está por perto" })).toBeVisible();
    await p.click("#onbSecundario"); // "Agora não"
    await expect(p.locator(".tab[data-tab=mapa]")).toHaveAttribute("aria-current", "page");
    const gravou = (await p.chamadas()).find(x => x.name === "app_onboarding");
    expect(gravou.args).toEqual({ p_kind: "consumer", p_data: { name: "Marcelo Souza" } });
    expect(p.erros).toEqual([]);
});

test("voltar refaz a escolha e o nome digitado fica", async ({ context }) => {
    const p = await abrirReal(context, contaNova(), ".onb-cards");
    await p.getByRole("button", { name: /^Cliente/ }).click();
    await p.fill("#onbNome", "Marcelo");
    await p.click("#onbVoltar");
    await expect(p.locator(".onb-card")).toHaveCount(3);
    await p.getByRole("button", { name: /^Vendedor/ }).click();
    await expect(p.locator("#onbNome")).toHaveValue("Marcelo");
});

for (const [tipo, documento, normalizado] of [
    ["pf", "529.982.247-25", "52998224725"],
    ["pj", "11.222.333/0001-81", "11222333000181"],
]) test(`vender: cadastro ${tipo.toUpperCase()} com negócio e produtos`, async ({ context }) => {
    const p = await abrirReal(context, contaNova(), ".onb-cards");
    await p.getByRole("button", { name: /^Vendedor/ }).click();
    await expect(p.locator(".onb-sobre")).toHaveText("Passo 1 de 4");
    await p.fill("#onbNome", "Zé da Silva");
    await p.click("#onbContinuar");
    // negócio: tudo obrigatório, menos o telefone
    await p.click("#onbContinuar");
    await expect(p.locator("#onbNegocioErro")).toHaveText("Dê um nome ao seu negócio.");
    await p.fill("#onbNegocio", "Pão do Zé");
    await p.click("#onbContinuar");
    await expect(p.locator("#onbCatErro")).toHaveText("Escolha a categoria do seu negócio.");
    await p.getByRole("radio", { name: "Pães" }).click();
    await p.fill("#onbTelefone", "11988887777");
    await expect(p.locator("#onbTelefone")).toHaveValue("(11) 98888-7777");
    await p.click("#onbContinuar");
    await p.selectOption("#onbTipoPessoa", tipo);
    await p.fill("#onbDocumento", "000");
    await p.click("#onbContinuar");
    await expect(p.locator("#onbDocumentoErro")).toBeVisible();
    await p.fill("#onbDocumento", documento);
    await p.click("#onbContinuar");
    // produtos
    await expect(p.getByRole("heading", { name: "Quais produtos você oferece?" })).toBeVisible();
    await p.click("#onbContinuar");
    await expect(p.locator("#onbProdutosErro")).toHaveText("Coloque pelo menos 1 produto.");
    await p.getByRole("textbox", { name: "Produto 1" }).fill("Pão francês");
    await p.getByRole("textbox", { name: "Produto 1" }).press("Enter");
    await p.getByRole("textbox", { name: "Produto 2" }).fill("pão FRANCÊS");
    await p.click("#onbContinuar");
    await expect(p.locator("#onbProdutosErro")).toContainText("aparece duas vezes");
    await p.getByRole("textbox", { name: "Produto 2" }).fill("Pão de queijo");
    await p.click("#onbContinuar");
    await expect(p.locator(".tab[data-tab=mapa]")).toHaveAttribute("aria-current", "page");
    await expect(p.locator(".tab[data-tab=produtos]")).toBeVisible(); // abas do vendedor
    const gravou = (await p.chamadas()).find(x => x.name === "app_vendor_registration");
    expect(gravou.args.p_data).toEqual({ name: "Zé da Silva", business_name: "Pão do Zé", category: "Pães", phone: "(11) 98888-7777", products: ["Pão francês", "Pão de queijo"], person_type: tipo, document: normalizado });
    expect(p.erros).toEqual([]);
});

test("cadastro de vendedor começado no site já vem preenchido e pula a escolha", async ({ context }) => {
    const estado = contaNova({ role: "vendor_incomplete", onboarding: "done", me: { id: "u-site", name: "Zé", email: "ze@exemplo.com",
        meta: { name: "Zé", business_name: "Pão do Zé", category: "Pães", onboarding_products: ["Pão francês", "Bolo"] } } });
    const p = await abrirReal(context, estado, "#onbNome");
    await expect(p.locator("#onbNome")).toHaveValue("Zé");
    await expect(p.locator("#onbVoltar")).toBeHidden(); // não há o que escolher
    await p.click("#onbContinuar");
    await expect(p.locator("#onbNegocio")).toHaveValue("Pão do Zé");
    await expect(p.getByRole("radio", { name: "Pães" })).toHaveAttribute("aria-checked", "true");
});

test("o rascunho fica: recarregar volta para a mesma etapa", async ({ context }) => {
    const p = await abrirReal(context, contaNova(), ".onb-cards");
    await p.getByRole("button", { name: /^Vendedor/ }).click();
    await p.fill("#onbNome", "Zé da Silva");
    await p.click("#onbContinuar");
    await p.fill("#onbNegocio", "Pão do Zé");
    await p.reload();
    await expect(p.locator("#onbNegocio")).toBeVisible();
    await expect(p.locator(".onb-sobre")).toHaveText("Passo 2 de 4");
});

test("erro do servidor aparece em português e dá para tentar de novo", async ({ context }) => {
    const p = await abrirReal(context, contaNova({ falhaOnboarding: "Essa conta já tem outro perfil." }), ".onb-cards");
    await p.getByRole("button", { name: /^Cliente/ }).click();
    await p.fill("#onbNome", "Marcelo");
    await p.click("#onbContinuar");
    await p.click("#onbSecundario");
    await expect(p.locator("#onbErro")).toHaveText("Essa conta já tem outro perfil.");
    await expect(p.locator("#onbContinuar")).toBeEnabled();
});

test("sair do cadastro volta para a entrada", async ({ context }) => {
    const p = await abrirReal(context, contaNova(), ".onb-cards");
    await p.click("#onbSair");
    await expect(p.locator("#acessoEscolha")).toBeVisible();
    await expect(p.locator("#onboarding")).toBeHidden();
});

test("tour: aparece depois do cadastro, passa pelas abas, conclui e não volta; dá para rever no Perfil", async ({ context }) => {
    const p = await abrirReal(context, contaNova(), ".onb-cards");
    await p.getByRole("button", { name: /^Cliente/ }).click();
    await p.fill("#onbNome", "Marcelo Souza");
    await p.click("#onbContinuar");
    await p.click("#onbSecundario");
    const tour = p.locator(".tour");
    await expect(tour.getByRole("heading", { name: "Mapa" })).toBeVisible();
    await tour.getByRole("button", { name: "Próximo" }).click();
    await expect(tour.getByRole("heading", { name: "Buscar" })).toBeVisible();
    await expect(p.locator(".tab[data-tab=buscar]")).toHaveAttribute("aria-current", "page");
    await tour.getByRole("button", { name: "Próximo" }).click();
    await tour.getByRole("button", { name: "Próximo" }).click();
    await tour.getByRole("button", { name: "Finalizar" }).click();
    await expect(tour.getByRole("heading", { name: "Tudo pronto!" })).toBeVisible();
    await tour.getByRole("button", { name: "Começar" }).click();
    await expect(tour).toHaveCount(0);
    expect(await p.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith("tc_tour:")).map(k => localStorage[k]))).toEqual(["feito"]);
    await p.locator(".tab[data-tab=perfil]").click();
    await p.click("#reverTour");
    await expect(p.locator(".tour").getByRole("heading", { name: "Mapa" })).toBeVisible();
    await p.keyboard.press("Escape");
    await expect(p.locator(".tour")).toHaveCount(0);
});

const empresa = extra => ({ company_name: "Contábil Exemplo", cnpj: "11222333000181", whatsapp: "(11) 99999-0000", areas: ["Contabilidade"], city: "São Paulo", uf: "SP", scope: "brasil", radius_km: null, accepting: true, status: "approved", ...extra });

test("Rede de Apoio em verificação: linha do tempo sem abas", async ({ context }) => {
    const p = await abrirReal(context, contaNova({ role: "support_pending", onboarding: "done", apoio: empresa({ status: "pending" }) }), "#apoioStatus");
    await expect(p.getByRole("heading", { name: "Sua empresa está em verificação" })).toBeVisible();
    await expect(p.getByText("Em verificação").first()).toBeVisible();
    await expect(p.getByRole("link", { name: "Falar com a gente" })).toHaveAttribute("href", /^https:\/\/wa\.me\/5511919208046/);
    await expect(p.locator("#tabbar")).toBeHidden();
    expect(p.erros).toEqual([]);
});

test("Rede de Apoio recusada mostra o recado da equipe", async ({ context }) => {
    const p = await abrirReal(context, contaNova({ role: "support_rejected", onboarding: "done", apoio: empresa({ status: "rejected", review_note: "CNPJ não confere." }) }), "#apoioStatus");
    await expect(p.getByText("CNPJ não confere.")).toBeVisible();
});

test("empresa aprovada: Minha empresa, chave de novos clientes liga e desliga", async ({ context }) => {
    const p = await abrirReal(context, contaNova({ role: "support", onboarding: "done", me: { id: "u-emp", name: "Contábil Exemplo", email: "e@x.com", meta: {} }, apoio: empresa() }));
    await expect(p.locator(".tab")).toHaveCount(2);
    const chave = p.getByRole("switch", { name: /aceitando novos clientes/i });
    await expect(chave).toHaveAttribute("aria-checked", "true");
    await chave.click();
    await expect(p.getByRole("switch")).toHaveAttribute("aria-checked", "false");
    await expect(p.getByText(/Sua empresa está fora da lista/)).toBeVisible();
    expect((await p.chamadas()).find(x => x.name === "app_support_accepting").args).toEqual({ p_on: false });
    await expect(p.getByText("Como os vendedores te veem")).toBeVisible();
    // primeira visita: "Como funciona" aberto
    await expect(p.locator(".apoio-como-det")).toHaveJSProperty("open", true);
    // ficha completa na aba Dados
    await p.getByRole("button", { name: "Ver dados da empresa" }).click();
    await expect(p.getByRole("heading", { name: "Dados da empresa" })).toBeVisible();
    await expect(p.getByText("11.222.333/0001-81")).toBeVisible();
    expect(p.erros).toEqual([]);
});

test("vendedor: botão Ajuda escolhe a área e abre o WhatsApp da empresa mais perto", async ({ context }) => {
    const p = await abrirReal(context, contaNova({ role: "vendor", onboarding: "done", me: { id: "u-v", vendorId: "v1", name: "Zé", business: "Pão do Zé", email: "v@x.com", meta: {} },
        areas: [{ slug: "contabilidade", label: "Contabilidade" }], perto: [{ id: "e1", company_name: "Contábil Exemplo", whatsapp: "(11) 99999-0000", areas: ["Contabilidade"], scope: "brasil", distance_km: 2.3 }] }));
    await p.click("#topAjuda");
    await expect(p.getByRole("heading", { name: "Você precisa de ajuda com o quê?" })).toBeVisible();
    await p.getByRole("button", { name: "Contabilidade" }).click();
    await expect(p.getByRole("heading", { name: "Quem pode ajudar" })).toBeVisible();
    await expect(p.getByText("a 2,3 km")).toBeVisible();
    const href = await p.getByRole("link", { name: "Chamar no WhatsApp" }).getAttribute("href");
    expect(href).toBe("https://wa.me/5511999990000?text=" + encodeURIComponent("Oi! Vi vocês no Tá Chegando e preciso de ajuda com contabilidade."));
});

test("vendedor sem empresa por perto vê a mensagem de rede crescendo", async ({ context }) => {
    const p = await abrirReal(context, contaNova({ role: "vendor", onboarding: "done", me: { id: "u-v", vendorId: "v1", name: "Zé", business: "Pão do Zé", email: "v@x.com", meta: {} }, areas: [{ slug: "seguros", label: "Seguros" }], perto: [] }));
    await p.click("#topAjuda");
    await p.getByRole("button", { name: "Seguros" }).click();
    await expect(p.getByText("A rede está crescendo.")).toBeVisible();
});

test("admin aprova uma empresa em verificação", async ({ context }) => {
    const p = await abrirReal(context, contaNova({ role: "admin", onboarding: "done", me: { id: "u-a", name: "Admin", email: "a@x.com", meta: {} }, fila: [{ id: "e1", ...empresa({ status: "pending" }), responsible: "Ana", email: "ana@x.com" }] }));
    await p.locator(".tab[data-tab=usuarios]").click();
    await expect(p.getByText("Contábil Exemplo")).toBeVisible();
    await p.getByRole("button", { name: /Ver cadastro/ }).first().click();
    await p.getByRole("button", { name: "Aprovar empresa" }).click();
    await expect.poll(async () => (await p.chamadas()).filter(x => x.name === "app_admin_support" && x.args.p_action === "approve").length).toBe(1);
});
