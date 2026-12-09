const { test, expect } = require("@playwright/test");
const { abrir } = require("./ajuda");

test("@desktop admin: sidebar, página com título, tabela e painel lateral", async ({ context }) => {
    const page = await abrir(context, "admin");
    const html = page.locator("html");
    await expect(html).toHaveAttribute("data-desk", "");
    // sidebar aberta com os itens e o título da página no cabeçalho
    await expect(page.locator("#tabbar .tab")).toHaveCount(3);
    await expect(page.locator("#tabbar .tab[data-tab=inicio]")).toHaveAttribute("aria-current", "page");
    await expect(page.locator("#appTitle")).toHaveText("Visão geral");
    expect((await page.locator("#tabbar").boundingBox()).width).toBeGreaterThan(200);
    // sem splash no computador
    await expect(page.locator("#boot")).toBeHidden();
    // usuários em tabela; clicar na linha abre o painel lateral à direita
    await page.click(".tab[data-tab=usuarios]");
    await expect(page.locator("#appTitle")).toHaveText("Usuários");
    await expect(page.locator("#adminProfiles table.tabela-usuarios tbody tr")).not.toHaveCount(0);
    await page.locator("#adminProfiles [data-detail-id]").first().click();
    const painel = page.locator("#sheet .folha-painel");
    await expect(painel).toBeVisible();
    const caixa = await painel.boundingBox();
    expect(caixa.x + caixa.width).toBeGreaterThan(1270);   // colado na direita
    expect(caixa.width).toBeLessThan(520);
    await page.keyboard.press("Escape");
    await expect(painel).toBeHidden();
    expect(page.erros).toEqual([]);
});

test("@desktop admin: recolher a sidebar (botão e Ctrl+B) e lembrar a escolha", async ({ context }) => {
    const page = await abrir(context, "admin");
    const barra = page.locator("#tabbar");
    const largura = async () => (await barra.boundingBox()).width;
    expect(await largura()).toBeGreaterThan(200);
    await page.click("#sbRecolher");
    await expect.poll(largura).toBeLessThan(100);
    await expect(page.locator("#sbRecolher")).toHaveAttribute("aria-expanded", "false");
    await expect(page.locator("#tabbar .tab[data-tab=usuarios]")).toHaveAttribute("title", "Usuários");
    // continua recolhida depois de recarregar e entrar de novo
    await page.reload();
    await page.locator("#tabbar .tab").first().waitFor();
    await expect.poll(largura).toBeLessThan(100);
    // Ctrl+B abre de novo
    await page.keyboard.press("Control+b");
    await expect.poll(largura).toBeGreaterThan(200);
    await expect(page.locator("#sbRecolher")).toHaveAttribute("aria-expanded", "true");
});

test("@desktop admin: aprovar empresa da Rede de Apoio na tela larga", async ({ context }) => {
    const page = await abrir(context, "admin");
    await page.click(".tab[data-tab=usuarios]");
    await expect(page.getByText("Seguros Boa Estrada")).toBeVisible();
    await page.getByRole("button", { name: "Aprovar" }).click();
    await expect(page.locator(".toast")).toContainText("Empresa aprovada");
});
