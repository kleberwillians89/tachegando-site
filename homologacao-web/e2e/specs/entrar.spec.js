const { test, expect } = require("@playwright/test");

// Supabase falso só para o login: confirma que entrar leva direto ao aplicativo e que o olhinho funciona.
const stub = `
window.supabase = { createClient: () => ({
  auth: {
    onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
    signInWithPassword: async () => ({ data: { user: { id: "u1" } }, error: null }),
    getUser: async () => ({ data: { user: { id: "u1", email: "a@b.com", email_confirmed_at: "2026-01-01", user_metadata: { role: "x" } } }, error: null }),
    getSession: async () => ({ data: { session: null }, error: null }),
    signOut: async () => ({ error: null }),
  },
  rpc: async name => name === "get_my_account_profile"
    ? { data: { user_id: "u1", role: "consumer", name: "Ana" }, error: null } : { data: null, error: null },
}) };`;

async function abrir(page, caminho) {
    await page.route(/supabase-js@.*supabase\.min\.js/, route => route.fulfill({ contentType: "application/javascript", body: stub }));
    await page.route(/\/homologacao\/?$/, route => route.fulfill({ contentType: "text/html", body: "<title>app</title><main id='app'>app</main>" }));
    await page.goto(caminho);
}

test("entrar com e-mail e senha leva direto ao aplicativo", async ({ page }) => {
    await abrir(page, "/cadastro.html?modo=entrar");
    await page.fill("#login-email", "a@b.com");
    await page.fill("#login-password", "senha-segura-1");
    await page.click("#submit-login");
    await page.waitForURL(/\/homologacao\/?$/);
    await expect(page.locator("#app")).toBeVisible();
});

test("olhinho mostra e oculta a senha em todos os campos", async ({ page }) => {
    await abrir(page, "/cadastro.html");
    const campos = page.locator("input#password, input#password-confirm");
    await expect(page.locator(".senha-olho")).toHaveCount(3); // criar (2) + entrar (1)
    for (const id of ["password", "password-confirm"]) {
        const campo = page.locator("#" + id);
        await campo.fill("segredo123");
        const olho = campo.locator("xpath=following-sibling::button");
        await expect(campo).toHaveAttribute("type", "password");
        await olho.click();
        await expect(campo).toHaveAttribute("type", "text");
        await expect(olho).toHaveAttribute("aria-label", "Ocultar senha");
        await olho.click();
        await expect(campo).toHaveAttribute("type", "password");
    }
    void campos;
    await page.click("#tab-entrar");
    const login = page.locator("#login-password");
    await login.locator("xpath=following-sibling::button").click();
    await expect(login).toHaveAttribute("type", "text");
});

test("olhinho também na recuperação de senha", async ({ page }) => {
    await abrir(page, "/recuperar.html");
    await expect(page.locator(".senha-olho")).toHaveCount(2);
});
