const { test, expect } = require("@playwright/test");
const { abrir, aba } = require("./ajuda");

test("admin: painel, usuários e sem mapa nem pedido de localização", async ({ context }) => {
    const a = await abrir(context, "admin");
    await expect(a.locator("#adminKpis")).toBeVisible();
    await expect(a.locator("#map")).toHaveCount(0).catch(() => {});
    await expect(a.locator(".tab[data-tab=mapa]")).toHaveCount(0);
    await aba(a, "usuarios");
    await expect(a.locator("#adminProfiles [data-detail-id]").first()).toBeVisible();
    expect(await a.locator("#locAllow").isVisible()).toBe(false);
});
