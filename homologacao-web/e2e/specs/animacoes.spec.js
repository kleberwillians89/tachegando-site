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
