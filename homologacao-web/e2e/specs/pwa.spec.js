const { test, expect } = require("@playwright/test");

test("@desktop manifesto e service worker disponíveis", async ({ page, request }) => {
    const manifesto = await request.get("/homologacao/manifest.webmanifest");
    expect(manifesto.ok()).toBe(true);
    const sw = await request.get("/homologacao/sw.js");
    expect(sw.ok()).toBe(true);
    expect(await sw.text()).toContain("tc-app-v");
});
