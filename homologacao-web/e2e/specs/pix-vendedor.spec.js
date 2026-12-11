const { test, expect } = require("@playwright/test");
const { abrir, abrirReal, aba } = require("./ajuda");

const pixTeste = "00020126430014br.gov.bcb.pix0121teste@example.invalid5204000053039865802BR5914VENDEDOR TESTE6009SAO PAULO62070503***63040A07";
const outroPix = "00020126430014br.gov.bcb.pix0121outro@example.invalid5204000053039865802BR5914VENDEDOR TESTE6009SAO PAULO62070503***630478C4";

async function abrirPix(page) {
    await aba(page, "perfil");
    await page.locator("#vendorPixEdit").click();
    await expect(page.locator("#vendorPixInput")).toBeEditable();
}

test("Pix de demonstração: valida, salva, mostra o QR e remove", async ({ context }) => {
    const page = await abrir(context, "vendor");
    await abrirPix(page);
    await page.locator("#vendorPixInput").fill("Código inválido");
    await page.locator("#vendorPixSave").click();
    await expect(page.locator("#vendorPixStatus")).toContainText("Cole o Pix");
    await page.locator("#vendorPixSample").click();
    await expect(page.locator("#vendorPixInput")).toHaveValue(pixTeste);
    await page.locator("#vendorPixSave").click();
    await expect(page.locator("#sheet")).toBeHidden();
    await aba(page, "mapa");
    await page.locator("#vendorPixReceive").click();
    await expect(page.locator("#vendorPixQr")).toHaveAttribute("src", /^data:image\/gif;base64,/);
    await expect(page.locator("#vendorPixOutput")).toHaveValue(pixTeste);
    await page.locator("#sheet").getByRole("button", { name: "Fechar", exact: true }).click();
    await expect(page.locator("#sheet")).toBeHidden();
    await expect(page.locator("#vendorPixOutput")).toHaveValue("");
    await abrirPix(page);
    await page.locator("#vendorPixRemove").click();
    await expect(page.locator("#sheet")).toBeHidden();
    await aba(page, "mapa");
    await expect(page.locator("#vendorPixReceive")).toBeHidden();
    expect(page.erros).toEqual([]);
});

test("Pix de conta real: lê o servidor antes de exibir e recusa um código desatualizado", async ({ context }) => {
    const page = await abrirReal(context, {
        role: "vendor", me: { id: "qa-vendedor", vendorId: "qa-v1", name: "Vendedor Teste" },
        convs: [], notices: [], products: [], profiles: [], markers: [], pix: pixTeste,
    });
    await abrirPix(page);
    await expect(page.locator("#vendorPixSample")).toBeHidden();
    await expect(page.locator("#vendorPixInput")).toHaveValue(pixTeste);
    await page.locator("#sheet").getByRole("button", { name: "Fechar", exact: true }).click();
    await expect(page.locator("#sheet")).toBeHidden();
    await aba(page, "mapa");
    await page.evaluate(code => { window.__falso.pix = code; }, outroPix);
    await page.locator("#vendorPixReceive").click();
    await expect(page.locator("#vendorPixOutput")).toHaveValue(outroPix);
    await page.locator("#sheet").getByRole("button", { name: "Fechar", exact: true }).click();
    await expect(page.locator("#sheet")).toBeHidden();
    await page.evaluate(() => { window.__falso.pixIndisponivel = true; });
    await page.locator("#vendorPixReceive").click();
    await expect(page.getByText("Não foi possível exibir o QR Code. Confira o Pix no Perfil.")).toBeVisible();
    await expect(page.locator("#vendorPixOutput")).toHaveValue("");
    expect(page.erros).toEqual([]);
});
