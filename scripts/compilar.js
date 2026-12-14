/* Une las fichas del panel en los archivos que lee la página.
   - content/tipos/*.json     -> <salida>/data/tipos.json
   - content/productos/*.json -> <salida>/data/productos.json
   Lo usa scripts/build.js en cada publicación. Uso directo: node scripts/compilar.js [carpeta-salida] */
"use strict";
const fs = require("fs");
const path = require("path");

const RAIZ = path.join(__dirname, "..");
const SALIDA = path.resolve(process.argv[2] || path.join(RAIZ, "dist"));
const leerCarpeta = dir => {
  const d = path.join(RAIZ, dir);
  if (!fs.existsSync(d)) return [];
  return fs.readdirSync(d).filter(f => f.endsWith(".json")).sort().map(f => {
    try { return { slug: f.replace(/\.json$/, ""), datos: JSON.parse(fs.readFileSync(path.join(d, f), "utf8")) }; }
    catch (e) { console.warn(`Archivo con formato inválido omitido: ${dir}/${f}`); return null; }
  }).filter(Boolean);
};
// Rutas de imagen propias del sitio (se aceptan nombres con mayúsculas, espacios codificados, etc.)
const IMG = /^\/images\/[^"'<>?#\\]+\.(png|jpe?g|webp|avif|gif)$/i;
const MATERIALES = new Set(["rodio", "plata", "oro"]);
const okImg = s => typeof s === "string" && IMG.test(s) && !s.includes("..");
const num = (v, d) => (Number.isFinite(Number(v)) ? Number(v) : d);

/* ---------- tipos ---------- */
const tipos = leerCarpeta("content/tipos").map(({ slug, datos }) => ({
  slug,
  nombre: String(datos.nombre || slug).trim().slice(0, 40),
  etiqueta: String(datos.etiqueta || datos.nombre || slug).trim().slice(0, 60),
  orden: num(datos.orden, 999)
}));
const porSlug = new Map(tipos.map(t => [t.slug, t]));

/* Nombres con formato parejo en la página: «ARETES CUADRADOS NEGROS» y «Aretes de cruces»
   se muestran como «Aretes Cuadrados Negros» y «Aretes de Cruces». En el panel quedan como los escribiste. */
const MENORES = new Set(["de", "del", "la", "las", "el", "los", "y", "e", "o", "u", "con", "en", "a", "al", "por", "para", "sin"]);
function nombreBonito(n) {
  return String(n).replace(/\*/g, "").replace(/\s+/g, " ").trim().split(" ").map((w, i) => {
    if (/\d/.test(w)) return w.toUpperCase();                 // 18K, 3, 2x
    const b = w.toLocaleLowerCase("es-CO");
    if (i > 0 && MENORES.has(b)) return b;
    return b.charAt(0).toLocaleUpperCase("es-CO") + b.slice(1);
  }).join(" ");
}

/* ---------- productos ---------- */
const productos = [];
let omitidos = 0, sinTipo = 0;
let borradores = 0;
for (const { slug, datos: p } of leerCarpeta("content/productos")) {
  // inactiva: subida pero aún no visible (no entra al catálogo, ni a su página, ni al sitemap)
  if (p.inactivo === true || p.borrador === true) { borradores++; continue; }
  const nombre = nombreBonito(String(p.nombre || "").trim().slice(0, 60));
  if (!nombre || !okImg(p.image)) {
    omitidos++;
    console.warn(`Producto omitido (${slug}): falta el nombre o la foto principal no es válida (${p.image || "vacía"}).`);
    continue;
  }
  let tipo = String(p.tipo || "");
  if (!porSlug.has(tipo)) {
    sinTipo++;
    console.warn(`Producto «${nombre}» con tipo desconocido («${tipo}»): se muestra en «Otros».`);
    tipo = "otros";
  }
  const extra = (Array.isArray(p.galeria) ? p.galeria : [])
    .map(g => (g && typeof g === "object" ? g.foto : g))
    .filter(okImg);
  productos.push({
    id: slug,
    nombre, tipo,
    // Material: rodio, plata u oro (baño en oro). Premium = plata o baño en oro.
    // Piezas antiguas sin material: rodio, salvo las que estaban marcadas Premium.
    material: MATERIALES.has(p.material) ? p.material : (p.premium === true ? "" : "rodio"),
    premium: MATERIALES.has(p.material) ? p.material !== "rodio" : p.premium === true,
    regalo: p.regalo === true,
    // fecha de llegada (AAAA-MM-DD): las piezas recientes muestran «Nuevo»
    fecha: /^\d{4}-\d{2}-\d{2}/.test(String(p.fecha || "")) ? String(p.fecha).slice(0, 10) : "",
    para: ["mujer", "hombre", "unisex"].includes(p.para) ? p.para : "mujer",
    foto: p.image,
    fotos: [p.image, ...extra].slice(0, 6),
    agotado: p.agotado === true,
    // «No se vuelve a traer»: sale del catálogo; su página sigue y sugiere piezas parecidas
    descontinuada: p.descontinuada === true,
    destacado: p.destacado === true,
    // foto sin fondo (PNG/WebP transparente) para la portada; opcional
    ...(okImg(p.foto_portada) ? { portada: p.foto_portada } : {}),
    orden: num(p.orden, 999)
  });
}
if (sinTipo && !porSlug.has("otros")) tipos.push({ slug: "otros", nombre: "Otros", etiqueta: "Otros", orden: 9999 });

productos.sort((a, b) => a.orden - b.orden || a.nombre.localeCompare(b.nombre, "es"));
productos.forEach(p => delete p.orden);
tipos.sort((a, b) => a.orden - b.orden || a.nombre.localeCompare(b.nombre, "es"));
tipos.forEach(t => delete t.orden);

fs.mkdirSync(path.join(SALIDA, "data"), { recursive: true });
fs.writeFileSync(path.join(SALIDA, "data", "tipos.json"), JSON.stringify({ tipos }, null, 2) + "\n");
fs.writeFileSync(path.join(SALIDA, "data", "productos.json"), JSON.stringify({ productos }, null, 2) + "\n");
if (borradores) console.log(`${borradores} ${borradores === 1 ? "producto inactivo (no se publica)" : "productos inactivos (no se publican)"}.`);
console.log(`Catálogo compilado: ${productos.length} productos en ${tipos.length} tipos` +
  (omitidos ? `, ${omitidos} omitidos` : "") + (sinTipo ? `, ${sinTipo} sin tipo` : "") + ".");
