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

test("Super Admin: Perfil › Notificações tem as 6 categorias do admin, Alertas fixo e Resumo da semana desligado", async ({ context }) => {
    const p = await abrir(context, "admin");
    await p.evaluate(() => window.appShell.go("perfil"));
    await expect(p.locator("#profileNotif")).toBeVisible();
    await p.click("#profileNotif");
    const itens = p.locator("#pushCategorias input");
    await expect(itens).toHaveCount(6);
    await expect(p.locator("#pushCategorias")).toContainText("Cadastros");
    await expect(p.locator("#pushCategorias")).toContainText("Atividade dos admins");
    await expect(p.locator('#pushCategorias input[data-cat="alertas"]')).toBeChecked();
    await expect(p.locator('#pushCategorias input[data-cat="alertas"]')).toBeDisabled();
    await expect(p.locator('#pushCategorias input[data-cat="resumos_semana"]')).not.toBeChecked();
    await expect(p.locator('#pushCategorias input[data-cat="resumos"]')).toBeChecked();
});

test("Super Admin: tela de ativar mostra os exemplos do admin e não o selo do cadastro", async ({ context }) => {
    const p = await abrir(context, "admin");
    await p.evaluate(() => { window.TCPush.ultimoPasso({ user: { id: "teste-admin" }, kind: "admin", forcar: "ativar" }); });
    await expect(p.locator("#pushTitulo")).toHaveText("Acompanhe a rede de onde estiver");
    await expect(p.locator(".push-tela .push-card")).toHaveCount(3);
    await expect(p.locator(".push-tela .push-selo")).toHaveCount(0);
});

test("Vendedor: o selo do último passo é a rota da marca com 'quase lá'", async ({ context }) => {
    const p = await abrir(context, "vendor");
    await p.evaluate(() => { window.TCPush.ultimoPasso({ user: { id: "teste-vend" }, kind: "vendor", forcar: "ativar" }); });
    await expect(p.locator(".push-tela .push-selo")).toContainText("quase lá");
    await expect(p.locator(".push-tela .push-selo svg")).toHaveCount(1);
    await expect(p.locator(".push-tela")).not.toContainText("Último passo");
});

test("@desktop Super Admin no computador: a tela de ativar aparece sozinha, uma vez só", async ({ context }) => {
    // A configuração dos testes nega notificações; aqui o navegador fica no estado "ainda não perguntou".
    await context.addInitScript(() => Object.defineProperty(Notification, "permission", { get: () => "default" }));
    const p = await abrir(context, "admin");
    await expect(p.locator(".push-tela")).toBeVisible();
    await expect(p.locator("#pushTitulo")).toHaveText("Acompanhe a rede de onde estiver");
    await expect(p.locator(".push-dicas li")).toHaveCount(2);
    await expect(p.locator(".push-lede")).toContainText("painel fechado");
    await p.click("#pushSec");
    await expect(p.locator(".push-tela")).toHaveCount(0);
    await p.reload();
    await p.locator("#tabbar, .sidebar").first().waitFor();
    await p.waitForTimeout(800);
    await expect(p.locator(".push-tela")).toHaveCount(0);
});
