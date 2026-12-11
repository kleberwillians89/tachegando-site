const { test, expect } = require("@playwright/test");
const { abrir, aba } = require("./ajuda");

// Assinatura do vendedor (R$ 49,90/mês, 15 dias grátis). Pagamento SIMULADO: só nos perfis de teste.
async function sim(page, cenario) {
    await aba(page, "perfil");
    await page.click(`[data-sim=${cenario}]`);
    await page.waitForTimeout(300);
}
async function preencherCartao(page, numero) {
    await page.fill("#cardNumber", numero);
    await page.fill("#cardExpiry", "1240");
    await page.fill("#cardCvv", "123");
    await page.fill("#cardName", "Maria da Silva");
    await page.fill("#cardCpf", "52998224725");
}

test("régua de datas: teste, atraso, último aviso e bloqueio (48h e 72h)", async ({ context }) => {
    const v = await abrir(context, "vendor");
    const codigos = await v.evaluate(() => {
        const A = window.TCAssinatura, h = 3_600_000, now = Date.now();
        const trial = horas => A.estado({ trialEndsAt: now - horas * h, paidUntil: 0 }, now).code;
        return {
            teste: A.estado({ trialEndsAt: now + 10 * 86_400_000, paidUntil: 0 }, now).code,
            acabando: A.estado({ trialEndsAt: now + 2 * 86_400_000, paidUntil: 0 }, now).code,
            d1: trial(1), h47: trial(47), h49: trial(49), h71: trial(71), h73: trial(73),
            pago: A.estado({ trialEndsAt: now - 99 * h, paidUntil: now + 9 * 86_400_000, method: "card" }, now).code,
            pixVencendo: A.estado({ trialEndsAt: 0, paidUntil: now + 2 * 86_400_000, method: "pix" }, now).code,
            cancelado: A.estado({ trialEndsAt: 0, paidUntil: now - h, cancelAt: now - h }, now).code,
        };
    });
    expect(codigos).toEqual({ teste: "teste", acabando: "teste_acabando", d1: "atrasado", h47: "atrasado", h49: "ultimo_aviso", h71: "ultimo_aviso", h73: "bloqueado", pago: "ativo", pixVencendo: "vencendo", cancelado: "cancelado" });
    expect(v.erros).toEqual([]);
});

test("teste grátis: nada fixo sobre o mapa; cartão no Perfil abre a mini LP do plano", async ({ context }) => {
    const v = await abrir(context, "vendor");
    // Nada de faixa fixa por cima do mapa.
    await expect(v.locator("#faixaAssinatura")).toBeHidden();
    await aba(v, "perfil");
    await expect(v.locator("#faixaAssinatura")).toBeVisible();
    await expect(v.locator("#faixaTitulo")).toHaveText("Você está no teste grátis");
    await expect(v.locator("#faixaDias")).toHaveText("15 dias grátis restantes de 15");
    await expect(v.locator("#faixaBarra")).toBeVisible();
    await expect(v.locator("#profileSubValue")).toHaveText("Teste · 15 dias");
    await v.click("#faixaBotao");
    await expect(v.locator("#planoLp")).toBeVisible();
    await expect(v.locator("#planoPreco")).toHaveText("R$ 49,90");
    await expect(v.locator(".lp-beneficios li")).toHaveCount(5);
    await v.fill("#planoVendas", "3000");
    await expect(v.locator("#planoComparacao")).toContainText("sobram");
    await v.fill("#planoVendas", "100");
    await expect(v.locator("#planoComparacao")).toContainText("compensa a partir de");
    await expect(v.locator("#planoNota")).toContainText("não perde nenhum dia");
    // Voltar do celular fecha só a LP.
    await v.goBack();
    await expect(v.locator("#planoLp")).toBeHidden();
    await expect(v.locator("#tabbar")).toBeVisible();
    await aba(v, "mapa");
    await v.click("#topBell");
    await expect(v.locator("#avisosLista")).toContainText("Teste grátis até");
    expect(v.erros).toEqual([]);
});

