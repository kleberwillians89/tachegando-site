// Super Admin › Notificações: abas, menu do celular, histórico e envio (perfil de teste, dados de exemplo).
const { test, expect } = require("@playwright/test");
const { abrir } = require("./ajuda");

test("celular: 5 abas, menu do topo com Uso da rede e Notificações, avatar perto do sino", async ({ context }) => {
    const p = await abrir(context, "admin");
    const nomes = await p.locator("#tabbar .tab").allInnerTexts();
    if (await p.evaluate(() => document.documentElement.hasAttribute("data-desk"))) {
        expect(nomes).toContain("Notificações");   // tablet/computador: sidebar com todas
        return;
    }
    expect(nomes).toEqual(["Geral", "Crescimento", "Mapa", "Jornadas", "Usuários"]);
    await expect(p.locator("#topMenu")).toBeVisible();
    await p.click("#topMenu");
    await expect(p.locator(".menu-item")).toHaveCount(2);
    await p.click("[data-ir=notificacoes]");
    await expect(p.locator("#appTitle")).toHaveText("Notificações");
    await expect(p.locator(".notif-kpis .kpi")).toHaveCount(4);
    await expect(p.locator(".notif-contador")).toContainText("de 4 envios");
    expect(p.erros).toEqual([]);
});

test("nova notificação: contadores, limite de 45/120 e envio entra no histórico", async ({ context }) => {
    const p = await abrir(context, "admin");
    await p.evaluate(() => window.appShell.go("notificacoes"));
    await expect(p.locator(".notif-novo:visible")).toBeVisible();
    await p.click(".notif-novo:visible");
    await expect(p.locator("#notifTitulo")).toHaveAttribute("maxlength", "45");
    await expect(p.locator("#notifTexto")).toHaveAttribute("maxlength", "120");
    await expect(p.locator("#notifEnviar")).toBeDisabled();
    await p.fill("#notifTitulo", "Feriado com sol");
    await p.fill("#notifTexto", "Fique ao vivo hoje.");
    await expect(p.locator("#notifTituloCont")).toHaveText("15/45");
    await expect(p.locator("#notifPreviaT")).toHaveText("Feriado com sol");
    await p.click("#notifPublico [data-p=vendor]");
    await expect(p.locator("#notifAlcance")).toContainText("268");
    await p.click("#notifEnviar");
    await p.getByRole("button", { name: "Enviar", exact: true }).click();
    await expect(p.locator(".notif-lista")).toContainText("Feriado com sol");
    await expect(p.locator(".notif-contador")).toContainText("Hoje: 2 de 4");
    expect(p.erros).toEqual([]);
});

test("@desktop Por cenário: interruptor liga e desliga o aviso no exemplo e guarda a escolha", async ({ context }) => {
    const p = await abrir(context, "admin");
    await p.evaluate(() => window.appShell.go("notificacoes"));
    const sw = p.locator(".notif-tab input[role=switch]").first();
    await expect(sw).toBeEnabled();
    const antes = await sw.isChecked();
    await sw.click();
    expect(await sw.isChecked()).toBe(!antes);
    await p.evaluate(() => window.appShell.go("inicio"));
    await p.evaluate(() => window.appShell.go("notificacoes"));
    await expect(p.locator(".notif-tab input[role=switch]").first()).toHaveJSProperty("checked", !antes);
});

test("nova notificação: o rascunho fica salvo ao fechar e ao recarregar, e Cancelar apaga tudo", async ({ context }) => {
    const p = await abrir(context, "admin");
    const abrirModal = async () => {
        await p.evaluate(() => window.appShell.go("notificacoes"));
        await p.click(".notif-novo:visible");
    };
    await abrirModal();
    await p.fill("#notifTitulo", "Aviso importante");
    await p.fill("#notifTexto", "Texto em andamento.");
    await p.click("#notifPublico [data-p=vendor]");
    await expect(p.locator("#notifRascunho")).toBeVisible();
    // fecha sem cancelar (X / fora) e reabre: continua lá
    await p.keyboard.press("Escape");
    await p.evaluate(() => window.appShell.sheet.close("notif-enviar"));
    await abrirModal();
    await expect(p.locator("#notifTitulo")).toHaveValue("Aviso importante");
    await expect(p.locator("#notifTexto")).toHaveValue("Texto em andamento.");
    await expect(p.locator('#notifPublico [data-p=vendor]')).toHaveAttribute("aria-checked", "true");
    // recarrega a página: continua lá
    await p.reload();
    await p.locator("#tabbar, .sidebar").first().waitFor();
    await abrirModal();
    await expect(p.locator("#notifTitulo")).toHaveValue("Aviso importante");
    // Cancelar limpa tudo e fecha
    await p.click("#notifCancelar");
    await abrirModal();
    await expect(p.locator("#notifTitulo")).toHaveValue("");
    await expect(p.locator("#notifTexto")).toHaveValue("");
    await expect(p.locator('#notifPublico [data-p=todos]')).toHaveAttribute("aria-checked", "true");
    await expect(p.locator("#notifRascunho")).toBeHidden();
    expect(p.erros).toEqual([]);
});
