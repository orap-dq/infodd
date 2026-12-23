/* ==========================================================================
   INFODD — Service worker (trabaja "detrás" de la app)
   --------------------------------------------------------------------------
   Guarda una copia de la app en el celular para que funcione sin internet.
   Dos estrategias:
     - Archivos de la app (html, css, js, íconos): primero la copia guardada
       (abre al instante). Cambian poco; para forzar la actualización se
       sube el número de VERSION.
     - Datos (carpeta datos/): primero internet, y si no hay, la copia
       guardada. Así siempre se ve lo más nuevo que capturó el Infodd Editor.
   ========================================================================== */
const VERSION = "infodd-v3";

const ARCHIVOS_APP = [
  "./", "index.html", "estilos.css", "app.js", "manifest.json", "lib/leaflet.js", "lib/leaflet.css",
  "iconos/logo.svg", "iconos/icono-192.png", "iconos/icono-512.png",
  "datos/decanatos.csv", "datos/parroquias.csv", "datos/misas.csv", "datos/poligonos.geojson",
];

// Al instalar: descargar y guardar todo
self.addEventListener("install", e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(ARCHIVOS_APP)));
  self.skipWaiting();
});

// Al activar: borrar copias de versiones anteriores
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(claves =>
    Promise.all(claves.filter(k => k !== VERSION).map(k => caches.delete(k)))));
  self.clients.claim();
});

self.addEventListener("fetch", e => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin) return;

  if (url.pathname.includes("/datos/")) {
    // Datos: internet primero; se actualiza la copia; sin red, la copia.
    e.respondWith(
      fetch(e.request).then(r => {
        const copia = r.clone();
        caches.open(VERSION).then(c => c.put(e.request, copia));
        return r;
      }).catch(() => caches.match(e.request, { ignoreSearch: true }))
    );
  } else {
    // App: copia guardada primero; si no está, internet.
    e.respondWith(caches.match(e.request, { ignoreSearch: true })
      .then(r => r || fetch(e.request)));
  }
});