test("Pix perto do vencimento: aviso abre a regularização simulada", async ({ context }) => {
    const v = await abrir(context, "vendor");
    await sim(v, "pixVencendo");
    await expect(v.locator("#profileAccountStatus")).toHaveAttribute("data-active", "true");
    await expect(v.locator("#profileAccountRenewal")).toHaveText(/Vence em \d{2}\/\d{2}\/\d{4} · Faltam 2 dias/);
    await aba(v, "mapa");
    await v.locator("#topBell").click();
    await v.getByRole("button", { name: /Simular regularização/ }).click();
    await expect(v.locator("#sheet [data-pane=pagamento]")).toBeVisible();
});

test("pagar com Pix pela mini LP libera a assinatura e aparece no histórico", async ({ context }) => {
    const v = await abrir(context, "vendor");
    await sim(v, "atraso1");
    await expect(v.locator("#faixaTitulo")).toHaveText("Pagamento pendente");
    await v.click("#faixaBotao");
    await v.click("#payPixGerar");
    await expect(v.locator("#payPixQr svg")).toBeVisible();
    await expect(v.locator("#payPixCodigo")).toHaveValue(/br\.gov\.bcb\.pix/);
    await v.click("#payPixSimular");
    await expect(v.locator("#pagoTela")).toContainText("Pagamento aprovado");
    await v.keyboard.press("Escape");
    await expect(v.locator("#faixaAssinatura")).toBeHidden();
    await expect(v.locator("#profileSubValue")).toHaveText("Em dia");
    await v.click("#profileSub");
    await expect(v.locator("#assinHistorico")).toContainText("R$ 49,90");
    await expect(v.locator("#assinMetodo")).toHaveText("Pix");
    expect(v.erros).toEqual([]);
});

test("assinar pela mini LP leva ao pagamento", async ({ context }) => {
    const v = await abrir(context, "vendor");
    await aba(v, "perfil");
    await v.click("#faixaBotao");
    await v.click("#planoAssinar");
    await expect(v.locator("#planoLp")).toBeHidden();
    await expect(v.locator("#sheet [data-pane=pagamento]")).toBeVisible();
    await v.click("#payMethod [data-metodo=card]");
    await expect(v.locator("#payCard")).toBeVisible();
});

test("cartão: número inválido e recusa mostram erro; cartão aprovado ativa", async ({ context }) => {
    const v = await abrir(context, "vendor");
    await sim(v, "atraso1");
    await v.click("#faixaBotao");
    await v.click("#payMethod [data-metodo=card]");
    await preencherCartao(v, "1234 5678 9012 3456");
    await v.click("#cardPagar");
    await expect(v.locator("#cardErro")).toContainText("número do cartão");
    await v.fill("#cardNumber", "4000000000000002");
    await v.click("#cardPagar");
    await expect(v.locator("#cardErro")).toContainText("recusou");
    await v.fill("#cardNumber", "4242424242424242");
    await v.click("#cardPagar");
    await expect(v.locator("#pagoTela")).toContainText("Pagamento aprovado");
    await v.keyboard.press("Escape");
    await v.click("#profileSub");
    await expect(v.locator("#assinMetodo")).toHaveText("Visa final 4242");
});

