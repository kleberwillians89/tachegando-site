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

test("vendedor: reabrir o app mantém a entrada e não repete a folha de localização", async ({ context }) => {
    await context.clearPermissions();
    // App instalado na tela de início (modo standalone).
    await context.addInitScript(() => Object.defineProperty(navigator, "standalone", { value: true }));
    const v = await abrir(context, "vendor");
    await expect(v.locator("#locSkip")).toBeVisible();
    await v.click("#locSkip");
    // "Fechar e abrir o app": o contexto mantém o armazenamento do navegador, só a página é nova.
    await v.close();
    const nova = await context.newPage();
    await nova.route(/tile|openstreetmap|cartocdn/, route => route.abort());
    await nova.goto("/homologacao/");
    await expect(nova.locator("#tabbar")).toBeVisible();
    await nova.waitForTimeout(1500);
    await expect(nova.locator("#locSkip")).toBeHidden();
});

test("vendedor ao vivo: a tela fica acesa e é liberada ao parar", async ({ context }) => {
    await context.addInitScript(() => {
        window.__tela = [];
        Object.defineProperty(navigator, "wakeLock", { configurable: true, value: {
            request: async () => {
                window.__tela.push("acesa");
                const lock = new EventTarget();
                lock.release = async () => { window.__tela.push("liberada"); lock.dispatchEvent(new Event("release")); };
                return lock;
            },
        } });
    });
    const v = await abrir(context, "vendor");
    await expect(v.locator(".jornada-nota")).toContainText("Mantenha o app aberto durante a rota");
    await v.click("#startGps");
    await expect(v.locator("#sellerControls")).toHaveAttribute("data-state", "live");
    await expect.poll(() => v.evaluate(() => window.__tela)).toEqual(["acesa"]);
    await v.click("#stopGps");
    await expect(v.locator("#sellerControls")).toHaveAttribute("data-state", "off");
    await expect.poll(() => v.evaluate(() => window.__tela)).toEqual(["acesa", "liberada"]);
    expect(v.erros).toEqual([]);
});
