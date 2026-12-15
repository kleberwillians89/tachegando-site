const { test, expect } = require("@playwright/test");
const { abrir, abrirReal, aba } = require("./ajuda");

const real = (role, extra = {}) => ({
    role, me: { id: role + "-user", vendorId: role === "vendor" ? "v-1" : null, name: "Conta de teste" },
    convs: [], notices: [], products: [], profiles: [], markers: [], ...extra,
});

test.beforeEach(async ({ context }) => {
    await context.route("**/leaflet@1.9.4/dist/leaflet.js", route => route.fulfill({
        contentType: "application/javascript", path: require.resolve("leaflet/dist/leaflet.js"),
    }));
});

test("catálogo preserva produtos existentes sem exibir preço ou abrir área financeira", async ({ context }) => {
    const state = real("vendor", { products: [{ id: "p-1", name: "Bolo", cents: 2500, stock: 4, photos: [], revision: 1 }] });
    const page = await abrirReal(context, state);
    await aba(page, "produtos");
    await expect(page.locator("#sellerProducts")).toContainText("Bolo");
    await expect(page.locator("#sellerProducts")).not.toContainText("25,00");
    await page.getByRole("button", { name: "Editar Bolo" }).click();
    await expect(page.locator("#productPrice")).toHaveCount(0);
    await page.fill("#productName", "Bolo de laranja");
    await page.click("#productSave");
    await expect(page.locator("#sellerProducts")).toContainText("Bolo de laranja");
    await expect(page.locator('.tab[data-tab="vendas"]')).toHaveCount(0);
    await aba(page, "perfil");
    await expect(page.getByRole("button", { name: /Pix de recebimento/ })).toBeVisible();
    expect(page.erros).toEqual([]);
});

test("cliente confirma o recebimento de uma solicitação já atendida", async ({ context }) => {
    const conv = { id: "c-1", vendorId: "v-1", peerId: "v-user", name: "Ambulante", unread: 0, messages: [
        { id: "call-1", kind: "call", own: true, text: "Pode me atender?", at: new Date().toISOString(), journey: { arrangedAt: new Date().toISOString() } },
    ] };
    const page = await abrirReal(context, real("consumer", { convs: [conv] }));
    await aba(page, "conversas");
    await page.getByRole("button", { name: /Ambulante/ }).click();
    await page.getByRole("button", { name: "Confirmar recebimento" }).click();
    await expect(page.locator("#chatJourneyStatus")).toHaveText("Recebimento confirmado pelo cliente.");
    expect((await page.chamadas()).find(call => call.name === "app_journey_request" && call.args.p_action === "receive")?.args.p_request_id).toBe("call-1");
    expect(page.erros).toEqual([]);
});

test("Super Admin vê as duas jornadas e filtra o período", async ({ context }) => {
    const page = await abrirReal(context, real("admin"));
    await aba(page, "jornadas");
    await expect(page.getByRole("heading", { name: "Jornada do vendedor" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Jornada do cliente" })).toBeVisible();
    await expect(page.locator("#painelJornadas")).toContainText("Clientes com recebimento confirmado");
    await expect(page.locator("#painelJornadas")).toContainText("2 min");
    await page.locator("#painelJornadas [data-periodo='7']").click();
    await expect.poll(async () => (await page.chamadas()).find(c => c.name === "app_admin_journeys" && c.args.p_days === 7)?.args.p_days).toBe(7);
    await expect(page.locator('.tab[data-tab="receita"]')).toHaveCount(0);
});

test("cliente não abre vendas e vê o sonar somente quando o mapa indica movimento", async ({ context }) => {
    const marker = { vendor_id: "v-1", latitude: -23.55, longitude: -46.63, name: "Vendedor" };
    const page = await abrirReal(context, real("consumer", { markers: [marker] }));
    await expect(page.locator(".tachegando-map-marker")).toHaveCount(1);
    await expect(page.locator(".tachegando-map-marker.em-movimento")).toHaveCount(0);
    await page.evaluate(() => { window.__falso.markers[0].moving = true; });
    await expect(page.locator(".tachegando-map-marker.em-movimento")).toHaveCount(1);
    await page.evaluate(() => { window.__falso.markers[0].moving = false; location.hash = "#/vendas"; });
    await expect(page.locator(".tachegando-map-marker.em-movimento")).toHaveCount(0);
    await expect(page.locator('[data-view="vendas"].tela')).toHaveCount(0);
    await expect(page.locator('.tab[data-tab="vendas"]')).toHaveCount(0);
});

test("o sonar acompanha o movimento e para quando o vendedor fica imóvel", async ({ context }) => {
    await context.addInitScript(() => {
        window.__parado = false;
        let latitude = -23.55;
        Object.defineProperty(navigator, "geolocation", { value: {
            getCurrentPosition: callback => {
                const stopped = window.__parado;
                if (!stopped) latitude += 0.00012;
                callback({ coords: { latitude, longitude: -46.63, speed: stopped ? 0 : 2.6, accuracy: 5 }, timestamp: Date.now() });
            },
        } });
    });
    const vendor = await abrir(context, "vendor");
    const buyer = await abrir(context, "consumer");
    await vendor.bringToFront();
    await vendor.click("#startGps");
    await expect(buyer.locator(".tachegando-map-marker.em-movimento")).toHaveCount(1, { timeout: 12_000 });
    await vendor.evaluate(() => { window.__parado = true; });
    await expect(buyer.locator(".tachegando-map-marker.em-movimento")).toHaveCount(0, { timeout: 10_000 });

});

test("perfil real solicita troca de e-mail e salva senha após validação e código", async ({ context }) => {
    const page = await abrirReal(context, real("vendor", { exigirCodigo: true }));
    await aba(page, "perfil");
    await page.click("#profileChangeEmail");
    await page.fill("#accountNewEmail", "novo@exemplo.com");
    await page.getByRole("button", { name: "Solicitar alteração" }).click();
    await expect(page.locator("#accountEmailStatus")).toContainText("Solicitação enviada");
    await expect(page.locator("#profileEmail")).toHaveText("real@exemplo.com");
    await page.locator("#sheet").getByRole("button", { name: "Fechar", exact: true }).click();
    await page.click("#profileChangePassword");
    await page.fill("#accountNewPassword", "exemplo-forte");
    await page.fill("#accountConfirmPassword", "exemplo-errado");
    await page.getByRole("button", { name: "Salvar senha" }).click();
    await expect(page.locator("#accountPasswordStatus")).toContainText("precisam ser iguais");
    await page.fill("#accountConfirmPassword", "exemplo-forte");
    await page.getByRole("button", { name: "Salvar senha" }).click();
    await expect(page.locator("#accountPasswordCode")).toBeVisible();
    await page.fill("#accountPasswordCode", "789012");
    await page.getByRole("button", { name: "Salvar senha" }).click();
    await expect(page.locator("#toast")).toContainText("Senha atualizada");
    const auth = (await page.chamadas()).filter(call => call.name === "updateUser");
    expect(auth.map(call => [call.email, call.passwordProvided, call.nonceProvided])).toEqual([
        ["novo@exemplo.com", false, false], [undefined, true, false], [undefined, true, true],
    ]);
    expect(auth[0].redirect).toMatch(/\/app\/$/);
});
