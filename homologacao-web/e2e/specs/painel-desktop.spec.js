const { test, expect } = require("@playwright/test");
const { abrir, abrirReal } = require("./ajuda");

test("@desktop admin: sidebar, página com título, tabela e painel lateral", async ({ context }) => {
    const page = await abrir(context, "admin");
    const html = page.locator("html");
    await expect(html).toHaveAttribute("data-desk", "");
    // sidebar aberta com os itens e o título da página no cabeçalho
    await expect(page.locator("#tabbar .tab")).toHaveCount(6);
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

test("@desktop admin: telas de dados (crescimento, uso, mapa), período, dica do gráfico e CSV", async ({ context }) => {
    const page = await abrir(context, "admin");
    await expect(page.locator("#tabbar .tab")).toHaveCount(6);
    await expect(page.locator("#painelExemplo")).toBeVisible();   // perfil de teste: dados de exemplo avisados
    // Visão geral traz o bloco do período
    await expect(page.locator("#painelVisao .kpi")).toHaveCount(4);
    await expect(page.locator("#painelVisao .pendencias")).toBeVisible();
    // Crescimento: KPIs, gráfico de barras e funis
    await page.click(".tab[data-tab=crescimento]");
    await expect(page.locator("#appTitle")).toHaveText("Crescimento");
    await expect(page.locator("#painelCrescimento svg.grafico").first()).toBeVisible();
    await expect(page.locator("#painelCrescimento .funil")).toHaveCount(2);
    const novos = () => page.locator("#painelCrescimento .kpi b").first().innerText();
    const em30 = await novos();
    await page.click("[data-periodo='7']");
    await expect(page.locator("[data-periodo='7']")).toHaveAttribute("aria-pressed", "true");
    expect(await novos()).not.toBe(em30);
    // a escolha de período vale nas outras telas
    await page.click(".tab[data-tab=uso]");
    await expect(page.locator("#painelUso svg.grafico")).toHaveCount(6);
    await expect(page.locator("#painelUso .coortes")).toBeVisible();
    // dica ao passar o mouse sobre o gráfico
    const g = page.locator("#painelUso svg.grafico").first();
    const caixa = await g.boundingBox();
    await page.mouse.move(caixa.x + caixa.width * 0.6, caixa.y + caixa.height * 0.5);
    await expect(page.locator("#painelUso .graf-dica").first()).toBeVisible();
    // gráfico também como tabela
    await page.locator("#painelUso .graf-tabela summary").first().click();
    await expect(page.locator("#painelUso .tabela-alt").first()).toBeVisible();
    // Mapa e categorias
    await page.click(".tab[data-tab=rede]");
    await expect(page.locator("#painelRede svg.calor")).toBeVisible();
    await expect(page.locator("#painelRede .ranking")).toHaveCount(3);
    // exportar CSV
    const baixar = page.waitForEvent("download");
    await page.click("#painelExportar");
    const arquivo = await baixar;
    expect(arquivo.suggestedFilename()).toMatch(/^tachegando-rede-7d\.csv$/);
    expect(page.erros).toEqual([]);
});

test("@desktop admin real: sem histórico registrado, as telas de dados avisam em vez de inventar números", async ({ context }) => {
    const estado = { role: "admin", me: { id: "u-adm", name: "Admin" }, markers: [], profiles: [] };
    const a = await abrirReal(context, estado);
    await expect(a.locator("html")).toHaveAttribute("data-desk", "");
    await expect(a.locator("#painelExemplo")).toBeHidden();       // nada de "dados de exemplo" na conta real
    await a.click(".tab[data-tab=crescimento]");
    await expect(a.locator("#painelCrescimento")).toContainText("histórico ainda não está sendo registrado");
    await expect(a.locator("#painelCrescimento svg.grafico")).toHaveCount(0);
    await expect(a.locator("#painelExportar")).toBeDisabled();
});
