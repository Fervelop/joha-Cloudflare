/* Colores y letras de la página (Página → Colores y letras en el panel).
   Se aplican al compilar: no hay parpadeo ni carga extra en el navegador.
   - paleta lista (data/paletas.json) + colores propios opcionales
   - si un color propio deja un texto ilegible, se usa el de la paleta y se avisa en la compilación
   - solo cambia el catálogo Mujer: las líneas Hombre y Premium conservan sus colores */
"use strict";
const fs = require("fs");
const path = require("path");

const HEX = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;
const CLARO = ["fondo", "tarjetas", "texto", "texto_suave", "rosa_suave", "rosa", "acento", "dorado"];
const OSCURO = ["fondo", "tarjetas", "texto", "texto_suave"];

function hex6(c) {
  c = String(c || "").trim();
  if (!HEX.test(c)) return null;
  if (c.length === 4) c = "#" + c.slice(1).split("").map(x => x + x).join("");
  return c.toUpperCase();
}
function lum(c) {
  const n = parseInt(c.slice(1), 16);
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); });
  return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
}
function contraste(a, b) { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); }
function mezcla(a, b, t) {   // t = cuánto de b
  const A = parseInt(a.slice(1), 16), B = parseInt(b.slice(1), 16);
  const c = [16, 8, 0].map(s => Math.round(((A >> s) & 255) * (1 - t) + ((B >> s) & 255) * t));
  return "#" + c.map(v => v.toString(16).padStart(2, "0")).join("").toUpperCase();
}

/* combina paleta + colores propios y revisa que todo se pueda leer */
function resolver(tema, paletas) {
  const avisos = [];
  const base = paletas.paletas[tema.paleta] || paletas.paletas.joha;
  const claro = Object.assign({}, base.claro), oscuro = Object.assign({}, base.oscuro);
  if (tema.personalizar === true) {
    for (const [modo, campos, destino] of [["claro", CLARO, claro], ["oscuro", OSCURO, oscuro]]) {
      const propios = tema[modo] || {};
      for (const k of campos) { const c = hex6(propios[k]); if (c) destino[k] = c; }
    }
  }
  // reglas de lectura (WCAG): texto ≥ 4.5, texto suave ≥ 3.5, botones ≥ 4.5
  const reglas = [
    ["claro", "texto", "fondo", 4.5, "Texto sobre el fondo (modo claro)"],
    ["claro", "texto", "tarjetas", 4.5, "Texto sobre las tarjetas (modo claro)"],
    ["claro", "texto_suave", "fondo", 3.5, "Texto suave sobre el fondo (modo claro)"],
    ["oscuro", "texto", "fondo", 4.5, "Texto sobre el fondo (modo oscuro)"],
    ["oscuro", "texto", "tarjetas", 4.5, "Texto sobre las tarjetas (modo oscuro)"],
    ["oscuro", "texto_suave", "fondo", 3.5, "Texto suave sobre el fondo (modo oscuro)"]
  ];
  for (const [modo, a, b, min, nombre] of reglas) {
    const M = modo === "claro" ? claro : oscuro, P = modo === "claro" ? base.claro : base.oscuro;
    if (contraste(M[a], M[b]) < min) {
      avisos.push(`${nombre}: contraste ${contraste(M[a], M[b]).toFixed(1)} (mínimo ${min}). Se usó el color de la paleta.`);
      M[a] = P[a]; M[b] = P[b];
    }
  }
  // botón principal: color de fondo de la página sobre «texto»; botón rosa: «texto» sobre «rosa»
  if (contraste(claro.fondo, claro.texto) < 4.5) avisos.push("Los botones principales podrían leerse con dificultad.");
  if (contraste(claro.texto, claro.rosa) < 3) {
    avisos.push("El texto sobre los botones rosados (modo oscuro) podría leerse con dificultad: se usó el rosa de la paleta.");
    claro.rosa = base.claro.rosa;
  }
  return { claro, oscuro, avisos };
}

function fuente(lista, nombre, porDefecto) { return lista[nombre] ? nombre : porDefecto; }

function css(tema, paletas) {
  const { claro: c, oscuro: o, avisos } = resolver(tema, paletas);
  const F = paletas.fuentes;
  const ft = fuente(F.titulos, tema.fuente_titulos, "Bodoni Moda");
  const fm = fuente(F.manuscrita, tema.fuente_manuscrita, "Pinyon Script");
  const fx = fuente(F.texto, tema.fuente_texto, "Jost");
  const enlace = "https://fonts.googleapis.com/css2?" + [F.titulos[ft], F.texto[fx], F.manuscrita[fm]].map(f => "family=" + f).join("&") + "&display=swap";
  const reglas =
`/* Colores y letras (Página → Colores y letras) */
:root{--serif:"${ft}",Didot,"Times New Roman",serif;--script:"${fm}",cursive;--sans:"${fx}",system-ui,sans-serif}
:root:not([data-linea]){
  --blanco:${c.fondo};--bg:${c.fondo};--surface:${c.tarjetas};--vino:${c.texto};--ink:${c.texto};--ink-soft:${c.texto_suave};
  --rosa-suave:${c.rosa_suave};--rosa:${c.rosa};--rosa-acento:${c.acento};--dorado:${c.dorado};
  --band-bg:${c.texto};--band-ink:${c.rosa_suave};--on-vino:${c.fondo};--on-rosa:${c.texto}}
:root:not([data-linea])[data-theme="dark"]{
  --bg:${o.fondo};--surface:${o.tarjetas};--ink:${o.texto};--ink-soft:${o.texto_suave};
  --band-bg:${mezcla(o.fondo, "#000000", 0.28)};--band-ink:${o.texto};--rosa-suave:${mezcla(o.fondo, c.rosa, 0.12)};--on-rosa:${c.texto}}`;
  return { reglas, enlace, colorOscuro: o.fondo, avisos, fuentes: [ft, fm, fx] };
}

/* aplica el tema a index.html; si el tema es el original, no cambia nada */
function aplicar(html, raiz) {
  let tema = {}, paletas;
  try { paletas = JSON.parse(fs.readFileSync(path.join(raiz, "data", "paletas.json"), "utf8")); } catch (e) { return { html, avisos: ["No se encontró data/paletas.json"] }; }
  try { tema = JSON.parse(fs.readFileSync(path.join(raiz, "data", "tema.json"), "utf8")) || {}; } catch (e) { tema = {}; }
  const r = css(tema, paletas);
  const original = (tema.paleta || "joha") === "joha" && tema.personalizar !== true &&
    r.fuentes.join("|") === "Bodoni Moda|Pinyon Script|Jost";
  if (original) return { html, avisos: r.avisos };
  let out = html.replace(/<link href="https:\/\/fonts\.googleapis\.com\/css2\?[^"]*" rel="stylesheet">/, `<link href="${r.enlace.replace(/&/g, "&amp;")}" rel="stylesheet">`);
  out = out.replace(/<meta name="theme-color" content="[^"]*">/, `<meta name="theme-color" content="${r.colorOscuro}">`);
  out = out.replace("</head>", `<style id="tema-colores">\n${r.reglas}\n</style>\n</head>`);
  if (!out.includes('id="tema-colores"')) throw new Error("No se pudo aplicar el tema");
  return { html: out, avisos: r.avisos };
}

module.exports = { aplicar, css, resolver, contraste };
