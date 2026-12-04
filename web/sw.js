// Service worker do app do celular.
// O Chrome exige um service worker para oferecer "Instalar app". Além disso, ele guarda
// a página para abrir mesmo sem internet (os controles só funcionam com conexão, claro).
//
// Estratégia "rede primeiro": sempre tenta a versão nova; o cache é só reserva.
// Assim, cada deploy novo do Pages chega no app sem precisar reinstalar.

const CACHE = "youtube-remote-v1";
const ARQUIVOS = [
  "/",
  "/index.html",
  "/app.js",
  "/style.css",
  "/manifest.webmanifest",
  "/icones/icone-192.png",
  "/icones/icone-512.png",
];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ARQUIVOS)));
  self.skipWaiting();
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys().then((nomes) => Promise.all(nomes.filter((n) => n !== CACHE).map((n) => caches.delete(n))))
  );
  self.clients.claim();
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  // Só arquivos do próprio site; o Worker (WebSocket e pareamento) e as capas passam direto.
  if (req.method !== "GET" || new URL(req.url).origin !== location.origin) return;

  e.respondWith(
    fetch(req)
      .then((resposta) => {
        if (resposta.ok) {
          const copia = resposta.clone();
          caches.open(CACHE).then((c) => c.put(req, copia));
        }
        return resposta;
      })
      .catch(() =>
        caches.match(req, { ignoreSearch: true }).then((r) => r || caches.match("/index.html"))
      )
  );
});
