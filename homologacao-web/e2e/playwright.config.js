// Servimos o resultado do build (novo/) como a Vercel faz. Em ambiente com Chromium pré-instalado,
// defina PW_CHROMIUM=/opt/pw-browsers/chromium (ou deixe o Playwright achar o seu).
const { defineConfig, devices } = require("@playwright/test");
const executablePath = process.env.PW_CHROMIUM || undefined;
const use = { launchOptions: { executablePath, args: process.env.CI || process.getuid?.() === 0 ? ["--no-sandbox"] : [] }, geolocation: { latitude: -23.55, longitude: -46.633 }, permissions: ["geolocation"], baseURL: "http://localhost:4173" };

module.exports = defineConfig({
    testDir: "./specs",
    timeout: 60_000,
    expect: { timeout: 8_000 },
    workers: process.env.CI ? 2 : 3,   // 3 trabalhadores: a suíte cai de ~5 min para ~2 min (97 testes, estável em 2 rodadas)
    reporter: [["list"]],
    webServer: { command: "python3 -m http.server 4173 --directory ../../novo", url: "http://localhost:4173/homologacao/", reuseExistingServer: true },
    projects: [
        { name: "iphone-claro", use: { ...devices["iPhone 13"], defaultBrowserType: "chromium", ...use, colorScheme: "light" }, grepInvert: /@desktop/ },
        { name: "iphone-escuro", use: { ...devices["iPhone 13"], defaultBrowserType: "chromium", ...use, colorScheme: "dark" }, grep: /@tema|@a11y/ },
        { name: "desktop", use: { ...devices["Desktop Chrome"], ...use, viewport: { width: 1280, height: 800 } }, grep: /@desktop/ },
    ],
});
