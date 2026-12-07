/* Construye el sitio en dist/ para Cloudflare Pages.
   - copia public/ (página, panel, fotos, textos y ajustes)
   - compila el catálogo (tipos y productos) en dist/data/
   - completa la dirección del sitio en las etiquetas para compartir, robots y sitemap
   Comando de compilación en Cloudflare: npm run build   ·   Carpeta de salida: dist */
"use strict";
const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");

const RAIZ = path.join(__dirname, "..");
const DIST = path.join(RAIZ, "dist");
const SITE_URL = String(process.env.SITE_URL || "https://joha-jw.pages.dev").replace(/\/+$/, "");
if (!/^https:\/\/[a-z0-9.-]+$/i.test(SITE_URL)) throw new Error(`SITE_URL no válida: ${SITE_URL}`);

fs.rmSync(DIST, { recursive: true, force: true });
fs.cpSync(path.join(RAIZ, "public"), DIST, { recursive: true });

execFileSync(process.execPath, [path.join(__dirname, "compilar.js"), DIST], { stdio: "inherit" });

const reemplazar = f => {
  const p = path.join(DIST, f);
  fs.writeFileSync(p, fs.readFileSync(p, "utf8").replace(/%%SITE_URL%%/g, SITE_URL));
};
reemplazar("index.html");
// colores y letras elegidos en el panel (Página → Colores y letras)
{
  const p = path.join(DIST, "index.html");
  const r = require("./tema.js").aplicar(fs.readFileSync(p, "utf8"), DIST);
  fs.writeFileSync(p, r.html);
  r.avisos.forEach(a => console.warn("Aviso de colores: " + a));
}
// /catalogo/: la misma página mostrando solo el catálogo completo (paginación, filtros y búsqueda en la dirección)
{
  const inicio = fs.readFileSync(path.join(DIST, "index.html"), "utf8");
  const cat = inicio
    .replace(/<html([^>]*)>/, '<html$1 data-pagina="catalogo">')
    .replace(/<title>[^<]*<\/title>/, "<title>Catálogo · JOHA Joyería</title>")
    .replace(/(<meta property="og:url" content=")[^"]*"/, `$1${SITE_URL}/catalogo/"`)
    .replace(/(<meta property="og:title" content=")[^"]*"/, "$1Catálogo · JOHA Joyería\"");
  if (!cat.includes('data-pagina="catalogo"')) throw new Error("No se pudo crear /catalogo/");
  fs.mkdirSync(path.join(DIST, "catalogo"), { recursive: true });
  fs.writeFileSync(path.join(DIST, "catalogo", "index.html"), cat);
}
fs.writeFileSync(path.join(DIST, "robots.txt"), `User-agent: *\nDisallow: /admin/\n\nSitemap: ${SITE_URL}/sitemap.xml\n`);
fs.writeFileSync(path.join(DIST, "sitemap.xml"),
  `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>${SITE_URL}/</loc></url><url><loc>${SITE_URL}/catalogo/</loc></url></urlset>\n`);

console.log(`Sitio listo en dist/ para ${SITE_URL}`);
