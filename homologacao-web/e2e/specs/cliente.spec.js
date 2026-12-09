const { test, expect } = require("@playwright/test");
const { abrir, aba } = require("./ajuda");

// Cliente e vendedor no mesmo contexto compartilham o IndexedDB e o canal, como duas abas do mesmo aparelho.
test("cliente sem vendedor: busca animada e Chamar indisponível", async ({ context }) => {
    const c = await abrir(context, "consumer");
    await expect(c.locator("#buyerSearching")).toBeVisible();
    await expect(c.locator("#mapRadar")).toBeVisible();
    await expect(c.locator("#callVendor")).toBeHidden();
    await aba(c, "buscar");
    await expect(c.locator("section[data-view=buscar] > .tela-sub")).toHaveText("Quem está perto de você agora.");
});

test("cliente com vendedor ao vivo: lista, mensagem em rascunho e histórico após recarregar", async ({ context }) => {
    const v = await abrir(context, "vendor");
    await v.click("#startGps");
    const c = await abrir(context, "consumer");
    await aba(c, "buscar");
    await expect(c.locator("#vendorList .cartao")).toHaveCount(4, { timeout: 15_000 });
    await aba(c, "mapa");

    // Mensagem abre rascunho e NÃO envia sozinha.
    await c.locator("#vendorPanel .vcartao-msg:visible").first().click();
    await expect(c.locator("#chatInput")).toBeVisible();
    await expect(c.locator("#chatMessages .msg")).toHaveCount(0);
    await c.fill("#chatInput", "Oi, tem pão quentinho?");
    await c.keyboard.press("Enter");
    await expect(c.locator("#chatMessages")).toContainText("tem pão quentinho");

    await c.reload();
    // Recarregar na conversa mantém a rota; voltar leva às abas.
    await c.locator("#appBack").click();
    await c.locator("#tabbar").waitFor();
    await aba(c, "conversas");
    await expect(c.locator("#inboxList")).toContainText("tem pão quentinho");
    expect(c.erros).toEqual([]);
});

test("cliente: sino e tema persistem", async ({ context }) => {
    const c = await abrir(context, "consumer");
    await c.click("#topBell");
    await expect(c.locator("#avisosLista li")).toHaveCount(3);
    await c.waitForTimeout(600); // a folha termina de abrir antes de fechar
    await c.keyboard.press("Escape");
    await expect(c.locator("#sheet")).toBeHidden();
    await aba(c, "perfil");
    await c.click("[data-tema=dark]");
    await expect(c.locator("html")).toHaveAttribute("data-theme", "dark");
    await c.reload();
    await expect(c.locator("html")).toHaveAttribute("data-theme", "dark");
});

test("acompanhar: leva ao mapa, o painel recolhe e dá para parar de acompanhar", async ({ context }) => {
    const v = await abrir(context, "vendor");
    await v.click("#startGps");
    const c = await abrir(context, "consumer");
    await aba(c, "buscar");
    await expect(c.locator("#vendorList .cartao")).toHaveCount(4, { timeout: 15_000 });
    await c.locator("#vendorList .cartao").first().click();
    await c.click("#sheetFollow");
    // Foi para o mapa, com o painel recolhido e o aviso do que está acontecendo.
    await expect(c.locator(".tab[data-tab=mapa]")).toHaveAttribute("aria-current", "page");
    await expect(c.locator("#vendorPanel")).toHaveAttribute("data-state", "min");
    await expect(c.locator("#mapChipText")).toContainText("Acompanhando");
    await expect(c.locator("#toast")).toContainText("Acompanhando");
    // Reabrir o detalhe: o botão agora para de acompanhar.
    await c.locator("#vendorPanel .painel-cabeca b").click();
    await c.click("#panelToggle");
    await c.locator("#panelList .vlinha .vcartao-topo").first().click();
    await expect(c.locator("#sheetFollow")).toContainText("Parar de acompanhar");
    await c.click("#sheetFollow");
    await expect(c.locator("#mapChipText")).toContainText("por perto");
    expect(c.erros).toEqual([]);
});
