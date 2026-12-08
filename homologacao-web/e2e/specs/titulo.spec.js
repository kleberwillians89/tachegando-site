const { test, expect } = require("@playwright/test");
const { abrir, aba } = require("./ajuda");

test("título da aba: marca antes de entrar, na tela inicial e em cada aba, e volta ao sair", async ({ context }) => {
    await context.addInitScript(() => { try { localStorage.setItem("tc_pwa_installed", "1"); } catch {} });
    const antes = await context.newPage();
    await antes.goto("/homologacao/");
    await expect(antes).toHaveTitle("Tá Chegando · Teste");
    // /app sem sessão manda ao login; o título de antes de entrar é conferido no HTML publicado.
    const html = await (await antes.request.get("/app/")).text();
    expect(html).toContain("<title>Tá Chegando</title>");

    const v = await abrir(context, "vendor");
    await expect(v).toHaveTitle("Tá Chegando");
    await aba(v, "chamados");
    await expect(v).toHaveTitle("Chamados | Tá Chegando");
    await aba(v, "perfil");
    await expect(v).toHaveTitle("Perfil | Tá Chegando");
    await v.click("#signOut");
    await v.click("#confirmOk");
    await expect(v.locator("#login")).toBeVisible();
    await expect(v).toHaveTitle("Tá Chegando · Teste");
});

test("título do cadastro muda entre criar conta e entrar", async ({ page }) => {
    await page.goto("/cadastro.html");
    await expect(page).toHaveTitle("Criar conta | Tá Chegando");
    await page.goto("/cadastro.html?modo=entrar");
    await expect(page).toHaveTitle("Entrar | Tá Chegando");
});
