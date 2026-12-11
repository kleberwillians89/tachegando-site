const { test, expect } = require("@playwright/test");
const fs = require("fs");
const path = require("path");
const { abrir, aba } = require("./ajuda");

const FOTO = { name: "foto.png", mimeType: "image/png", buffer: fs.readFileSync(path.join(__dirname, "foto-teste.png")) };

test("cliente de teste: edita nome e foto, com ajuste de enquadramento", async ({ context }) => {
    const c = await abrir(context, "consumer");
    await aba(c, "perfil");
    await c.click("#profileEdit");
    await expect(c.locator("#profileForm .campo span").first()).toHaveText("Seu nome");
    await c.fill("#profileNameInput", "Maria Cliente");

    await c.setInputFiles("#profilePhoto", FOTO);
    await expect(c.locator("#recorteTela")).toBeVisible();
    await expect(c.locator("#recorteTela")).toHaveAttribute("data-forma", "redonda");
    await c.locator("#recorteZoom").fill("2");
    await c.locator("#recorteUsar").click();
    await expect(c.locator("#recorteTela")).toBeHidden();
    await expect(c.locator("#profilePhotoPreview img")).toHaveAttribute("src", /^data:image\/webp/);

    await c.click("#profileSave");
    await expect(c.locator("#profileName")).toContainText("Maria Cliente");
    await expect(c.locator("#profileInitials img")).toHaveAttribute("src", /^data:image\/webp/);
    await c.reload();
    await c.locator("#tabbar").waitFor();
    await aba(c, "perfil");
    await expect(c.locator("#profileName")).toContainText("Maria Cliente");
    await expect(c.locator("#profileInitials img")).toHaveAttribute("src", /^data:image\/webp/);
    expect(c.erros).toEqual([]);
});

test("ajuste de foto: cancelar não troca a foto e arrastar nunca deixa borda vazia", async ({ context }) => {
    const v = await abrir(context, "vendor");
    await aba(v, "perfil");
    await v.click("#profileEdit");
    await v.setInputFiles("#profilePhoto", FOTO);
    await expect(v.locator("#recorteTela")).toBeVisible();

    // Zoom 2x e puxa a imagem com força para um lado: ela precisa continuar cobrindo o quadro.
    await v.locator("#recorteZoom").fill("2");
    const q = await v.locator("#recorteQuadro").boundingBox();
    await v.mouse.move(q.x + q.width / 2, q.y + q.height / 2);
    await v.mouse.down();
    await v.mouse.move(q.x + q.width / 2 + 400, q.y + q.height / 2 + 400, { steps: 5 });
    await v.mouse.up();
    const cobre = await v.evaluate(() => {
        const quadro = document.getElementById("recorteQuadro").getBoundingClientRect();
        const img = document.getElementById("recorteImg").getBoundingClientRect();
        return img.left <= quadro.left + 1 && img.top <= quadro.top + 1 && img.right >= quadro.right - 1 && img.bottom >= quadro.bottom - 1;
    });
    expect(cobre).toBe(true);

    await v.locator("#recorteCancelar").click();
    await expect(v.locator("#recorteTela")).toBeHidden();
    await expect(v.locator("#profilePhotoPreview img")).not.toHaveAttribute("src", /^data:image\/webp/);
    // Escape também cancela, sem fechar a folha de edição.
    await v.setInputFiles("#profilePhoto", FOTO);
    await expect(v.locator("#recorteTela")).toBeVisible();
    await v.keyboard.press("Escape");
    await expect(v.locator("#recorteTela")).toBeHidden();
    await expect(v.locator("#profileForm")).toBeVisible();
    expect(v.erros).toEqual([]);
});

test("produto: cada foto passa pelo ajuste retangular; cancelar pula só aquela", async ({ context }) => {
    const v = await abrir(context, "vendor");
    await aba(v, "produtos");
    await v.click("#productNew");
    await v.fill("#productName", "Bolo de fubá");
    await v.waitForTimeout(400); // deixa a folha terminar de abrir
    await v.setInputFiles("#productPhotos", [FOTO, { ...FOTO, name: "outra.png" }]);
    await expect(v.locator("#recorteTela")).toBeVisible();
    await expect(v.locator("#recorteTela")).toHaveAttribute("data-forma", "retangular");
    await v.locator("#recorteUsar").click();           // a primeira entra
    await v.waitForTimeout(500); // a primeira termina de exportar antes de a segunda abrir
    await expect(v.locator("#recorteTela")).toBeVisible(); // a segunda abre em seguida
    await v.locator("#recorteCancelar").click();       // a segunda é descartada
    await expect(v.locator("#recorteTela")).toBeHidden();
    await expect(v.locator("#productThumbs img")).toHaveCount(1);
    await v.click("#productSave");
    await expect(v.locator("#sellerProducts")).toContainText("Bolo de fubá");
    await expect(v.locator("#sellerProducts article", { hasText: "Bolo de fubá" }).locator("img")).toHaveCount(1);
    expect(v.erros).toEqual([]);
});
