const { test, expect } = require("@playwright/test");
const { abrirReal, aba } = require("./ajuda");

const base = () => ({
    role: "consumer", me: { id: "u-cliente", name: "Marcelo" },
    convs: [], notices: [], products: [], profiles: [],
    markers: [{ vendor_id: "v-1", name: "Pães da Thauane", latitude: -23.5503, longitude: -46.6331, transport: "bicycle", has_photo: false, avatar_revision: null }],
});

test("conta real (cliente): só vendedores reais, mensagem real e aviso do servidor", async ({ context }) => {
    const c = await abrirReal(context, { ...base(), notices: [
        { id: "n1", kind: "message", title: "Pães da Thauane respondeu", text: "🛵 Tô chegando!", go: "conversas", at: new Date().toISOString(), read: false },
    ] });
    // Nenhum vendedor de demonstração, e o botão de mensagem está ativo.
    await aba(c, "buscar");
    await expect(c.locator("#vendorList .cartao")).toHaveCount(1, { timeout: 15_000 });
    await expect(c.locator("#vendorList")).not.toContainText("Tapioca");
    await expect(c.locator("#topBellBadge")).toHaveText("1");
    await aba(c, "mapa");
    const botao = c.locator("#callVendor");
    await expect(botao).not.toHaveAttribute("aria-disabled", "true");
    await botao.click();
    await expect(c.locator("#chatInput")).toBeVisible();
    // Abrir a conversa não envia nada ao servidor.
    expect((await c.chamadas()).filter(x => x.name === "tc_web_pilot" && /chat_/.test(x.args.p_action))).toHaveLength(0);
    await c.fill("#chatInput", "Oi, tem pão quente?");
    await c.keyboard.press("Enter");
    await expect(c.locator("#chatMessages")).toContainText("tem pão quente");
    const acoes = (await c.chamadas()).filter(x => x.name === "tc_web_pilot").map(x => x.args.p_action);
    expect(acoes).toEqual(expect.arrayContaining(["chat_call", "chat_send"]));
    await c.locator("#appBack").click();
    await aba(c, "conversas");
    await expect(c.locator("#inboxList")).toContainText("Pães da Thauane");
    // Sino: lê do servidor e marca como lido ao fechar.
    await c.click("#topBell");
    await expect(c.locator("#avisosLista")).toContainText("respondeu");
    await c.waitForTimeout(600);
    await c.keyboard.press("Escape");
    await expect(c.locator("#topBellBadge")).toBeHidden();
    expect((await c.chamadas()).some(x => x.name === "tc_web_notices" && x.args.p_action === "read")).toBe(true);
    expect(c.erros).toEqual([]);
});

test("conta real (vendedor): chamados do servidor, responder, perfil e produtos", async ({ context }) => {
    const estado = { ...base(), role: "vendor", me: { id: "u-vend", vendorId: "v-1", name: "Thauane", business: "Pães da Thauane" }, markers: [],
        convs: [{ id: "c1", vendorId: "v-1", peerId: "u-cli", name: "Marcelo", unread: 1, messages: [
            { id: "m1", own: false, kind: "call", text: "👋 Oi! Quero fazer um pedido.", at: new Date().toISOString() }] }],
        products: [{ id: "p1", name: "Pão francês", cents: 0, stock: 0, photos: [], revision: 1 }] };
    const v = await abrirReal(context, estado);
    await aba(v, "chamados");
    const linha = v.locator("#callList .conversa-linha").first();
    await expect(linha).toContainText("Marcelo");
    await expect(linha).toContainText("Oi! Quero fazer um pedido");
    await linha.click();
    await expect(v.locator("#chatOnWay")).toBeEnabled();
    await v.click("#chatOnWay");
    await expect(v.locator("#chatMessages")).toContainText("Tô chegando");
    const enviados = (await v.chamadas()).filter(x => x.name === "tc_web_pilot" && x.args.p_action === "chat_send");
    expect(enviados[0].args.p_data.kind).toBe("on-way");
    expect((await v.chamadas()).some(x => x.name === "tc_web_mark_read")).toBe(true);

    // Perfil: nome vai ao servidor.
    await v.locator("#appBack").click();
    await aba(v, "perfil");
    await expect(v.locator("#profileName")).toContainText("Pães da Thauane");
    await v.click("#profileEdit");
    await v.fill("#profileNameInput", "Pães da Thauane Premium");
    await v.click("#profileSave");
    await expect(v.locator("#profileName")).toContainText("Premium");
    expect((await v.chamadas()).some(x => x.name === "tc_web_save_name" && x.args.p_name === "Pães da Thauane Premium")).toBe(true);

    // Produtos: lista e salva sem preço nem estoque informados.
    await aba(v, "produtos");
    await expect(v.locator("#sellerProducts")).toContainText("Pão francês");
    await v.click("#productNew");
    await v.fill("#productName", "Bolo de fubá");
    await v.click("#productSave");
    await expect(v.locator("#sellerProducts")).toContainText("Bolo de fubá");
    expect(v.erros).toEqual([]);
});

