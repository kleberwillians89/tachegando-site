const { test, expect } = require("@playwright/test");
const { abrir } = require("./ajuda");

test("perfil de teste Rede de Apoio: Minha empresa e a chave de novos clientes", async ({ context }) => {
    const p = await abrir(context, "support");
    await expect(p.locator(".tab")).toHaveCount(2);
    const chave = p.getByRole("switch", { name: /aceitando novos clientes/ });
    await expect(chave).toHaveAttribute("aria-checked", "true");
    await chave.click();
    await expect(p.getByRole("switch")).toHaveAttribute("aria-checked", "false");
    expect(p.erros ?? []).toEqual([]);
});

test("perfil de teste do vendedor tem o botão Ajuda com empresas de exemplo", async ({ context }) => {
    const p = await abrir(context, "vendor");
    await p.click("#topAjuda");
    await p.getByRole("button", { name: "Contabilidade" }).click();
    await expect(p.getByRole("link", { name: "Chamar no WhatsApp" })).toHaveCount(1);
});

test("perfil de teste do admin vê a fila da Rede de Apoio e aprova", async ({ context }) => {
    const p = await abrir(context, "admin");
    await p.locator(".tab[data-tab=usuarios]").click();
    await expect(p.getByText("Seguros Boa Estrada")).toBeVisible();
    await p.getByRole("button", { name: "Aprovar" }).click();
    await expect(p.getByText("Seguros Boa Estrada")).toHaveCount(0);
});
