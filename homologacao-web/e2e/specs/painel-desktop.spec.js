const { test, expect } = require("@playwright/test");
const { abrir, abrirReal } = require("./ajuda");

test("@desktop admin: sidebar, página com título, tabela e painel lateral", async ({ context }) => {
    const page = await abrir(context, "admin");
    const html = page.locator("html");
    await expect(html).toHaveAttribute("data-desk", "");
    // sidebar aberta com os itens e o título da página no cabeçalho
    await expect(page.locator("#tabbar .tab")).toHaveCount(7);
    await expect(page.locator("#tabbar .tab[data-tab=inicio]")).toHaveAttribute("aria-current", "page");
    await expect(page.locator("#appTitle")).toHaveText("Visão geral");
    expect((await page.locator("#tabbar").boundingBox()).width).toBeGreaterThan(200);
    // sem splash no computador
    await expect(page.locator("#boot")).toBeHidden();
    // usuários em tabela; clicar na linha abre uma janela flutuante no centro
    await page.click(".tab[data-tab=usuarios]");
    await expect(page.locator("#appTitle")).toHaveText("Usuários");
    await expect(page.locator("#adminProfiles table.tabela-usuarios tbody tr")).not.toHaveCount(0);
    await page.locator("#adminProfiles [data-detail-id]").first().click();
    const painel = page.locator("#sheet .folha-painel");
    await expect(painel).toBeVisible();
    const caixa = await painel.boundingBox();
    const vp = page.viewportSize();
    expect(Math.abs(caixa.x + caixa.width / 2 - vp.width / 2)).toBeLessThan(4);   // centralizada
    expect(caixa.x).toBeGreaterThan(40);
    expect(caixa.x + caixa.width).toBeLessThan(vp.width - 40);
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
    await expect(page.locator("#tabbar .tab[data-tab=usuarios]")).toHaveAttribute("data-dica", "Usuários");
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
    await page.getByRole("button", { name: /Ver cadastro/ }).first().click();
    await page.getByRole("button", { name: "Aprovar empresa" }).click();
    await expect(page.locator(".toast")).toContainText("Empresa aprovada");
});

test("@desktop admin: telas de dados (crescimento, uso, mapa), período, dica do gráfico e CSV", async ({ context }) => {
    const page = await abrir(context, "admin");
    await expect(page.locator("#tabbar .tab")).toHaveCount(7);
    await expect(page.locator("#painelExemplo")).toBeVisible();   // perfil de teste: dados de exemplo avisados
    // Visão geral traz o bloco do período
    await expect(page.locator("#painelVisao .stat")).not.toHaveCount(0);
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
    // (o painel redesenha os gráficos de tempos em tempos: mede e passa o mouse de novo se pegar a troca)
    const g = page.locator("#painelUso svg.grafico").first();
    await expect(async () => {
        const caixa = await g.boundingBox();
        await page.mouse.move(caixa.x + caixa.width * 0.6, caixa.y + caixa.height * 0.5);
        await expect(page.locator("#painelUso .graf-dica:not([hidden])").first()).toBeVisible({ timeout: 1000 });
    }).toPass();
    // gráfico também como tabela
    await page.locator("#painelUso .graf-tabela summary").first().click();
    await expect(page.locator("#painelUso .tabela-alt").first()).toBeVisible();
    // Mapa e categorias
    await page.click(".tab[data-tab=rede]");
    await expect(page.locator("#painelRede .calor-mapa")).toBeVisible();
    await expect(page.locator("#painelRede .ranking")).toHaveCount(3);
    // exportar CSV
    const baixar = page.waitForEvent("download");
    await page.click("#painelExportar");
    const arquivo = await baixar;
    expect(arquivo.suggestedFilename()).toMatch(/^tachegando-rede-7d\.csv$/);
    expect(page.erros).toEqual([]);
});

