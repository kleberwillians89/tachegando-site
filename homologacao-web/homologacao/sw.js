/*
 * Service worker mínimo do /homologacao.
 * Só serve para o app ser instalável e mostrar uma tela amigável sem internet.
 * Não guarda em cache mapa, login, chat nem dados: tudo isso vai sempre à rede.
 */
// __BUILD__ vira o código do deploy no build-web.sh: cada versão nova muda este arquivo e o navegador a detecta sozinho.
const VERSAO = "tc-app-v__BUILD__";
// Endereço limpo: com cleanUrls a Vercel redireciona offline.html, e uma resposta redirecionada não pode ser servida como página.
const OFFLINE_URL = "/homologacao/offline";

self.addEventListener("install", (event) => {
    event.waitUntil(
        caches.open(VERSAO).then((cache) => cache.add(new Request(OFFLINE_URL, { cache: "reload" })))
            .then(() => self.skipWaiting())
    );
});

self.addEventListener("activate", (event) => {
    event.waitUntil(
        caches.keys()
            .then((chaves) => Promise.all(chaves.filter((c) => c !== VERSAO).map((c) => caches.delete(c))))
            .then(() => self.clients.claim())
    );
});

self.addEventListener("fetch", (event) => {
    const { request } = event;
    if (request.mode !== "navigate") return;
    const url = new URL(request.url);
    if (url.origin !== self.location.origin) return;
    event.respondWith(
        fetch(request).catch(async () => (await caches.match(OFFLINE_URL)) || Response.error())
    );
});
