// Utilidades compartilhadas: abre o app já em um perfil de teste, sem pedidos ao mapa externo.
async function abrir(context, perfil) {
    await context.addInitScript(() => { try { localStorage.setItem("tc_pwa_installed", "1"); } catch {} });
    const page = await context.newPage();
    const erros = [];
    page.on("pageerror", e => erros.push(e.message));
    page.on("console", m => { if (m.type() === "error" && !/Service|scope|tile|net::|Failed to load resource/.test(m.text())) erros.push(m.text()); });
    await page.route(/tile|openstreetmap|cartocdn/, route => route.abort());
    await page.goto("/homologacao/");
    await page.click(`[data-profile=${perfil}]`);
    await page.locator("#tabbar").waitFor();
    page.erros = erros;
    return page;
}
const aba = (page, nome) => page.click(`.tab[data-tab=${nome}]`);
module.exports = { abrir, aba };