test("@desktop admin real: lê as métricas do servidor, sem dados de exemplo nem funis inventados", async ({ context }) => {
    const estado = { role: "admin", me: { id: "u-adm", name: "Admin" }, markers: [], profiles: [] };
    const a = await abrirReal(context, estado);
    await expect(a.locator("html")).toHaveAttribute("data-desk", "");
    await expect(a.locator("#painelExemplo")).toBeHidden();       // nada de "dados de exemplo" na conta real
    await a.click(".tab[data-tab=crescimento]");
    await expect(a.locator("#painelCrescimento svg.grafico").first()).toBeVisible();
    await expect(a.locator("#painelCrescimento")).toContainText("Funil do vendedor");
    await expect(a.locator("#painelCrescimento")).toContainText("Cadastro concluído");
    await expect(a.locator("#painelCrescimento")).not.toContainText("Perfil escolhido");   // passo que não existe nos dados reais
    await a.click('[data-periodo="7"]');
    await expect(a.locator("#painelCrescimento .funil").first()).toContainText("7");
    await expect(a.locator("#painelCrescimento")).toContainText("Instalações registradas");
    await expect(a.locator("#painelExportar")).toBeEnabled();
    const chamadas = await a.chamadas();
    expect(chamadas.some(c => c.name === "app_admin_metrics")).toBe(true);
    await a.click(".tab[data-tab=rede]");
    await expect(a.locator("#painelRede .calor-mapa")).toBeVisible();
    await expect.poll(() => a.locator("#painelRede .calor-mapa path.leaflet-interactive").count()).toBeGreaterThanOrEqual(2);   // as duas quadras do servidor viram retângulos no mapa
});

test("@desktop admin real: se o servidor recusar as métricas, as telas avisam em vez de inventar números", async ({ context }) => {
    const estado = { role: "admin", me: { id: "u-adm", name: "Admin" }, markers: [], profiles: [], metricasErro: true };
    const a = await abrirReal(context, estado);
    await a.click(".tab[data-tab=crescimento]");
    await expect(a.locator("#painelCrescimento")).toContainText("histórico ainda não está sendo registrado");
    await expect(a.locator("#painelCrescimento svg.grafico")).toHaveCount(0);
    await expect(a.locator("#painelExportar")).toBeDisabled();
});

test("@desktop admin no tablet: menu recolhido sem botão, telas empilhadas e tabela enxuta", async ({ context }) => {
    const page = await abrir(context, "admin");
    await page.setViewportSize({ width: 900, height: 700 });
    await expect(page.locator("html")).toHaveAttribute("data-desk", "");           // não cai na visão de celular
    await expect(page.locator("html")).toHaveAttribute("data-sb-min", "");        // menu só com ícones
    await expect(page.locator("#sbRecolher")).toBeHidden();
    await expect.poll(async () => (await page.locator("#tabbar").boundingBox()).width).toBeLessThan(100);
    await expect(page.locator("#tabbar .tab")).toHaveCount(7);
    // gráficos empilhados em uma coluna
    await page.click(".tab[data-tab=rede]");
    await expect.poll(async () => {
        const caixas = await page.locator("#painelRede .graf-card").evaluateAll(n => n.slice(0, 2).map(c => c.getBoundingClientRect().left));
        return caixas.length === 2 ? Math.abs(caixas[0] - caixas[1]) : 999;
    }).toBeLessThan(2);
    // usuários: tabela cabe sem rolar de lado e o painel lateral abre
    await page.click(".tab[data-tab=usuarios]");
    await expect(page.locator(".tabela-usuarios")).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.locator("#adminProfiles [data-detail-id]").first().click();
    await expect(page.locator(".folha.aberta .folha-painel")).toBeVisible();
    // volta para largura de celular: barra de baixo
    await page.setViewportSize({ width: 600, height: 800 });
    await expect(page.locator("html")).not.toHaveAttribute("data-desk", "");
});

test("@desktop splash só no celular: tablet e computador abrem direto", async ({ browser }) => {
    for (const [w, h] of [[820, 1180], [1280, 800]]) {
        const ctx = await browser.newContext({ baseURL: "http://localhost:4173", viewport: { width: w, height: h } });
        await ctx.addInitScript(() => { try { localStorage.setItem("tc_pwa_installed", "1"); localStorage.removeItem("tc_splash"); } catch {} });
        const page = await ctx.newPage();
        await page.goto("/homologacao/");
        await expect(page.locator(".boot-splash")).toBeHidden();
        await ctx.close();
    }
});

test("@desktop registro de uso: instalação do app vira app_track só com campos conhecidos", async ({ context }) => {
    const a = await abrirReal(context, { role: "admin", me: { id: "u-adm", name: "Admin" }, markers: [], profiles: [] });
    await a.evaluate(() => window.dispatchEvent(new CustomEvent("tc:pwa-event", { detail: { event: "app_installed", platform: "android" } })));
    await expect.poll(async () => (await a.chamadas()).filter(c => c.name === "app_track").length).toBe(1);
    const c = (await a.chamadas()).find(x => x.name === "app_track");
    expect(c.args).toEqual({ p_kind: "pwa_install", p_meta: { platform: "android" } });
});

