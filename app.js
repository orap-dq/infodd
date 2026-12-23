/* ==========================================================================
   INFODD — Lógica de la app
   --------------------------------------------------------------------------
   La app tiene 4 "pantallas", y cada una tiene su dirección (después del #):
     #/                -> Inicio: botón de ubicación, buscador y 20 decanatos
     #/d/7             -> Ficha del decanato 7 y sus parroquias
     #/p/7_3           -> Ficha de la parroquia 7_3
     #/ubicacion       -> Busca en qué parroquia estoy (GPS)
   Usar el # permite que el botón "atrás" del celular funcione solo.
   ========================================================================== */

// ---------- 1. Datos en memoria ----------
// Se llenan una sola vez al abrir la app (función cargarDatos).
const DATOS = {
  decanatos: [],     // [{IdD, Decanato, Decano, ModeradorDecanal}, ...]
  parroquias: [],    // [{IdP, IdD, Parroquia, NombreCorto, ...}, ...]
  misas: [],         // [{IdP, Dia, Hora, Lugar}, ...]
  poligonos: null,   // GeoJSON con los 135 polígonos
};

const DIAS = ["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"];
const vista = document.getElementById("vista");

// ---------- 2. Utilidades pequeñas ----------

/** Lee un CSV y lo convierte en una lista de objetos.
 *  Maneja comillas: "Parroquia de Santiago, Qro." es UN solo campo
 *  aunque tenga comas dentro. */
function leerCSV(texto) {
  const filas = [];
  let fila = [], campo = "", entreComillas = false;
  texto = texto.replace(/^\uFEFF/, "");           // quita la marca BOM si viene
  for (let i = 0; i < texto.length; i++) {
    const c = texto[i];
    if (entreComillas) {
      if (c === '"' && texto[i + 1] === '"') { campo += '"'; i++; }  // "" = comilla literal
      else if (c === '"') entreComillas = false;
      else campo += c;
    } else if (c === '"') entreComillas = true;
    else if (c === ",") { fila.push(campo); campo = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && texto[i + 1] === "\n") i++;
      fila.push(campo); campo = "";
      if (fila.some(v => v !== "")) filas.push(fila);
      fila = [];
    } else campo += c;
  }
  if (campo !== "" || fila.length) { fila.push(campo); if (fila.some(v => v !== "")) filas.push(fila); }
  const [encabezados, ...resto] = filas;
  return resto.map(f => Object.fromEntries(encabezados.map((h, j) => [h, (f[j] ?? "").trim()])));
}

