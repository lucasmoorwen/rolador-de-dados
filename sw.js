/*
 * sw.js — SERVICE WORKER (faz o app funcionar offline)
 * -------------------------------------------------------------
 * Estratégia "rede primeiro, cache como plano B":
 *   - com internet: busca sempre a versão nova (e atualiza a cópia guardada);
 *   - sem internet: usa a cópia guardada.
 *
 * REGRA: aumentar CACHE a CADA versão publicada. Sem isso, o
 * celular pode misturar arquivos de versões diferentes (aconteceu no Throw the Ball).
 */
const CACHE = 'rolador-v0.8';

const ARQUIVOS = [
  './',
  './index.html',
  './css/estilo.css',
  './js/dados.js',
  './js/dados3d.js',
  './js/app.js',
  './manifest.webmanifest',
  './icones/icone.svg',
  './icones/icone-32.png',
  './icones/icone-192.png',
  './icones/icone-512.png',
  './icones/apple-touch-icon.png'
];

// Instalação: guarda todos os arquivos
self.addEventListener('install', evento => {
  evento.waitUntil(
    caches.open(CACHE)
      .then(cache => cache.addAll(ARQUIVOS.map(url => new Request(url, { cache: 'reload' }))))
      .then(() => self.skipWaiting())
  );
});

// Ativação: apaga caches de versões antigas
self.addEventListener('activate', evento => {
  evento.waitUntil(
    caches.keys()
      .then(nomes => Promise.all(nomes.filter(n => n.startsWith('rolador-') && n !== CACHE).map(n => caches.delete(n))))
      .then(() => self.clients.claim())
  );
});

// Pedidos: rede primeiro; se falhar, cache
self.addEventListener('fetch', evento => {
  const req = evento.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;

  evento.respondWith(
    fetch(req, { cache: 'no-cache' })
      .then(resposta => {
        if (resposta.ok) {
          const copia = resposta.clone();
          caches.open(CACHE).then(cache => cache.put(req, copia));
        }
        return resposta;
      })
      .catch(() => caches.match(req, { ignoreSearch: true })
        .then(r => r || (req.mode === 'navigate' ? caches.match('./index.html') : undefined))
        .then(r => r || new Response('Sem conexão', { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } })))
  );
});