test("atraso: faixa laranja, aviso final em vermelho e bloqueio que deixa entrar mas não usar", async ({ context }) => {
    const v = await abrir(context, "vendor");
    await sim(v, "atraso2");
    // Menos de 24h: aviso em folha (uma vez), e o cartão fixo do Perfil fica vermelho.
    await expect(v.locator("#sheet [data-pane=aviso-assinatura]")).toBeVisible();
    await expect(v.locator("#avisoTitulo")).toContainText("seu acesso será pausado");
    await v.waitForTimeout(500);
    await v.keyboard.press("Escape");
    await expect(v.locator("#faixaAssinatura")).toHaveAttribute("data-tom", "erro");
    await aba(v, "mapa");
    await expect(v.locator("#sheet")).toBeHidden();

    await sim(v, "bloqueado");
    // O simulador leva direto para a Rota, onde aparece o acesso pausado.
    await expect(v.locator(".tab[data-tab=mapa]")).toHaveAttribute("aria-current", "page");
    await expect(v.locator("#acessoPausado")).toBeVisible();
    for (const tela of ["mapa", "chamados", "produtos"]) {
        await aba(v, tela);
        await expect(v.locator("#acessoPausado")).toBeVisible();
        await expect(v.locator("#bloqueioTitulo")).toHaveText("Seu acesso está pausado");
    }
    // Perfil continua acessível, com a assinatura para pagar.
    await aba(v, "perfil");
    await expect(v.locator("#acessoPausado")).toBeHidden();
    await expect(v.locator("#profileSubValue")).toHaveText("Pausada");
    await expect(v.locator("#profileAccountStatus")).toHaveText("Pausada");
    await expect(v.locator("#profileAccountStatus")).toHaveAttribute("data-active", "false");
    // Ficar online fica travado mesmo por atalho.
    await v.evaluate(() => document.getElementById("startGps").click());
    await expect(v.locator("#sellerControls")).toHaveAttribute("data-state", "off");
    await expect(v.locator(".toast")).toContainText("acesso está pausado");
    // Pagou, libera na hora.
    await aba(v, "chamados");
    await v.click("#bloqueioPagar");
    await v.click("#payPixGerar");
    await v.click("#payPixSimular");
    await expect(v.locator("#pagoTela")).toContainText("Pagamento aprovado");
    await v.keyboard.press("Escape");
    await expect(v.locator("#acessoPausado")).toBeHidden();
    expect(v.erros).toEqual([]);
});

test("bloqueio encerra a rota e o vendedor some do mapa do cliente", async ({ context }) => {
    const v = await abrir(context, "vendor");
    await v.click("#startGps");
    const c = await abrir(context, "consumer");
    await expect(c.locator("#vendorPanel")).toBeVisible({ timeout: 15_000 });
    await sim(v, "bloqueado");
    await expect(v.locator("#sellerControls")).toHaveAttribute("data-state", "off");
    await expect(c.locator("#buyerSearching")).toBeVisible({ timeout: 15_000 });
});

test("cancelar mantém o acesso até o fim do período pago e dá para reativar", async ({ context }) => {
    const v = await abrir(context, "vendor");
    await sim(v, "emDia");
    await v.click("#profileSub");
    await v.click("#assinCancelar");
    await v.click("#confirmOk");
    await expect(v.locator("#faixaTitulo")).toHaveText("Assinatura cancelada");
    await expect(v.locator("#faixaTexto")).toContainText("Seu acesso vai até");
    await expect(v.locator("#acessoPausado")).toBeHidden();
    await v.click("#faixaBotao");
    await expect(v.locator(".toast")).toContainText("reativada");
    await expect(v.locator("#faixaAssinatura")).toBeHidden();
});

test("Super Admin vê assinatura, receita e estende o teste", async ({ context }) => {
    const v = await abrir(context, "vendor");
    await sim(v, "emDia");
    const a = await abrir(context, "admin");
    await expect(a.locator("#painelVisao")).toContainText("Assinantes");
    await expect(a.locator("#painelVisao")).toContainText("R$ 49,90");
    await aba(a, "usuarios");
    await expect(a.locator("#adminProfiles")).toContainText("Assinante");
    await v.bringToFront();
    await sim(v, "atraso1");
    await a.bringToFront();
    await a.click("[data-filter=atraso]");
    await expect(a.locator("#adminProfiles .cartao")).toHaveCount(1, { timeout: 10_000 });
    await a.locator("#adminProfiles [data-detail-id]").first().click();
    await a.click("#userActions >> text=Estender teste");
    await expect(a.locator(".toast")).toContainText("estendido");
});

test("simulador: sobe até o cartão da assinatura sem sair do Perfil", async ({ context }) => {
    const v = await abrir(context, "vendor");
    await aba(v, "perfil");
    const perfil = v.locator(".tela[data-view=perfil]");
    await v.locator("[data-sim=atraso1]").scrollIntoViewIfNeeded();
    expect(await perfil.evaluate(el => el.scrollTop)).toBeGreaterThan(0);
    await v.click("[data-sim=atraso1]");
    await expect.poll(() => perfil.evaluate(el => el.scrollTop)).toBe(0);
    await expect(v.locator(".tab[data-tab=perfil]")).toHaveAttribute("aria-current", "page");
    await expect(v.locator("#faixaTitulo")).toHaveText("Pagamento pendente");
});
