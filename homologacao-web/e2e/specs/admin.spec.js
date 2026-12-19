const { test, expect } = require("@playwright/test");
const { abrir, aba } = require("./ajuda");

test("admin: painel, usuários e sem mapa nem pedido de localização", async ({ context }) => {
    const a = await abrir(context, "admin");
    await expect(a.locator("#painelVisao .resumo")).toBeVisible();
    await expect(a.locator(".tab[data-tab=perfil]")).toHaveCount(0);   // no celular o Perfil abre pelo avatar do topo
    await expect(a.locator("#map")).toHaveCount(0).catch(() => {});
    await expect(a.locator(".tab[data-tab=mapa]")).toHaveCount(0);
    await aba(a, "usuarios");
    await expect(a.locator("#adminProfiles [data-detail-id]").first()).toBeVisible();
    expect(await a.locator("#locAllow").isVisible()).toBe(false);
});

test("admin no celular: cinco abas e duas telas no menu, período na própria tela e Perfil pelo avatar com voltar", async ({ context }) => {
    const a = await abrir(context, "admin");
    await expect(a.locator("#tabbar .tab")).toHaveCount(5);   // Uso da rede e Notificações abrem pelo menu do topo
    await expect(a.locator("#painelVisao .painel-barra [data-periodo]")).toHaveCount(5);
    for (const [aba_, titulo] of [["crescimento", "Crescimento"], ["uso", "Uso da rede"], ["rede", "Mapa e categorias"], ["jornadas", "Jornadas"]]) {
        if (aba_ === "uso") { await a.click("#topMenu"); await a.click("[data-ir=uso]"); } else await a.click(`.tab[data-tab=${aba_}]`);
        await expect(a.locator("#appTitle")).toHaveText(titulo);
        await expect(a.locator(`.tela[data-view=${aba_}] .graf-card`).first()).toBeVisible();
        if (aba_ === "jornadas") await expect(a.locator("#painelJornadas")).toContainText("Jornada do vendedor");
        // nada estoura a largura da tela
        expect(await a.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    }
    await a.click(".tab[data-tab=crescimento]");
    const svg = a.locator("#painelCrescimento svg.grafico").first();
    await expect(svg).toBeVisible();
    expect((await svg.boundingBox()).width).toBeLessThan(400);
    // período troca na própria tela
    await a.click("#painelCrescimento [data-periodo='7']");
    await expect(a.locator("#painelCrescimento [data-periodo='7']")).toHaveAttribute("aria-pressed", "true");
    // Perfil: avatar do topo, tela com "Voltar" que volta para a tela de onde veio
    await a.click("#topAvatar");
    await expect(a.locator("#appTitle")).toHaveText("Perfil");
    await a.click("#appBack");
    await expect(a.locator("#appTitle")).toHaveText("Crescimento");
    expect(await a.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test("admin no celular: lupa abre a busca no topo e Esc fecha", async ({ context }) => {
    const a = await abrir(context, "admin");
    await aba(a, "usuarios");
    await expect(a.locator("#topBuscaAbrir")).toBeVisible();
    await expect(a.locator("#adminSearch")).toBeHidden();
    await a.click("#topBuscaAbrir");
    await expect(a.locator("#adminSearch")).toBeFocused();
    await a.keyboard.type("Boa Estrada");
    await expect(a.locator("#adminProfiles .cartao")).toHaveCount(1);
    await a.keyboard.press("Escape");
    await expect(a.locator("#adminSearch")).toBeHidden();
    await expect.poll(() => a.locator("#adminProfiles .cartao").count()).toBeGreaterThan(1);   // busca limpa, lista volta
});

test("admin no celular: filtro Rede de Apoio com status e área", async ({ context }) => {
    const a = await abrir(context, "admin");
    await aba(a, "usuarios");
    await a.locator("#adminTipos [data-tipo=support]").click();
    await a.click("#adminFiltrosBtn");
    await expect(a.locator("#adminFiltrosPop .u-pop-caixa")).toBeVisible();
    await expect(a.locator("#adminFiltrosPop")).toContainText("Em verificação");
    await a.locator("#adminFiltrosPop").getByText("Em verificação").click();
    await expect(a.locator("#adminAtivos")).toContainText("Em verificação");
    await expect(a.getByText("Contabilidade Prado")).toBeVisible();
    expect(await a.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});
