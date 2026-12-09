const { test, expect } = require("@playwright/test");
const { abrir, aba } = require("./ajuda");

// Micro-interações: lib enxuta carregada, pílula das abas e dos seletores segue a escolha, sem erros.
test("animações: pílula das abas e do seletor acompanham a escolha", async ({ context }) => {
    const v = await abrir(context, "vendor");
    await expect.poll(() => v.evaluate(() => !!window.Motion && !!window.TCMotion)).toBe(true);
    const pilula = v.locator(".tab-pilula");
    await expect(pilula).toHaveCount(1);
    const x = () => pilula.evaluate(node => new DOMMatrix(getComputedStyle(node).transform).m41);
    const antes = await x();
    await aba(v, "produtos");
    await expect.poll(x).toBeGreaterThan(antes + 50);
    // A pílula fica sob a aba atual.
    const alvo = await v.locator(".tab[data-tab=produtos]").evaluate(node => node.offsetLeft);
    await expect.poll(async () => Math.round(await x())).toBe(alvo);

    await aba(v, "perfil");
    const seg = v.locator("#themeChoice .seg-pilula");
    await expect(seg).toHaveCount(1);
    await v.click("#themeChoice [data-tema=dark]");
    const alvoSeg = await v.locator("#themeChoice [data-tema=dark]").evaluate(node => node.offsetLeft);
    await expect.poll(async () => Math.round(await seg.evaluate(node => new DOMMatrix(getComputedStyle(node).transform).m41))).toBe(alvoSeg);
    expect(v.erros.filter(e => !/scope/.test(e))).toEqual([]);
});

test("painel de vendedores: a lista abre em cascata e termina visível", async ({ context }) => {
    const v = await abrir(context, "vendor");
    await v.click("#startGps");
    const c = await abrir(context, "consumer");
    await expect(c.locator("#vendorPanel")).toBeVisible({ timeout: 15_000 });
    await c.click("#panelToggle"); // "Ver lista"
    await expect(c.locator("#vendorPanel")).toHaveAttribute("data-state", "max");
    const linhas = c.locator("#panelList .vlinha");
    await expect(linhas.first()).toBeVisible();
    await expect.poll(() => linhas.first().evaluate(n => getComputedStyle(n).opacity)).toBe("1");
    await expect.poll(() => linhas.last().evaluate(n => getComputedStyle(n).opacity)).toBe("1");
    await c.click("#panelToggle"); // volta ao mapa
    await expect(c.locator("#vendorPanel")).toHaveAttribute("data-state", "mid");
    expect(c.erros).toEqual([]);
});

test("aba Buscar: os cartões entram em cascata e terminam visíveis", async ({ context }) => {
    const v = await abrir(context, "vendor");
    await v.click("#startGps");
    const c = await abrir(context, "consumer");
    await expect(c.locator("#vendorPanel")).toBeVisible({ timeout: 15_000 });
    await aba(c, "buscar");
    const cartoes = c.locator("#vendorList .cartao");
    await expect(cartoes).toHaveCount(4);
    await expect.poll(() => cartoes.last().evaluate(n => getComputedStyle(n).opacity)).toBe("1");
    expect(c.erros).toEqual([]);
});

test("tela do plano: abre animada e termina com tudo visível e no lugar", async ({ context }) => {
    const v = await abrir(context, "vendor");
    await aba(v, "perfil");
    await v.click("#faixaBotao");
    await expect(v.locator("#planoLp")).toBeVisible();
    const itens = v.locator("#planoLp .lp-beneficios li");
    await expect.poll(() => itens.last().evaluate(n => getComputedStyle(n).opacity)).toBe("1");
    await expect.poll(() => v.locator("#planoLp .lp-hero h2").evaluate(n => getComputedStyle(n).opacity)).toBe("1");
    // Sem deslocamento sobrando: o rodapé e a tela terminam encostados na base da janela.
    await expect.poll(() => v.locator("#planoLp .lp-rodape").evaluate(n => Math.round(n.getBoundingClientRect().bottom - innerHeight))).toBe(0);
    await expect.poll(() => v.locator("#planoLp").evaluate(n => Math.round(n.getBoundingClientRect().top))).toBe(0);
    await v.click("#lpAgoraNao");
    await expect(v.locator("#planoLp")).toBeHidden();
    expect(v.erros.filter(e => !/scope/.test(e))).toEqual([]);
});

test("abertura: a splash abre e o app fica utilizável; reabertura rápida é curta", async ({ browser }) => {
    const ctx = await browser.newContext({ baseURL: "http://localhost:4173" });
    await ctx.addInitScript(() => { try { localStorage.setItem("tc_pwa_installed", "1"); localStorage.removeItem("tc_splash"); } catch {} });
    const page = await ctx.newPage();
    const t0 = Date.now();
    await page.goto("/homologacao/");
    await expect(page.locator("#boot")).toBeHidden({ timeout: 6_000 });
    const frio = Date.now() - t0;
    await expect(page.getByText("Entrar com minha conta").first()).toBeVisible();
    expect(await page.evaluate(() => Number(localStorage.getItem("tc_splash")) > 0)).toBe(true);
    // reabertura quente: pula a formação
    const t1 = Date.now();
    await page.reload();
    await expect(page.locator("#boot")).toBeHidden({ timeout: 6_000 });
    expect(Date.now() - t1).toBeLessThan(frio + 200);
    await ctx.close();
});

test("abertura: com reduzir movimento a splash some direto", async ({ browser }) => {
    const ctx = await browser.newContext({ baseURL: "http://localhost:4173", reducedMotion: "reduce" });
    await ctx.addInitScript(() => { try { localStorage.setItem("tc_pwa_installed", "1"); localStorage.removeItem("tc_splash"); } catch {} });
    const page = await ctx.newPage();
    await page.goto("/homologacao/");
    await expect(page.locator("#boot")).toBeHidden({ timeout: 3_000 });
    await expect(page.locator(".boot-splash")).toBeHidden();
    await ctx.close();
});
