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

test("preço do catálogo calcula as vendas e as retiradas com motivo atualizam o saldo", async ({ context }) => {
    const page = await abrirReal(context, real("vendor"));
    await aba(page, "produtos");
    await page.click("#productNew");
    await page.fill("#productName", "Bolo");
    await page.fill("#productPrice", "25,00");
    await page.click("#productSave");
    await expect(page.locator("#sellerProducts")).toContainText(/R\$\s*25,00/);
    await aba(page, "vendas");
    await expect(page.locator("#salesDayTotal")).toHaveText(/R\$\s*0,00/);
    await page.click("#saleNew");
    await page.locator("#saleProduct").selectOption({ label: "Bolo · R$\u00a025,00" });
    await page.fill("#saleQuantity", "4");
    await expect(page.locator("#saleTotal")).toContainText(/R\$\s*100,00/);
    await page.getByRole("button", { name: "Concluir venda" }).click();
    await expect(page.locator("#salesDayTotal")).toHaveText(/R\$\s*100,00/);
    await expect(page.locator("#salesWeekTotal")).toHaveText(/R\$\s*100,00/);
    await expect(page.locator("#salesDayCount")).toHaveText("1 venda");
    await expect(page.locator("#salesWeekCount")).toHaveText("1 venda");
    await expect(page.locator("#salesRecent li")).toContainText("4 × Bolo");
    const launch = (await page.chamadas()).find(call => call.name === "app_vendor_sales" && call.args.p_action === "sell");
    expect(launch.args.p_data).toMatchObject({ product: "p-1", quantity: 4, unit_cents: 2500 });
    await page.click("#saleAdjust");
    await expect(page.locator("#saleAdjustmentAmount")).toHaveValue("");
    await page.fill("#saleAdjustmentAmount", "20,00");
    await page.getByRole("button", { name: "Salvar retirada" }).click();
    await expect(page.locator("#saleAdjustmentForm")).toBeVisible();
    await page.fill("#saleAdjustmentNote", "Almoço");
    await page.getByRole("button", { name: "Salvar retirada" }).click();
    await expect(page.locator("#salesDayBalance")).toContainText(/R\$\s*80,00/);
    await expect(page.locator("#salesWeekBalance")).toContainText(/R\$\s*80,00/);
    await expect(page.locator("#salesDayTotal")).toHaveText(/R\$\s*100,00/);
    await expect(page.locator("#salesAdjustments li").first()).toContainText(/Almoço.*-R\$\s*20,00/);
    await page.click("#saleAdjust");
    await page.fill("#saleAdjustmentAmount", "-5,00");
    await page.fill("#saleAdjustmentNote", "Transporte");
    await page.getByRole("button", { name: "Salvar retirada" }).click();
    await expect(page.locator("#saleAdjustmentError")).toContainText("Informe um valor positivo");
    await page.fill("#saleAdjustmentAmount", "5,00");
    await page.getByRole("button", { name: "Salvar retirada" }).click();
    await expect(page.locator("#salesDayBalance")).toContainText(/R\$\s*75,00/);
    await expect(page.locator("#salesWeekBalance")).toContainText(/R\$\s*75,00/);
    await expect(page.locator("#salesAdjustments li")).toHaveCount(2);
    const withdrawals = (await page.chamadas()).filter(call => call.name === "app_vendor_sales" && call.args.p_action === "withdraw");
    expect(withdrawals.map(call => call.args.p_data)).toEqual([
        { id: expect.any(String), day: expect.any(String), amount_cents: 2000, reason: "Almoço" },
        { id: expect.any(String), day: expect.any(String), amount_cents: 500, reason: "Transporte" },
    ]);
    expect(page.erros).toEqual([]);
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
    await expect(page.locator('[data-view="vendas"].tela')).toBeHidden();
    await expect(page.locator('.tab[data-tab="vendas"]')).toHaveCount(0);
});

test("vendedor pausa o sonar ao abrir o registro de venda, mesmo com GPS em movimento", async ({ context }) => {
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
    await vendor.evaluate(() => { window.__parado = false; });
    await expect(buyer.locator(".tachegando-map-marker.em-movimento")).toHaveCount(1, { timeout: 10_000 });
    await vendor.click("#saleOnRoute");
    await expect(vendor.locator("#saleForm")).toBeVisible();
    await expect(buyer.locator(".tachegando-map-marker.em-movimento")).toHaveCount(0);
    await vendor.locator("#saleProduct").selectOption("33f21ad6-a609-42bf-a69d-22d09ee5fb94");
    await vendor.fill("#saleQuantity", "5");
    await vendor.getByRole("button", { name: "Concluir venda" }).click();
    await aba(vendor, "vendas");
    await expect(vendor.locator("#salesDayTotal")).toHaveText(/R\$\s*22,50/);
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