/** Evita que un texto capturado se interprete como HTML (seguridad). */
function esc(t) {
  return String(t ?? "").replace(/[&<>"']/g, c =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

/** 12345 -> "12,345" */
const miles = n => Number(n || 0).toLocaleString("es-MX");

/** Muestra un valor o "Sin registro" en gris si está vacío. */
const valor = v => v ? esc(v) : '<span class="vacio">Sin registro</span>';

/** Muestra el nombre de una persona y, si existe, un botón para buscarla en
 *  Google Contactos del usuario (allí se toca el número para marcar).
 *  Se buscan el primer nombre y el primer apellido, sin títulos (Pbro., Lic.…),
 *  porque así es más probable que coincida con como está guardado el contacto. */
function persona(nombre) {
  if (!nombre) return valor("");
  const TITULOS = /^(pbro|lic|licda|mtro|mtra|dr|dra|ing|prof|profa|p|fr|sr|sra|srita|sor|hno|hna|mons|cngo)\.?$/i;
  const partes = nombre.split(/\s+/).filter(t => !TITULOS.test(t));
  // En nombres mexicanos los dos últimos son apellidos: el primer apellido
  // es el penúltimo (si hay al menos 3 palabras).
  // Primer nombre que no sea inicial ni abreviatura: en "J. Andrés Hurtado Reyna"
  // se usa "Andrés"; en "Ma. Verónica Olvera Reséndiz", "Verónica".
  const nombrePila = partes.slice(0, -2).find(t => !t.endsWith(".")) || partes[0];
  const consulta = partes.length >= 3 ? `${nombrePila} ${partes[partes.length - 2]}` : partes.join(" ");
  return `${esc(nombre)}
    <a class="btn-contacto" target="_blank" rel="noopener"
       href="https://contacts.google.com/search/${encodeURIComponent(consulta)}">👤 Buscar en mis contactos</a>`;
}

/** Convierte un teléfono en enlace tel: para que se marque al tocarlo. */
function telefono(t) {
  if (!t) return valor("");
  const soloDigitos = t.replace(/[^\d+]/g, "");
  return `<a class="tel" href="tel:${soloDigitos}">📞 ${esc(t)}</a>`;
}

/** Variación porcentual 2020 -> 2026 con signo. */
function variacion(a, b) {
  if (!a) return "—";
  const p = (b - a) / a * 100;
  return (p >= 0 ? "+" : "") + p.toFixed(1) + " %";
}

/** Texto sin acentos y en minúsculas, para que el buscador encuentre
 *  "san jose" aunque esté escrito "San José". */
const sinAcentos = t => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

const decanatoDe = idd => DATOS.decanatos.find(d => d.IdD === idd);
const parroquiaDe = idp => DATOS.parroquias.find(p => p.IdP === idp);
const parroquiasDel = idd => DATOS.parroquias.filter(p => p.IdD === idd)
  .sort((a, b) => Number(a.IdP.split("_")[1]) - Number(b.IdP.split("_")[1]));

/** Suma de habitantes de un decanato (= suma de sus parroquias). */
function habitantesDecanato(idd) {
  return parroquiasDel(idd).reduce((s, p) =>
    ({ h20: s.h20 + Number(p.Hab2020), h26: s.h26 + Number(p.Hab2026) }), { h20: 0, h26: 0 });
}

// ---------- 3. Carga de datos ----------
async function cargarDatos() {
  // Se piden los 4 archivos al mismo tiempo (Promise.all) para ir más rápido.
  // 'no-cache' obliga a revisar si hay versión nueva cuando hay internet;
  // sin internet, el service worker (sw.js) entrega la copia guardada.
  const pedir = archivo => fetch(`datos/${archivo}`, { cache: "no-cache" })
    .then(r => { if (!r.ok) throw new Error(archivo); return r; });
  const [dec, par, mis, pol] = await Promise.all([
    pedir("decanatos.csv").then(r => r.text()),
    pedir("parroquias.csv").then(r => r.text()),
    pedir("misas.csv").then(r => r.text()),
    pedir("poligonos.geojson").then(r => r.json()),
  ]);
  DATOS.decanatos = leerCSV(dec).sort((a, b) => Number(a.IdD) - Number(b.IdD));
  DATOS.parroquias = leerCSV(par);
  DATOS.misas = leerCSV(mis);
  DATOS.poligonos = pol;
}


// ---------- 4b. Mapas (Leaflet) ----------
// Cada pantalla que tiene mapa crea uno nuevo; antes se borra el anterior.
let mapaActual = null;
/** Borra el mapa anterior (si lo hay) sin que un error detenga la app. */
function quitarMapa() {
  if (mapaActual) { try { mapaActual.remove(); } catch (e) { /* ya no existía */ } }
  mapaActual = null;
}
/** Límites (rectángulo) que abarcan las parroquias indicadas. */
function limitesDe(ids) {
  return L.geoJSON({ type: "FeatureCollection",
    features: DATOS.poligonos.features.filter(f => ids.has(f.properties.IdP)) }).getBounds();
}
const COLOR = { sel: "#1f8a99", dec: "#5bc4d1", otra: "#9aa3a8", tu: "#2563eb", templo: "#6fa52b" };

/** Crea el mapa base dentro del elemento con id dado.
 *  El fondo (calles) viene de OpenStreetMap y necesita internet; sin señal
 *  se ven solo los polígonos sobre fondo gris. */
function crearMapa(idElemento, limites) {
  quitarMapa();
  const mapa = L.map(idElemento, { zoomControl: true, attributionControl: true, preferCanvas: true });
  // OJO: la vista (zona y zoom) se fija ANTES de dibujar cualquier cosa;
  // Leaflet necesita saber qué zona mostrar para poder dibujar.
  mapa.fitBounds(limites, { padding: [20, 20], animate: false });
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 19, attribution: "© OpenStreetMap",
  }).addTo(mapa);
  mapaActual = mapa;
  return mapa;
}

/** Dibuja polígonos. 'estilo(IdP)' decide el color de cada uno; las que
 *  devuelven null no se dibujan. Al tocar una parroquia se abre su ficha. */
function dibujarParroquias(mapa, estilo, conEtiqueta) {
  const capa = L.geoJSON(DATOS.poligonos, {
    filter: f => estilo(f.properties.IdP) !== null,
    style: f => estilo(f.properties.IdP),
    onEachFeature: (f, capaPol) => {
      const p = parroquiaDe(f.properties.IdP);
      if (!p) return;
      if (conEtiqueta(f.properties.IdP))
        capaPol.bindTooltip(esc(p.NombreCorto), { sticky: true, className: "etiqueta" });
      capaPol.on("click", () => { location.hash = `#/p/${p.IdP}`; });
    },
  }).addTo(mapa);
  return capa;
}

/** Marca el templo con un punto verde. */
function marcarTemplo(mapa, p) {
  L.circleMarker([+p.Latitud, +p.Longitud], {
    radius: 7, color: "#fff", weight: 2, fillColor: COLOR.templo, fillOpacity: 1,
  }).bindTooltip("Templo parroquial", { className: "etiqueta" }).addTo(mapa);
}

/** Marca la ubicación del usuario (punto azul + círculo de precisión). */
function marcarUsuario(mapa, lat, lon, precision) {
  L.circle([lat, lon], { radius: precision, color: COLOR.tu, weight: 1, fillOpacity: .12 }).addTo(mapa);
  L.circleMarker([lat, lon], { radius: 8, color: "#fff", weight: 3, fillColor: COLOR.tu, fillOpacity: 1 })
    .bindTooltip("Tú estás aquí", { className: "etiqueta" }).addTo(mapa);
}

/** Mapa de una parroquia: ella resaltada, las demás en gris claro. */
function mapaParroquia(idp, usuario) {
  const p = parroquiaDe(idp);
  const limites = limitesDe(new Set([idp]));
  if (usuario) limites.extend([usuario.lat, usuario.lon]);
  const mapa = crearMapa("mapa", limites);
  dibujarParroquias(mapa, id => id === idp
      ? { color: COLOR.sel, weight: 3, fillColor: COLOR.sel, fillOpacity: .18 }
      : { color: COLOR.otra, weight: 1, fillOpacity: 0 },
    id => id !== idp);
  marcarTemplo(mapa, p);
  if (usuario) marcarUsuario(mapa, usuario.lat, usuario.lon, usuario.precision);
}

/** Mapa de un decanato: sus parroquias en turquesa, las demás en gris. */
function mapaDecanato(idd) {
  const ids = new Set(parroquiasDel(idd).map(p => p.IdP));
  const mapa = crearMapa("mapa", limitesDe(ids));
  dibujarParroquias(mapa, id => ids.has(id)
      ? { color: COLOR.sel, weight: 2, fillColor: COLOR.dec, fillOpacity: .25 }
      : { color: COLOR.otra, weight: 1, fillOpacity: 0 },
    id => ids.has(id));
}

/** Mapa de "zona compartida": las parroquias que se traslapan y el usuario. */
function mapaZonaCompartida(lista, usuario) {
  const ids = new Set(lista.map(p => p.IdP));
  // Se muestran completas las parroquias que comparten la zona, y el usuario
  const mapa = crearMapa("mapa", limitesDe(ids).extend([usuario.lat, usuario.lon]));
  dibujarParroquias(mapa, id => ids.has(id)
      ? { color: COLOR.sel, weight: 2, fillColor: COLOR.dec, fillOpacity: .22 }
      : { color: COLOR.otra, weight: 1, fillOpacity: 0 }, () => true);
  marcarUsuario(mapa, usuario.lat, usuario.lon, usuario.precision);
}

const NOTA_MAPA = '<p class="nota-mapa">Toca una parroquia del mapa para ver su ficha. Sin internet se ven solo los límites, sin calles.</p>';

// ---------- 4. Pantallas ----------

function pantallaInicio() {
  const filas = DATOS.decanatos.map(d => {
    const n = parroquiasDel(d.IdD).length;
    const h = habitantesDecanato(d.IdD);
    return `<li><a href="#/d/${d.IdD}">
        <span class="num">${d.IdD}</span>
        <span class="info">
          <div class="nombre">${esc(d.Decanato.replace(/^Decanato (de )?/, ""))}</div>
          <div class="detalle">${n} parroquias · ${miles(h.h26)} hab. (2026)</div>
        </span><span class="flecha">›</span></a></li>`;
  }).join("");

  vista.innerHTML = `
    <button class="btn-ubicacion" onclick="location.hash='#/ubicacion'">
      📍 ¿En qué parroquia estoy?
    </button>
    <input id="buscar" class="buscador" type="search"
           placeholder="Buscar parroquia o lugar…" autocomplete="off">
    <ul id="resultados" class="lista"></ul>
    <h2 id="tituloDec">Decanatos (${DATOS.decanatos.length})</h2>
    <ul id="listaDec" class="lista">${filas}</ul>`;

  // Buscador: filtra mientras se escribe (a partir de 2 letras)
  const input = document.getElementById("buscar");
  input.addEventListener("input", () => {
    const q = sinAcentos(input.value.trim());
    const res = document.getElementById("resultados");
    const ocultarDec = q.length >= 2;
    document.getElementById("listaDec").hidden = ocultarDec;
    document.getElementById("tituloDec").hidden = ocultarDec;
    if (!ocultarDec) { res.innerHTML = ""; return; }
    const hallados = DATOS.parroquias.filter(p =>
      sinAcentos(p.Parroquia + " " + p.NombreCorto + " " + p.Parroco).includes(q)).slice(0, 30);
    res.innerHTML = hallados.length
      ? hallados.map(filaParroquia).join("")
      : '<div class="aviso info">No se encontró ninguna parroquia.</div>';
  });
}

/** Una fila de la lista de parroquias (se usa en decanato y buscador). */
function filaParroquia(p) {
  const d = decanatoDe(p.IdD);
  return `<li><a href="#/p/${p.IdP}">
      <span class="num">${p.IdP.replace("_", ".")}</span>
      <span class="info">
        <div class="nombre">${esc(p.NombreCorto)}</div>
        <div class="detalle">${esc(lugarDe(p))} · ${miles(p.Hab2026)} hab.</div>
      </span><span class="flecha">›</span></a></li>`;
}

/** Saca el lugar del nombre largo: "Parroquia de San José, Galindo, Qro., A.R."
 *  -> "Galindo, Qro." (lo que va después de la primera coma, sin "A.R."). */
function lugarDe(p) {
  const partes = p.Parroquia.split(",").slice(1).map(s => s.trim())
    .filter(s => s && !/^A\.?\s?R\.?$/i.test(s));
  return partes.join(", ") || decanatoDe(p.IdD)?.Decanato || "";
}

function pantallaDecanato(idd) {
  const d = decanatoDe(idd);
  if (!d) return pantallaNoEncontrada();
  const ps = parroquiasDel(idd);
  const h = habitantesDecanato(idd);
  vista.innerHTML = `
    <section class="ficha">
      <h1>${esc(d.Decanato)}</h1>
      <p class="sub">Decanato ${d.IdD} de 20</p>
    </section>
    <div id="mapa" class="mapa alto"></div>${NOTA_MAPA}
    <section class="ficha">
      <div class="dato"><div class="etq">Decano</div><div class="val">${persona(d.Decano)}</div></div>
      <div class="dato"><div class="etq">Moderador decanal</div><div class="val">${persona(d.ModeradorDecanal)}</div></div>
    </section>
    <section class="ficha">
      <div class="cifras">
        <div class="cifra"><b>${ps.length}</b><span>Parroquias</span></div>
        <div class="cifra"><b>${miles(h.h20)}</b><span>Habitantes 2020</span></div>
        <div class="cifra verde"><b>${miles(h.h26)}</b><span>Estimado 2026</span></div>
      </div>
    </section>
    <h2>Parroquias</h2>
    <ul class="lista">${ps.map(filaParroquia).join("")}</ul>`;
  mapaDecanato(idd);
}

function pantallaParroquia(idp, usuario) {
  const p = parroquiaDe(idp);
  if (!p) return pantallaNoEncontrada();
  const d = decanatoDe(p.IdD);
  vista.innerHTML = `
    <section class="ficha">
      <h1>${esc(p.NombreCorto)}</h1>
      <p class="sub">${esc(p.Parroquia)}</p>
      <p class="sub" style="margin-top:6px">
        <a href="#/d/${d.IdD}">${esc(d.Decanato)} ›</a></p>
    </section>
    <div id="mapa" class="mapa"></div>${NOTA_MAPA}
    <section class="ficha">
      <div class="dato"><div class="etq">Párroco</div><div class="val">${persona(p.Parroco)}</div></div>
      <div class="dato"><div class="etq">Moderador del Consejo Parroquial</div><div class="val">${persona(p.ModeradorCPP)}</div></div>
      <div class="dato"><div class="etq">Teléfono de la oficina</div><div class="val">${telefono(p.TelOficina)}</div></div>
    </section>
    <section class="ficha">
      <div class="cifras">
        <div class="cifra"><b>${miles(p.Hab2020)}</b><span>Habitantes 2020</span></div>
        <div class="cifra verde"><b>${miles(p.Hab2026)}</b><span>Estimado 2026</span></div>
        <div class="cifra"><b>${variacion(Number(p.Hab2020), Number(p.Hab2026))}</b><span>Variación</span></div>
      </div>
    </section>
    <section class="ficha">
      <div class="etq" style="font-size:.78rem;color:var(--gris);text-transform:uppercase">Horarios de misa</div>
      ${tablaMisas(idp)}
    </section>
    <div class="acciones">
      <a class="btn lleno" target="_blank" rel="noopener"
         href="https://www.google.com/maps/search/?api=1&query=${p.Latitud},${p.Longitud}">
         🗺️ Ir al templo (Google Maps)</a>
    </div>`;
  mapaParroquia(idp, usuario);
}

/** Agrupa las misas por día y lugar: "Domingo: 8:00, 10:00, 12:00". */
function tablaMisas(idp) {
  const ms = DATOS.misas.filter(m => m.IdP === idp);
  if (!ms.length) return '<p class="vacio" style="margin:8px 0 0">Sin registro</p>';
  const grupos = {};
  for (const m of ms) {
    const clave = `${m.Dia}|${m.Lugar || ""}`;
    (grupos[clave] ??= []).push(m.Hora);
  }
  const orden = k => { const [dia, lugar] = k.split("|");
    return DIAS.indexOf(dia) * 10 + (lugar ? 1 : 0); };
  let diaAnterior = "";
  const filas = Object.keys(grupos).sort((a, b) => orden(a) - orden(b)).map(k => {
    const [dia, lugar] = k.split("|");
    const horas = grupos[k].sort().join(", ");
    // El nombre del día solo se escribe en su primera fila (no se repite)
    const etiqueta = dia === diaAnterior ? "" : esc(dia);
    diaAnterior = dia;
    return `<tr><td>${etiqueta}</td><td>${esc(horas)}
      ${lugar ? `<div class="lugar">${esc(lugar)}</div>` : ""}</td></tr>`;
  }).join("");
  return `<table class="misas">${filas}</table>`;
}

function pantallaNoEncontrada() {
  vista.innerHTML = `<div class="aviso error">No se encontró esa página.</div>
    <a class="btn" href="#/">Volver al inicio</a>`;
}

// ---------- 5. Ubicación automática ----------

/** ¿El punto (x = longitud, y = latitud) está dentro del anillo?
 *  Método del "rayo": se traza una línea horizontal desde el punto hacia la
 *  derecha y se cuentan los bordes que cruza. Impar = adentro, par = afuera. */
function dentroDeAnillo(x, y, anillo) {
  let dentro = false;
  for (let i = 0, j = anillo.length - 1; i < anillo.length; j = i++) {
    const [xi, yi] = anillo[i], [xj, yj] = anillo[j];
    const cruza = (yi > y) !== (yj > y) &&
                  x < (xj - xi) * (y - yi) / (yj - yi) + xi;
    if (cruza) dentro = !dentro;
  }
  return dentro;
}

/** Un polígono = anillo exterior + posibles huecos. Está dentro si cae en
 *  el exterior y en ningún hueco. MultiPolygon = varios polígonos. */
function dentroDeGeometria(x, y, geom) {
  const polis = geom.type === "Polygon" ? [geom.coordinates] : geom.coordinates;
  return polis.some(([exterior, ...huecos]) =>
    dentroDeAnillo(x, y, exterior) && !huecos.some(h => dentroDeAnillo(x, y, h)));
}

/** Devuelve TODAS las parroquias que contienen el punto (normalmente una;
 *  dos si se cae en una zona donde los polígonos se traslapan). */
function parroquiasEnPunto(lat, lon) {
  return DATOS.poligonos.features
    .filter(f => dentroDeGeometria(lon, lat, f.geometry))
    .map(f => parroquiaDe(f.properties.IdP))
    .filter(Boolean);
}

function pantallaUbicacion() {
  vista.innerHTML = `<div class="aviso info">📡 Buscando tu ubicación…<br>
    <small>Si el celular lo pide, permite el acceso a la ubicación.</small></div>`;
  if (!("geolocation" in navigator)) {
    vista.innerHTML = '<div class="aviso error">Este celular no permite obtener la ubicación.</div>';
    return;
  }
  navigator.geolocation.getCurrentPosition(
    pos => mostrarResultadoUbicacion(pos.coords),
    err => {
      const motivos = {
        1: "No se dio permiso para usar la ubicación. Actívalo en los ajustes del navegador.",
        2: "No se pudo obtener la ubicación. Revisa que el GPS esté encendido.",
        3: "La búsqueda tardó demasiado. Intenta de nuevo, de preferencia al aire libre.",
      };
      vista.innerHTML = `<div class="aviso error">${motivos[err.code] || err.message}</div>
        <button class="btn-ubicacion" onclick="pantallaUbicacion()">Intentar de nuevo</button>`;
    },
    { enableHighAccuracy: true, timeout: 20000, maximumAge: 30000 }
  );
}

function mostrarResultadoUbicacion({ latitude, longitude, accuracy }) {
  const halladas = parroquiasEnPunto(latitude, longitude);
  const usuario = { lat: latitude, lon: longitude, precision: accuracy };
  const precision = `<small>Precisión del GPS: ± ${Math.round(accuracy)} m</small>`;

  if (halladas.length === 0) {
    vista.innerHTML = `<div class="aviso alerta">Tu ubicación no está dentro de ninguna
      parroquia de la Diócesis de Querétaro.<br>${precision}</div>
      <button class="btn-ubicacion" onclick="pantallaUbicacion()">Intentar de nuevo</button>`;
    return;
  }
  if (halladas.length === 1) {
    // Caso normal: se abre directamente la ficha de la parroquia,
    // con un aviso arriba. 'replace' evita que "atrás" regrese a la búsqueda.
    history.replaceState(null, "", `#/p/${halladas[0].IdP}`);
    pantallaParroquia(halladas[0].IdP, usuario);
    actualizarBotonAtras();
    vista.insertAdjacentHTML("afterbegin",
      `<div class="aviso info">📍 Estás dentro de esta parroquia. ${precision}</div>`);
    return;
  }
  // Zona compartida (traslape de polígonos)
  vista.innerHTML = `<div class="aviso alerta">📍 Estás en una <b>zona compartida</b>:
    este punto pertenece a ${halladas.length} parroquias según el mapa diocesano.<br>${precision}</div>
    <div id="mapa" class="mapa"></div>
    <ul class="lista">${halladas.map(filaParroquia).join("")}</ul>`;
  mapaZonaCompartida(halladas, usuario);
}

// ---------- 6. Navegación ----------

function actualizarBotonAtras() {
  const ruta = location.hash || "#/";
  document.getElementById("btnAtras").hidden = (ruta === "#/" || ruta === "#");
}

function enrutar() {
  const ruta = location.hash || "#/";
  quitarMapa();   // quita el mapa de la pantalla anterior
  let m;
  if ((m = ruta.match(/^#\/d\/(\d+)$/))) pantallaDecanato(m[1]);
  else if ((m = ruta.match(/^#\/p\/(\d+_\d+)$/))) pantallaParroquia(m[1]);
  else if (ruta === "#/ubicacion") pantallaUbicacion();
  else pantallaInicio();
  actualizarBotonAtras();
  window.scrollTo(0, 0);
}

document.getElementById("btnAtras").addEventListener("click", () => {
  if (history.length > 1) history.back(); else location.hash = "#/";
});

// Aviso discreto cuando no hay internet (los datos guardados siguen sirviendo)
function estadoRed() {
  document.getElementById("estadoRed").textContent =
    navigator.onLine ? "" : "Sin conexión · mostrando la última información guardada";
}
addEventListener("online", estadoRed);
addEventListener("offline", estadoRed);

// ---------- 7. Arranque ----------
(async function iniciar() {
  try {
    await cargarDatos();
  } catch (e) {
    vista.innerHTML = `<div class="aviso error">No se pudo cargar la información
      (${esc(e.message)}). Revisa tu conexión e intenta de nuevo.</div>`;
    return;
  }
  addEventListener("hashchange", enrutar);
  estadoRed();
  enrutar();
  // Registrar el service worker: es lo que permite usar la app sin internet.
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js");
})();
