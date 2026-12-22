# Infodd · Información Diocesana Digital

App para celular (PWA) del ORAP — Vicaría Episcopal de Pastoral, Diócesis de Querétaro.
Consulta de los 20 decanatos y 135 parroquias: decano, moderador decanal, párroco,
moderador del CPP, teléfono de oficina, horarios de misa, habitantes 2020 y 2026,
ubicación del templo en Google Maps y detección automática de la parroquia por GPS.

Usuarios: Obispo, vicarios generales y vicarios episcopales.
Edición de datos: solo el equipo ORAP, con el Infodd Editor (desde una PC).

## Archivos

| Archivo | Qué es |
|---|---|
| `index.html` | La página de la app |
| `app.js` | Toda la lógica (pantallas, buscador, ubicación) |
| `estilos.css` | Colores y diseño |
| `sw.js` | Service worker: permite usarla sin internet |
| `manifest.json` | Permite instalarla como app |
| `iconos/` | Logo e íconos (logo oficial del ORAP; íconos generados a partir de él) |
| `datos/decanatos.csv` | IdD, Decanato, Decano, ModeradorDecanal |
| `datos/parroquias.csv` | IdP, IdD, Parroquia, NombreCorto, Parroco, ModeradorCPP, TelOficina, Hab2020, Hab2026, Latitud, Longitud |
| `datos/misas.csv` | IdP, Dia, Hora, Lugar (Lugar vacío = templo parroquial) |
| `datos/poligonos.geojson` | Polígonos de las 135 parroquias (simplificados a 8 m) |

## Fuentes de los datos iniciales (dic 2026)

- PxD_con_decanos_y_parrocos.xlsx — catálogo y decanos
- Parroquias Denue ARs.csv — ubicación de los templos (sin Catedral; cruzado por nombre)
- Poblacion_Diocesis_Queretaro_2020_2026_2035.xlsx — hoja "Parroquias"
- Polígonos_Parroquiales_22-12-26.geojson — capa corregida (19_2/19_3 y 16_2/16_5)

## Notas

- Al cambiar `index.html`, `app.js` o `estilos.css`, subir el número de `VERSION` en `sw.js`
  para que los celulares descarguen la versión nueva.
- Los cambios en `datos/` no necesitan cambiar la versión: la app los busca primero en internet.
- Días válidos en `misas.csv`: Domingo, Lunes, Martes, Miércoles, Jueves, Viernes, Sábado. Hora en formato 24 h (08:00, 19:30).
