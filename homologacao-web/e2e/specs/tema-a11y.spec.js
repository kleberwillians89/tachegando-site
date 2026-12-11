const { test, expect } = require("@playwright/test");
const { abrir, aba } = require("./ajuda");

test("@tema automático segue o dispositivo, claro e escuro forçam", async ({ context, colorScheme }) => {
    const c = await abrir(context, "consumer");
    await expect(c.locator("html")).toHaveAttribute("data-theme", colorScheme);
    await aba(c, "perfil");
    await c.click("[data-tema=light]");
    await expect(c.locator("html")).toHaveAttribute("data-theme", "light");
    await c.click("[data-tema=dark]");
    await expect(c.locator("html")).toHaveAttribute("data-theme", "dark");
});

function luminance([r, g, b]) {
    const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}
test("@a11y título da barra do topo tem contraste mínimo 4,5:1", async ({ context }) => {
    const c = await abrir(context, "consumer");
    await aba(c, "perfil");
    const cores = await c.locator("#appTitle").evaluate(el => {
        const rgb = s => s.match(/[\d.]+/g).slice(0, 3).map(Number);
        let bg = el, cor = getComputedStyle(el).color;
        while (bg && /rgba?\(0, 0, 0, 0\)|transparent/.test(getComputedStyle(bg).backgroundColor)) bg = bg.parentElement;
        return [rgb(cor), rgb(getComputedStyle(bg ?? document.body).backgroundColor)];
    });
    const [a, b] = cores.map(luminance);
    const razao = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    expect(razao).toBeGreaterThanOrEqual(4.5);
});
