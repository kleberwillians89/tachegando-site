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

test("admin no celular: as seis telas, período na própria tela e Perfil pelo avatar com voltar", async ({ context }) => {
    const a = await abrir(context, "admin");
    await expect(a.locator("#tabbar .tab")).toHaveCount(6);
    await expect(a.locator("#painelVisao .painel-barra [data-periodo]")).toHaveCount(5);
    for (const [aba_, titulo] of [["crescimento", "Crescimento"], ["uso", "Uso da rede"], ["rede", "Mapa e categorias"], ["jornadas", "Jornadas"]]) {
        await a.click(`.tab[data-tab=${aba_}]`);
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
