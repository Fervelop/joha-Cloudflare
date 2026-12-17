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
reemplazar(path.join("privacidad", "index.html"));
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
    .replace(/<title>[^<]*<\/title>/, "<title>Catálogo de aretes, collares, cadenas y pulseras · JOHA Joyería</title>")
    .replace(/(<meta name="description" content=")[^"]*"/, "$1Catálogo completo de accesorios y joyería JOHA: aretes, collares, cadenas, pulseras y sets con baño de rodio, plata y oro. Pide por WhatsApp con envíos en Colombia.\"")
    .replace(/(<link rel="canonical" href=")[^"]*"/, `$1${SITE_URL}/catalogo/"`)
    .replace(/(<meta property="og:url" content=")[^"]*"/, `$1${SITE_URL}/catalogo/"`)
    .replace(/(<meta property="og:title" content=")[^"]*"/, "$1Catálogo · JOHA Joyería\"")
    // un solo título principal (h1) por página: en el catálogo es «Catálogo», no el logo de la portada (que aquí está oculta)
    .replace(/<h1>(<svg class="logo-full"[\s\S]*?<\/span>)<\/h1>/, '<div class="h1-portada">$1</div>')
    .replace('<h2>Catálogo</h2>', '<h1 class="h2-cat">Catálogo</h1>');
  if (!cat.includes('data-pagina="catalogo"')) throw new Error("No se pudo crear /catalogo/");
  fs.mkdirSync(path.join(DIST, "catalogo"), { recursive: true });
  fs.writeFileSync(path.join(DIST, "catalogo", "index.html"), cat);
}
// /catalogo/<pieza>/: una página por pieza (Google la conoce por separado y al compartirla sale su foto)
const piezas = [];
{
  const html = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const base = fs.readFileSync(path.join(DIST, "catalogo", "index.html"), "utf8");
  const { productos } = JSON.parse(fs.readFileSync(path.join(DIST, "data", "productos.json"), "utf8"));
  const { tipos } = JSON.parse(fs.readFileSync(path.join(DIST, "data", "tipos.json"), "utf8"));
  const TIPO = Object.fromEntries(tipos.map(t => [t.slug, t.nombre]));
  const MAT = { rodio: "Rodio", plata: "Plata", oro: "Baño en oro" };
  for (const p of productos) {
    if (!/^[a-z0-9-]+$/.test(p.id)) continue;      // solo direcciones limpias
    const url = `${SITE_URL}/catalogo/${p.id}/`;
    const foto = SITE_URL + encodeURI(decodeURI(p.foto));
    const cat = [TIPO[p.tipo], MAT[p.material]].filter(Boolean).join(" · ");
    const desc = `${p.nombre}${cat ? " · " + cat : ""}. Accesorios y joyería JOHA en Colombia: pídela por WhatsApp y gana sellos con «Soy cliente».`;
    // datos estructurados: el precio y la disponibilidad (oferta) los completa la página al cargar el inventario
    const ld = {
      "@context": "https://schema.org", "@type": "Product", "@id": url + "#pieza", name: p.nombre, image: p.fotos.map(f => SITE_URL + encodeURI(decodeURI(f))),
      brand: { "@type": "Brand", name: "JOHA" }, category: TIPO[p.tipo] || undefined, material: MAT[p.material] || undefined, url, description: desc, sku: p.id
    };
    const migas = {
      "@context": "https://schema.org", "@type": "BreadcrumbList", itemListElement: [
        { "@type": "ListItem", position: 1, name: "Inicio", item: SITE_URL + "/" },
        { "@type": "ListItem", position: 2, name: "Catálogo", item: SITE_URL + "/catalogo/" },
        { "@type": "ListItem", position: 3, name: p.nombre, item: url }]
    };
    const ficha = `<article class="ficha" id="ficha" aria-labelledby="ficha-t">
        <nav class="migas ficha-migas" aria-label="Estás en"><a href="/">Inicio</a><span aria-hidden="true">›</span><a href="/catalogo/">Catálogo</a><span aria-hidden="true">›</span><span aria-current="page">${html(p.nombre)}</span></nav>
        <div class="ficha-in">
          <div class="ficha-foto-col"><button type="button" class="ficha-foto" id="ficha-foto" aria-label="Ver ${html(p.nombre)} de cerca"><img src="${html(encodeURI(decodeURI(p.foto)))}" alt="${html(p.nombre)}, JOHA" decoding="async" fetchpriority="high"></button></div>
          <div class="ficha-txt">
            <p class="ficha-cat">${html(cat)}</p>
            <h1 id="ficha-t">${html(p.nombre)}</h1>
            <p class="ficha-precio" id="ficha-precio"></p>
            <p class="ficha-estado" id="ficha-estado" hidden></p>
            <div class="ficha-acc" id="ficha-acc"></div>
          </div>
        </div>
        <section class="ficha-pare" id="ficha-pare" aria-labelledby="ficha-pare-t" hidden><h2 id="ficha-pare-t">También te puede gustar</h2><ul class="grid" id="ficha-grid"></ul></section>
      </article>`;
    let pag = base
      .replace(/<html([^>]*)data-pagina="catalogo"/, `<html$1data-pagina="catalogo" data-pieza="${p.id}"`)
      .replace(/<title>[^<]*<\/title>/, `<title>${html(p.nombre)} · JOHA Joyería</title>`)
      .replace(/(<meta name="description" content=")[^"]*"/, `$1${html(desc)}"`)
      .replace(/(<meta property="og:title" content=")[^"]*"/, `$1${html(p.nombre)} · JOHA"`)
      .replace(/(<meta property="og:description" content=")[^"]*"/, `$1${html(desc)}"`)
      .replace(/(<meta property="og:url" content=")[^"]*"/, `$1${url}"`)
      .replace(/(<meta property="og:image" content=")[^"]*"/, `$1${html(foto)}"`)
      .replace(/<meta property="og:image:width"[^>]*>\s*<meta property="og:image:height"[^>]*>\s*/, "")
      .replace(/(<meta property="og:image:alt" content=")[^"]*"/, `$1${html(p.nombre)}"`)
      .replace(/(<link rel="canonical" href=")[^"]*"/, `$1${url}"`)
      .replace('<h1 class="h2-cat">Catálogo</h1>', '<h2>Catálogo</h2>')
      .replace("</head>", `<script type="application/ld+json" id="ld-pieza">${JSON.stringify(ld).replace(/</g, "\\u003c")}</script>\n<script type="application/ld+json">${JSON.stringify(migas).replace(/</g, "\\u003c")}</script>\n</head>`)
      .replace(/(<section class="catalog" id="catalogo">\s*<div class="wrap">)/, `$1\n      ${ficha}`);
    if (!pag.includes('id="ficha"') || !pag.includes(`data-pieza="${p.id}"`)) throw new Error(`No se pudo crear la página de ${p.id}`);
    fs.mkdirSync(path.join(DIST, "catalogo", p.id), { recursive: true });
    fs.writeFileSync(path.join(DIST, "catalogo", p.id, "index.html"), pag);
    if (!p.descontinuada) piezas.push({ url, foto, nombre: p.nombre });
  }
}
fs.writeFileSync(path.join(DIST, "robots.txt"), `User-agent: *\nDisallow: /admin/\nDisallow: /cliente/\n\nSitemap: ${SITE_URL}/sitemap.xml\n`);
// mapa del sitio para Google: inicio, catálogo, cada pieza (con su foto) y la política de datos
{
  const hoy = new Date().toISOString().slice(0, 10);
  const x = s => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const urls = [
    `<url><loc>${SITE_URL}/</loc><lastmod>${hoy}</lastmod><changefreq>weekly</changefreq><priority>1.0</priority></url>`,
    `<url><loc>${SITE_URL}/catalogo/</loc><lastmod>${hoy}</lastmod><changefreq>daily</changefreq><priority>0.9</priority></url>`,
    ...piezas.map(p => `<url><loc>${x(p.url)}</loc><lastmod>${hoy}</lastmod><priority>0.7</priority><image:image><image:loc>${x(p.foto)}</image:loc><image:title>${x(p.nombre)}</image:title></image:image></url>`),
    `<url><loc>${SITE_URL}/privacidad/</loc><priority>0.2</priority></url>`
  ];
  fs.writeFileSync(path.join(DIST, "sitemap.xml"),
    `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">\n${urls.join("\n")}\n</urlset>\n`);
}

console.log(`Sitio listo en dist/ para ${SITE_URL} (${piezas.length} páginas de piezas)`);