test("conta real (Super Admin): lista usuários e suspende vendedor no servidor", async ({ context }) => {
    const estado = { ...base(), role: "admin", me: { id: "u-adm", name: "Admin" }, markers: [],
        profiles: [{ id: "v-user", name: "Pães da Thauane", email: "t@exemplo.com", role: "vendor", onlineSince: null, lastLogin: Date.now(), suspended: false, reason: "" }] };
    const a = await abrirReal(context, estado);
    await aba(a, "usuarios");
    await a.locator("#adminProfiles [data-detail-id]").filter({ hasText: "Thauane" }).first().click();
    await a.locator("#userActions .btn").click();
    await a.fill("#accessReason", "Mensalidade em aberto");
    await a.click("#accessForm button[type=submit]");
    await expect.poll(async () => (await a.chamadas()).some(x => x.args.p_action === "admin_access" && x.args.p_data.suspended === true)).toBe(true);
});

// O /app é o aplicativo de verdade: sem perfis de teste e, ao entrar, cada perfil cai na sua primeira aba.
test("/app: sem botões de teste e primeira aba de cada perfil", async ({ context }) => {
    const primeira = { consumer: "mapa", vendor: "mapa", admin: "inicio" };
    for (const role of ["consumer", "vendor", "admin"]) {
        const estado = { ...base(), role, markers: [], me: { id: "u-" + role, vendorId: role === "vendor" ? "v-1" : null, name: "Teste", business: "Teste" } };
        const page = await abrirReal(context, estado);
        await expect(page.locator(`.tab[data-tab=${primeira[role]}]`)).toHaveAttribute("aria-current", "page");
        await expect(page.locator("#demoProfiles")).toBeHidden();
        await expect(page.locator(".chip-teste")).toHaveCount(0);
        await page.close();
    }
});

test("/app sem sessão mostra o login do app e não manda para o site", async ({ page }) => {
    await page.addInitScript(() => { try { localStorage.setItem("tc_pwa_installed", "1"); } catch {} });
    await page.route(/supabase-js@.*supabase\.min\.js/, route => route.fulfill({ contentType: "application/javascript",
        body: "window.supabase={createClient:()=>({auth:{getSession:async()=>({data:{session:null},error:null})}})};" }));
    let foiParaOSite = false;
    await page.route(/\/cadastro/, route => { foiParaOSite = true; route.fulfill({ contentType: "text/html", body: "<title>site</title>" }); });
    await page.goto("/app/");
    await page.locator("#acessoJaTemConta").click();
    await expect(page.locator("#acessoForm")).toBeVisible();
    await expect(page).toHaveURL(/\/app\/$/);
    expect(foiParaOSite).toBe(false);
});

