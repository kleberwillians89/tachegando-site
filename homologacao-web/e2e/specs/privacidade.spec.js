const { test, expect } = require("@playwright/test");

test("@desktop privacidade: sem trechos pendentes, WhatsApp clicável no item 9 e índice com âncoras", async ({ page }) => {
    await page.goto("/privacidade.html");
    await expect(page.locator("mark")).toHaveCount(0);
    await expect(page.locator(".rascunho")).toHaveCount(0);
    const zap = page.locator("#contato ~ p a").first();
    await expect(zap).toHaveText("(11) 91920-8046");
    await expect(zap).toHaveAttribute("href", /^https:\/\/wa\.me\/5511919208046/);
    for (const href of await page.locator(".doc-ind a").evaluateAll(as => as.map(a => a.getAttribute("href")))) {
        await expect(page.locator(href)).toHaveCount(1);
    }
});
