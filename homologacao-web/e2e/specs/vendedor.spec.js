const { test, expect } = require("@playwright/test");
const { abrir, aba } = require("./ajuda");

test("vendedor: abas, perfil editável e avisos sem quebra de linha", async ({ context }) => {
    const v = await abrir(context, "vendor");
    for (const nome of ["mapa", "chamados", "produtos", "perfil"]) await expect(v.locator(`.tab[data-tab=${nome}]`)).toBeVisible();
    await aba(v, "perfil");
    await v.click("#profileEdit");
    await v.fill("#profileNameInput", "Pães da Maria com um nome bem comprido para testar");
    await v.click("#profileSave");
    const toast = v.locator("#toast");
    await expect(toast).toContainText(/salv|perfil/i);
    const { quebra, cabe } = await toast.evaluate(el => {
        const s = getComputedStyle(el);
        return { quebra: s.whiteSpace, cabe: el.getBoundingClientRect().width <= innerWidth };
    });
    expect(quebra).toBe("nowrap");
    expect(cabe).toBe(true);
    await expect(v.locator("#profileName")).toContainText("Pães da Maria");
    expect(v.erros).toEqual([]);
});

test("vendedor: sino mostra avisos do perfil e zera o contador ao fechar", async ({ context }) => {
    const v = await abrir(context, "vendor");
    await expect(v.locator("#topBellBadge")).toBeVisible();
    await v.click("#topBell");
    // 3 avisos de exemplo + o aviso do teste grátis da assinatura.
    await expect(v.locator("#avisosLista li")).toHaveCount(4);
    await v.waitForTimeout(600); // a folha termina de abrir antes de fechar
    await v.keyboard.press("Escape");
    await expect(v.locator("#topBellBadge")).toBeHidden();
});

test("vendedor: produto aceita nome sem preço e sem estoque", async ({ context }) => {
    const v = await abrir(context, "vendor");
    await aba(v, "produtos");
    await v.click("#productNew");
    await v.fill("#productName", "Bolo de fubá");
    await v.click("#productSave");
    await expect(v.locator("#sellerProducts")).toContainText("Bolo de fubá");
});
