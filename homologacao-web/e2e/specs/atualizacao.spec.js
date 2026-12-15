const { test, expect } = require("@playwright/test");
const fs = require("fs");
const path = require("path");

// O sw.js do build é trocado por uma "versão nova" durante o teste e restaurado no fim (o navegador
// não deixa interceptar a busca do service worker, então simulamos o deploy mexendo no arquivo servido).
const SW = path.join(__dirname, "../../../novo/homologacao/sw.js");

test("versão nova do app: recarrega sozinha ao sair da tela, sem aviso", async ({ context }) => {
    const original = fs.readFileSync(SW, "utf8");
    try {
        await context.addInitScript(() => { try { localStorage.setItem("tc_pwa_installed", "1"); } catch {} });
        // O servidor local não tem cleanUrls da Vercel: entrega a página offline no endereço limpo.
        await context.route(/\/homologacao\/offline$/, route => route.fulfill({ contentType: "text/html", body: "<p>offline</p>" }));
        const page = await context.newPage();
        await page.route(/tile|openstreetmap|cartocdn/, route => route.abort());
        await page.goto("/homologacao/");
        await page.evaluate(() => navigator.serviceWorker.ready);
        await page.reload(); // agora a página já nasce controlada pelo service worker
        await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
        await page.evaluate(() => { window.__marca = "antiga"; });

        // Deploy novo: o sw.js muda; o navegador confere (aqui forçado, no app é ao voltar para a tela).
        fs.writeFileSync(SW, original.replace(/tc-app-v[\w-]*/, "tc-app-vnovo-" + Date.now()));
        await page.evaluate(() => navigator.serviceWorker.getRegistration().then(r => r.update()));
        // Sem aviso na tela e sem recarregar enquanto o app está em uso.
        await page.waitForTimeout(1500);
        expect(await page.evaluate(() => window.__marca)).toBe("antiga");

        // Usuário sai do app (a tela some): é a hora segura de trocar.
        await page.evaluate(() => {
            Object.defineProperty(document, "hidden", { value: true, configurable: true });
            document.dispatchEvent(new Event("visibilitychange"));
        });
        await expect.poll(() => page.evaluate(() => window.__marca).catch(() => "recarregando"), { timeout: 10_000 }).not.toBe("antiga");
    } finally {
        fs.writeFileSync(SW, original);
    }
});
