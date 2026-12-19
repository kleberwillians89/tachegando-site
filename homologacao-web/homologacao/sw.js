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

// ---------- notificações push ----------
// O servidor manda JSON: { title, body, url, tag, delivery, hide_text }. O texto some da tela bloqueada se hide_text.
self.addEventListener("push", (event) => {
    let dados = {};
    try { dados = event.data ? event.data.json() : {}; } catch { dados = { title: "Tá Chegando", body: event.data ? event.data.text() : "" }; }
    const titulo = String(dados.title || "Tá Chegando").slice(0, 80);
    event.waitUntil(self.registration.showNotification(titulo, {
        body: dados.hide_text ? "" : String(dados.body || "").slice(0, 160),
        icon: "/icon-192.png",
        badge: "/icon-192.png",
        tag: dados.tag || undefined,
        renotify: !!dados.tag,
        data: { url: dados.url || "/homologacao", delivery: dados.delivery || null },
    }));
});

self.addEventListener("notificationclick", (event) => {
    event.notification.close();
    const { url, delivery } = event.notification.data || {};
    const destino = new URL(url || "/homologacao", self.location.origin);
    if (destino.origin !== self.location.origin) return;
    event.waitUntil((async () => {
        const abertas = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
        const aberta = abertas.find((c) => new URL(c.url).origin === destino.origin);
        if (delivery) for (const c of abertas) c.postMessage({ tipo: "push-aberta", delivery });
        if (aberta) { await aberta.focus(); if ("navigate" in aberta) await aberta.navigate(destino.href).catch(() => {}); }
        else await self.clients.openWindow(destino.href);
    })());
});

// O navegador trocou a inscrição: avisa o app aberto para inscrever de novo (o app tem a sessão; o service worker não).
self.addEventListener("pushsubscriptionchange", (event) => {
    event.waitUntil(self.clients.matchAll({ includeUncontrolled: true }).then((cs) => cs.forEach((c) => c.postMessage({ tipo: "push-reinscrever" }))));
});
