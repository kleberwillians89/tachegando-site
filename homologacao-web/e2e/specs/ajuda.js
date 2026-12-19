// Utilidades compartilhadas: abre o app já em um perfil de teste, sem pedidos ao mapa externo.
async function abrir(context, perfil) {
    await context.addInitScript(() => { try { localStorage.setItem("tc_pwa_installed", "1"); localStorage.setItem("tc_splash", String(Date.now())); } catch {} });
    const page = await context.newPage();
    const erros = [];
    page.on("pageerror", e => erros.push(e.message + (process.env.STK ? e.stack : "")));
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

// Abre o app como CONTA REAL (servidor falso em memória): ver supabase-falso.js.
const instalarFalso = require("./supabase-falso");
async function abrirReal(context, estado, espera = "#tabbar") {
    await context.addInitScript(() => { try { localStorage.setItem("tc_pwa_installed", "1"); localStorage.setItem("tc_splash", String(Date.now())); } catch {} });
    await context.addInitScript(dados => { window.__falso = dados; }, estado);
    await context.addInitScript(instalarFalso);
    const page = await context.newPage();
    const erros = [];
    page.on("pageerror", e => erros.push(e.message + (process.env.STK ? e.stack : "")));
    page.on("console", m => { if (m.type() === "error" && !/Service|scope|tile|net::|Failed to load resource/.test(m.text())) erros.push(m.text()); });
    await page.route(/tile|openstreetmap|cartocdn/, route => route.abort());
    // Leaflet vem do CDN no app; no teste usa a cópia local para o mapa funcionar sem internet.
    await page.route(/cdn\.jsdelivr\.net\/npm\/leaflet@[\d.]+\/dist\/leaflet\.(js|css)/, route => {
        const arq = route.request().url().endsWith(".css") ? "leaflet.css" : "leaflet.js";
        route.fulfill({ contentType: arq.endsWith(".css") ? "text/css" : "application/javascript", path: require("path").join(__dirname, "..", "node_modules", "leaflet", "dist", arq) });
    });
    await page.route(/supabase-js@.*supabase\.min\.js/, route =>
        route.fulfill({ contentType: "application/javascript", body: "window.supabase = { createClient: () => window.__fakeClient() };" }));
    await page.goto("/app/");
    // Tela inicial tem a escolha "Primeira vez? / Já tem conta?": para chegar ao formulário de entrada, toca em "Já tem conta?".
    if (espera === "#acessoForm") await page.locator("#acessoJaTemConta").click();
    await page.locator(espera).waitFor();
    page.erros = erros;
    page.chamadas = () => page.evaluate(() => window.__rpc);
    return page;
}
module.exports.abrirReal = abrirReal;