const vendedorReal = extra => ({ ...base(), role: "vendor", me: { id: "u-vend", vendorId: "v-1", name: "Thauane", business: "Pães da Thauane" }, markers: [], convs: [], products: [], ...extra });

test("conta real (vendedor): sem cobrança, a conta segue ativa e sem vencimento informado", async ({ context }) => {
    const v = await abrirReal(context, vendedorReal({}));
    await aba(v, "perfil");
    await expect(v.locator("#profileSub")).toBeHidden();
    await expect(v.locator("#faixaAssinatura")).toBeHidden();
    await expect(v.locator("#profileSim")).toBeHidden();
    await expect(v.locator("#profileAccountStatus")).toHaveAttribute("data-active", "true");
    await expect(v.locator("#profileAccountRenewal")).toHaveText("Sem vencimento informado");
    expect((await v.chamadas()).some(x => x.name === "app_get_billing")).toBe(true);
    expect(v.erros).toEqual([]);
});

test("conta real (vendedor): data, avisos e contato para regularizar a mensalidade", async ({ context }) => {
    const due = Date.now() + 45 * 3_600_000;
    const dia = new Intl.DateTimeFormat("pt-BR", {
        day: "2-digit", month: "2-digit", year: "numeric", timeZone: "America/Sao_Paulo",
    }).format(due);
    const noticeId = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
    const v = await abrirReal(context, vendedorReal({
        billing: { live: true, trialEndsAt: Date.now() - 86_400_000, paidUntil: due, method: "card", cancelAt: null, payments: [] },
        notices: [{ id: noticeId, kind: "call", title: "Novo chamado", text: "Pedido de parada.", go: "chamados", at: new Date().toISOString(), read: false }],
    }));
    await aba(v, "perfil");
    await expect(v.locator("#profileAccountStatus")).toHaveText("Ativa");
    await expect(v.locator("#profileAccountStatus")).toHaveAttribute("data-active", "true");
    await expect(v.locator("#profileAccountRenewal")).toHaveText("Vence em " + dia + " · Faltam 2 dias");
    await aba(v, "mapa");
    await v.locator("#topBell").click();
    const reminder = v.getByRole("link", { name: /Sua mensalidade vence em 2 dias/ });
    await expect(reminder).toContainText("Vencimento em " + dia);
    await expect(reminder).toContainText("Falar com o suporte pelo WhatsApp");
    await expect(reminder).toHaveAttribute("href", /^https:\/\/wa\.me\//);
    await v.locator("#sheet").getByRole("button", { name: "Fechar", exact: true }).click();
    await expect.poll(async () => (await v.chamadas()).filter(x => x.name === "tc_web_notices" && x.args.p_action === "read").at(-1)?.args.p_ids).toEqual([noticeId]);
    await v.reload();
    await v.locator("#topBell").click();
    await expect(reminder).toHaveAttribute("data-nova", "false");
    expect(v.erros).toEqual([]);
});

test("conta real (vendedor): com a cobrança ligada, o cartão do plano aparece com os dias do servidor", async ({ context }) => {
    const v = await abrirReal(context, vendedorReal({ billing: { live: true, trialEndsAt: Date.now() + 9.5 * 86_400_000, paidUntil: 0, method: null, cancelAt: null, payments: [] } }));
    await aba(v, "perfil");
    await expect(v.locator("#faixaAssinatura")).toBeVisible();
    await expect(v.locator("#faixaTitulo")).toHaveText("Você está no teste grátis");
    await expect(v.locator("#faixaDias")).toHaveText("10 dias grátis restantes de 15");
    await expect(v.locator("#profileSim")).toBeHidden(); // simulador é só do teste
    await v.click("#faixaBotao");
    await expect(v.locator("#planoLp")).toBeVisible();
    // Pagar ainda não está ligado: avisa em vez de fingir.
    await v.click("#planoAssinar");
    await v.click("#payPixGerar");
    await expect(v.locator("#toast")).toContainText("ainda está sendo ligado");
    expect(v.erros).toEqual([]);
});
