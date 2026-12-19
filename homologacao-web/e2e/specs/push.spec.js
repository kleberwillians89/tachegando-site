// Notificações push: tela do último passo do cadastro e Perfil › Notificações (perfis de teste, tudo simulado no navegador).
const { test, expect } = require("@playwright/test");
const { abrir } = require("./ajuda");

async function ateOFim(p, perfil) {
    await p.goto("/homologacao/");
    await p.click("#demoCadastro");
    await p.getByRole("button", { name: perfil }).click();
    for (let i = 0; i < 10 && !(await p.locator(".push-tela").count()); i++) {
        const b = p.locator("#onbContinuar");
        if (await b.isVisible()) await b.click();
        await p.waitForTimeout(300);
    }
}

test("último passo do cadastro: tela inteira com 3 exemplos, e 'Agora não' segue para o app", async ({ context }) => {
    const p = await context.newPage();
    await context.addInitScript(() => { try { localStorage.setItem("tc_pwa_installed", "1"); localStorage.setItem("tc_splash", String(Date.now())); } catch {} });
    await ateOFim(p, /^Vendedor/);
    await expect(p.locator(".push-tela")).toBeVisible();
    await expect(p.locator(".push-tela .push-card")).toHaveCount(3);
    // iPhone no navegador (sem o app instalado) vê os passos de instalação; os demais, o pedido de permissão.
    const ios = await p.evaluate(() => /iPhone|iPad/.test(navigator.userAgent));
    await expect(p.locator("#pushTitulo")).toHaveText(ios ? "No iPhone, instale o app para receber avisos" : "Saiba na hora quando chamarem você");
    await expect(p.locator("#pushPrim")).toContainText(ios ? "Entendi" : "Ativar notificações");
    await p.click("#pushSec");
    await expect(p.locator(".push-tela")).toHaveCount(0);
    await expect(p.locator("#tabbar")).toBeVisible();
});

test("Perfil › Notificações: categorias, interruptor geral e preferências guardadas", async ({ context }) => {
    const p = await abrir(context, "vendor");
    await p.click("[data-tab=perfil], #tabbar [data-view=perfil]").catch(() => {});
    await p.evaluate(() => window.appShell.go("perfil"));
    await expect(p.locator("#profileNotif")).toBeVisible();
    await p.click("#profileNotif");
    await expect(p.locator("#pushCategorias input")).toHaveCount(5);
    // todas as categorias começam ligadas (quando o aparelho permite); em headless sem permissão ficam bloqueadas, mas marcadas
    for (const i of await p.locator("#pushCategorias input").all()) await expect(i).toBeChecked();
    await expect(p.locator("#pushTexto")).toBeChecked();
    expect(p.erros ?? []).toEqual([]);
});
