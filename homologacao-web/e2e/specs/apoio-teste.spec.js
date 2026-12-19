const { test, expect } = require("@playwright/test");
const { abrir } = require("./ajuda");

test("perfil de teste Rede de Apoio: Minha empresa e a chave de novos clientes", async ({ context }) => {
    const p = await abrir(context, "support");
    await expect(p.locator(".tab")).toHaveCount(2);
    const chave = p.getByRole("switch", { name: /aceitando novos clientes/i });
    await expect(chave).toHaveAttribute("aria-checked", "true");
    const visita = p.getByRole("switch", { name: /atendo no meu endereço/i });
    await expect(visita).toHaveAttribute("aria-checked", "false");
    await visita.click();
    await expect(visita).toHaveAttribute("aria-checked", "true");
    await chave.click();
    await expect(p.getByRole("switch", { name: /aceitando novos clientes/i })).toHaveAttribute("aria-checked", "false");
    expect(p.erros ?? []).toEqual([]);
});

test("perfil de teste do vendedor tem o botão Ajuda com empresas de exemplo", async ({ context }) => {
    const p = await abrir(context, "vendor");
    await p.click("#topAjuda");
    await p.getByRole("button", { name: "Contabilidade" }).click();
    await expect(p.getByRole("link", { name: "Chamar no WhatsApp" })).toHaveCount(1);
    await expect(p.getByRole("link", { name: "Como chegar" })).toHaveCount(0);
    await p.getByRole("button", { name: "Escolher outra área" }).click();
    await p.getByRole("button", { name: "Oficina mecânica" }).click();
    await expect(p.getByRole("link", { name: "Como chegar" })).toHaveAttribute("href", /www\.google\.com\/maps\/dir\/\?api=1&destination=/);
});

test("perfil de teste do admin vê a fila da Rede de Apoio e aprova", async ({ context }) => {
    const p = await abrir(context, "admin");
    await p.locator(".tab[data-tab=usuarios]").click();
    await expect(p.getByText("Seguros Boa Estrada")).toBeVisible();
    await p.getByRole("button", { name: /Ver cadastro/ }).first().click();
    await p.getByRole("button", { name: "Aprovar empresa" }).click();
    await expect(p.locator(".toast")).toContainText("Empresa aprovada");
});

test("cadastro de teste preenchido: vendedor passa pelas etapas só continuando e cai na rota", async ({ context }) => {
    const p = await abrir(context, "vendor").then(async x => { await x.close(); return context.newPage(); });
    await p.goto("/homologacao/");
    await p.click("#demoCadastro");
    await p.getByRole("button", { name: /^Vendedor/ }).click();
    await expect(p.locator("#onbNome")).toHaveValue("Zé da Padaria");
    await p.click("#onbContinuar");
    await expect(p.locator("#onbNegocio")).toHaveValue("Pão do Zé");
    await p.click("#onbContinuar");
    await expect(p.locator("#onbDocumento")).toHaveValue("52998224725");
    await p.click("#onbContinuar");
    await expect(p.locator(".onb-sobre")).toHaveText("Passo 4 de 4");
    await expect(p.locator("input[value=\"Bolo de fubá\"]")).toBeVisible();
    await p.click("#onbContinuar");
    await expect(p.locator(".push-tela")).toBeVisible(); // último passo: ativar notificações
    await p.click("#pushSec");
    await expect(p.locator("#tabbar")).toBeVisible();
});

test("cadastro de teste preenchido: Rede de Apoio chega na revisão e vai para 'Em verificação'", async ({ context }) => {
    const p = await context.newPage();
    await context.addInitScript(() => { try { localStorage.setItem("tc_pwa_installed", "1"); localStorage.setItem("tc_splash", String(Date.now())); } catch {} });
    await p.goto("/homologacao/");
    await p.click("#demoCadastro");
    await p.getByRole("button", { name: /Rede de Apoio/ }).click();
    await p.getByRole("button", { name: /Continuar para o cadastro/ }).click();
    await expect(p.locator("#onbNome")).toHaveValue("Ana Lima");
    for (let i = 0; i < 8 && !(await p.locator("#apoioStatus").isVisible()); i++) {
        if (await p.locator(".push-tela").count()) await p.click("#pushSec");
        else await p.click("#onbContinuar");
        await p.waitForTimeout(400);
    }
    await expect(p.getByRole("heading", { name: "Sua empresa está em verificação" })).toBeVisible();
});

test("/homologacao não mostra login e senha; 'Entrar na conta' vai para o /app", async ({ context }) => {
    await context.addInitScript(() => { try { localStorage.setItem("tc_pwa_installed", "1"); localStorage.setItem("tc_splash", String(Date.now())); } catch {} });
    const p = await context.newPage();
    await p.goto("/homologacao/");
    await expect(p.locator("#demoProfiles")).toBeVisible();
    await expect(p.locator("#acessoEmail")).toBeHidden();
    await expect(p.locator("#acessoGoogle")).toBeHidden();
    const entrar = p.getByRole("link", { name: "Entrar na conta" });
    await expect(entrar).toHaveAttribute("href", "/app/");
    await p.screenshot({ path: "/tmp/claude-0/s/965269460609/scratchpad/home.png", fullPage: true });
});

test("cadastro de teste: aceita qualquer CNPJ de 14 números e avança do passo 1", async ({ context }) => {
    await context.addInitScript(() => { try { localStorage.setItem("tc_pwa_installed", "1"); localStorage.setItem("tc_splash", String(Date.now())); } catch {} });
    const p = await context.newPage();
    await p.goto("/homologacao/");
    await p.click("#demoCadastro");
    await p.getByRole("button", { name: /Rede de Apoio/ }).click();
    await p.getByRole("button", { name: /Continuar para o cadastro/ }).click();
    await p.locator("#onbTipoApoio").selectOption("pf");
    await expect(p.locator("#onbCnpj")).toBeHidden();
    await expect(p.locator("#onbCpfResponsavel")).toBeVisible();
    await p.locator("#onbTipoApoio").selectOption("pj");
    await expect(p.locator("#onbCpfResponsavel")).toBeHidden();
    await p.fill("#onbCnpj", "12345678000199");
    await p.click("#onbContinuar");
    await expect(p.locator(".onb-sobre")).toHaveText("Passo 2 de 5");
});
