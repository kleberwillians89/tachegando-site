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
    await page.route(/\/app\/?$/, route => route.fulfill({ contentType: "text/html", body: "<title>app</title><main id='app'>app</main>" }));
    await page.goto(caminho);
}

// Entrar e criar conta agora acontecem dentro do app: as páginas antigas só redirecionam.
for (const [caminho, destino] of [
    ["/cadastro.html", /\/app\/\?modo=criar$/],
    ["/cadastro.html?modo=entrar", /\/app\/$/],
    ["/cadastro.html?tipo=apoio", /\/app\/\?perfil=apoio$/],
    ["/entrar.html", /\/app\/$/],
]) {
    test("site: " + caminho + " leva para o app", async ({ page }) => {
        await page.route(/\/app\/?(\?.*)?$/, route => route.fulfill({ contentType: "text/html", body: "<title>app</title><main id='app'>app</main>" }));
        await page.goto(caminho);
        await page.waitForURL(destino);
        await expect(page.locator("#app")).toBeVisible();
    });
}

test("olhinho também na recuperação de senha", async ({ page }) => {
    await abrir(page, "/recuperar.html");
    await expect(page.locator(".senha-olho")).toHaveCount(2);
});
