const { test, expect } = require("@playwright/test");
const { abrir } = require("./ajuda");

test("cliente: pergunta a localização no mapa, e se dispensar a faixa continua oferecendo", async ({ context }) => {
    await context.clearPermissions();
    const c = await abrir(context, "consumer");
    await expect(c.locator("#locSkip")).toBeVisible();
    // Abrir a folha sozinha não conta como resposta: só o "Agora não" (ou fechar) dispensa.
    expect(await c.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith("tc_loc_dispensada")))).toEqual([]);
    await c.click("#locSkip");
    expect(await c.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith("tc_loc_dispensada")).length)).toBe(1);
    await expect(c.locator("#locSkip")).toBeHidden();
    // Sem localização, o mapa mostra a faixa para ativar a qualquer momento.
    await expect(c.locator("#locFaixa")).toBeVisible();
    await c.click("#locFaixa");
    await expect(c.locator("#locAllow")).toBeVisible();
});

test("cliente: a dispensa é por conta (outro perfil no mesmo aparelho ainda é perguntado)", async ({ context }) => {
    await context.clearPermissions();
    await context.addInitScript(() => { try { localStorage.setItem("tc_loc_dispensada", "1"); localStorage.setItem("tc_loc_dispensada:outra-conta", "1"); } catch {} });
    const c = await abrir(context, "consumer");
    await expect(c.locator("#locSkip")).toBeVisible();
});

test("cliente: com a localização liberada a faixa some", async ({ context }) => {
    await context.grantPermissions(["geolocation"]);
    await context.setGeolocation({ latitude: -23.55, longitude: -46.63 });
    const c = await abrir(context, "consumer");
    await expect(c.locator("#locFaixa")).toBeHidden();
    await expect(c.locator("#locSkip")).toBeHidden();
});
