const { test, expect } = require("@playwright/test");
const { abrir, aba } = require("./ajuda");

// Ao recarregar com sessão, a tela de entrada ("Escolha um perfil") nunca pode aparecer antes do app.
test("recarregar não pisca a tela de entrada e volta na aba em que estava", async ({ context }) => {
    await context.addInitScript(() => {
        window.__entradaVista = false;
        const olhar = () => {
            const login = document.getElementById("login");
            if (login && !login.hidden && login.offsetParent !== null) window.__entradaVista = true;
            if (!window.__parar) requestAnimationFrame(olhar);
        };
        requestAnimationFrame(olhar);
    });
    const v = await abrir(context, "vendor");
    await aba(v, "produtos");
    await v.reload();
    await expect(v.locator("#tabbar")).toBeVisible();
    await expect(v.locator(".tab[data-tab=produtos]")).toHaveAttribute("aria-current", "page");
    await expect(v.locator("#boot")).toBeHidden();
    expect(await v.evaluate(() => window.__entradaVista)).toBe(false);
});

test("sem sessão, a escolha de perfil aparece depois do carregamento", async ({ page }) => {
    await page.goto("/homologacao/");
    await expect(page.locator("[data-profile=vendor]")).toBeVisible();
    await expect(page.locator("#boot")).toBeHidden();
});

test("carregamento demorado troca o spinner pelo esqueleto do app", async ({ page }) => {
    // Segura o script principal para simular rede lenta.
    await page.route(/demo-interface\.js/, async route => { await new Promise(r => setTimeout(r, 6000)); await route.continue(); });
    await page.goto("/homologacao/", { waitUntil: "commit" });
    await expect(page.locator(".boot-spinner")).toBeVisible();
    await expect(page.locator("#login")).toBeHidden();
    // Passou de 3 s: esqueleto no lugar do spinner, e a entrada continua escondida.
    await expect(page.locator(".boot-esqueleto")).toBeVisible({ timeout: 4_000 });
    await expect(page.locator(".boot-spinner")).toBeHidden();
    await expect(page.locator("#login")).toBeHidden();
});
