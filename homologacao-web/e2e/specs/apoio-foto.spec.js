// Foto da empresa da Rede de Apoio: a empresa envia e o vendedor vê no resultado da Ajuda (perfis de teste).
const { test, expect } = require("@playwright/test");
const { abrir } = require("./ajuda");

// PNG 2x2 válido, para o navegador conseguir abrir.
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAEUlEQVR4nGM44GDwH4QZYAwATVQIvSdysKQAAAAASUVORK5CYII=", "base64");

test("empresa de apoio adiciona foto e ela aparece no cartão; sem foto fica o ícone", async ({ context }) => {
    await context.addInitScript(() => { try { localStorage.setItem("tc_pwa_installed", "1"); localStorage.setItem("tc_splash", String(Date.now())); } catch {} });
    const p = await context.newPage();
    await p.route(/tile|openstreetmap|cartocdn/, r => r.abort());
    await p.goto("/homologacao/");
    await p.click("[data-profile=support]");
    const previa = p.locator(".apoio-previa");
    await expect(previa).toBeVisible();
    await expect(previa.locator(".apoio-emp-ico img")).toHaveCount(0);
    await p.locator(".apoio-foto-acoes input[type=file]").setInputFiles({ name: "logo.png", mimeType: "image/png", buffer: png });
    await expect(p.locator(".apoio-previa .apoio-emp-ico img")).toBeVisible();
    await expect(p.getByRole("button", { name: "Trocar foto" })).toBeVisible();
    await p.getByRole("button", { name: "Remover foto" }).click();
    await expect(p.locator(".apoio-previa .apoio-emp-ico img")).toHaveCount(0);
    await expect(p.getByRole("button", { name: "Adicionar foto" })).toBeVisible();
});