test("@desktop dica do gráfico do lado direito continua escura (não herda o esqueleto)", async ({ context }) => {
    const page = await abrir(context, "admin");
    const g = page.locator("#painelVisao svg.grafico").first();
    const dica = page.locator("#painelVisao .graf-dica:not([hidden])");
    await expect(async () => {
        const bb = await g.boundingBox();
        await page.mouse.move(bb.x + bb.width * 0.92, bb.y + bb.height * 0.5);
        await expect(dica).toBeVisible({ timeout: 1000 });
    }).toPass();
    await expect(dica).not.toHaveClass(/\besq\b/);
    expect(await dica.evaluate(d => getComputedStyle(d).backgroundImage)).toBe("none");
});

test("@desktop Visão geral: a atualização da presença não recria os gráficos (dica e tabela continuam abertas)", async ({ context }) => {
    const page = await abrir(context, "admin");
    const g = page.locator("#painelVisao svg.grafico").first();
    await expect(g).toBeVisible();
    await g.evaluate(n => n.setAttribute("data-marca", "1"));
    await page.locator("#painelVisao .graf-tabela summary").first().click();
    await page.waitForTimeout(7000);   // a presença atualiza a cada 3 s
    await expect(page.locator('#painelVisao svg.grafico[data-marca="1"]')).toHaveCount(1);
    await expect(page.locator("#painelVisao .graf-tabela").first()).toHaveAttribute("open", "");
    expect(page.erros).toEqual([]);
});

test("@desktop admin: título da aba segue a página (Super Admin | página)", async ({ context }) => {
    const page = await abrir(context, "admin");
    await expect(page).toHaveTitle("Super Admin | Visão geral");
    await page.click(".tab[data-tab=usuarios]");
    await expect(page).toHaveTitle("Super Admin | Usuários");
    await page.click(".tab[data-tab=rede]");
    await expect(page).toHaveTitle("Super Admin | Mapa e categorias");
});

test("@desktop admin: Usuários com busca no topo, tipo Rede de Apoio e filtros", async ({ context }) => {
    const page = await abrir(context, "admin");
    await page.click(".tab[data-tab=usuarios]");
    // a busca fica na barra do topo, não no corpo da tela
    const campo = page.locator("#adminSearch");
    await expect(campo).toBeVisible();
    expect(await campo.evaluate(el => !!el.closest(".topbar"))).toBe(true);
    // Rede de Apoio é um tipo próprio da lista
    await page.locator('#adminTipos [data-tipo=support]').click();
    await expect(page.getByText("Seguros Boa Estrada")).toBeVisible();
    await expect(page.locator("#adminProfiles tbody tr").first()).toContainText("Rede de Apoio");
    // filtros em um botão só, com a contagem de ativos
    await page.click("#adminFiltrosBtn");
    await expect(page.locator("#adminFiltrosPop .u-pop-caixa")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.locator("#adminFiltrosPop")).toBeHidden();
    // busca filtra a lista
    await campo.fill("Boa Estrada");
    await expect(page.locator("#adminProfiles tbody tr")).toHaveCount(1);
});

test("@desktop admin: período Tudo e perfil com Editar perfil no cabeçalho", async ({ context }) => {
    const page = await abrir(context, "admin");
    await expect(page.locator("[data-periodo]")).toHaveCount(5);
    await page.click('[data-periodo="9999"]');
    await expect(page.locator('[data-periodo="9999"]')).toHaveAttribute("aria-pressed", "true");
    await page.click(".sb-eu");
    const editar = page.locator("#profileEditHead");
    await expect(editar).toBeVisible();
    // o cabeçalho (avatar + nome) vem antes de qualquer bloco de conta
    const topoEditar = (await editar.boundingBox()).y;
    const topoConta = (await page.locator("#profileAccount").boundingBox()).y;
    expect(topoEditar).toBeLessThan(topoConta);
    await editar.click();
    await expect(page.locator("#profileForm")).toBeVisible();   // abre como janela, não como painel lateral
});

test("@desktop admin: a barra lateral mostra o e-mail embaixo do nome, sem selo do papel", async ({ context }) => {
    const page = await abrir(context, "admin");
    await expect(page.locator("#sbQuem")).toBeVisible();
    await expect(page.locator("#sbEmail")).toContainText("@");
    await expect(page.locator(".sb-quem .sb-selo")).toHaveCount(0);
    const nome = (await page.locator("#sbQuem").boundingBox()).y, mail = (await page.locator("#sbEmail").boundingBox()).y;
    expect(mail).toBeGreaterThan(nome);
});
