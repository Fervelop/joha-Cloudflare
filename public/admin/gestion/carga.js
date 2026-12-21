/* Carga rápida de productos (Gestión JOHA).
   - Varias fotos a la vez y/o importación desde Excel (.xlsx) o CSV.
   - Cada pieza se completa en una tabla; hay valores comunes para todo el lote.
   - «Publicar todo» crea todas las fichas y fotos en UN solo commit de GitHub
     (una sola publicación en Cloudflare) y luego registra su inventario. */
(function () {
  "use strict";
  const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const norm = s => String(s == null ? "" : s).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
  const slugify = s => norm(s).replace(/ñ/g, "n").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);
  const PARA = [["mujer", "Mujer"], ["hombre", "Hombre"], ["unisex", "Unisex"]];
  const MAT = [["rodio", "Rodio"], ["plata", "Plata"], ["oro", "Baño en oro"]];
  const MAX_LADO = 1200, MAX_FILAS = 60, MAX_EXTRAS = 5;   // 1200 px: igual de nítido en celular, ~40 % más liviano

  let C = null;           // contexto de gestion.js
  let filas = [];         // { id, archivo, base, foto(File|null), url, extras[{foto,url,archivo}], esperaExtras[bases], nombre, tipo, para, material, stock, costo, precio, minimo, destacado, regalo, error }
  let lote = { tipo: "", para: "mujer", material: "rodio", stock: "", costo: "", precio: "", minimo: "", regalo: false, activo: true };
  let borr = { estado: "nada", lista: [], sel: new Set(), error: "" };   // piezas inactivas ya subidas (se leen de GitHub)
  let seq = 0, ocupado = false;

  /* ---------- utilidades de datos ---------- */
  const tipos = () => Object.entries(C.E.tipos).map(([slug, nombre]) => [slug, nombre]);
  function buscarOpcion(valor, opciones) {
    const v = norm(valor);
    if (!v) return "";
    const o = opciones.find(([slug, nombre]) => norm(slug) === v || norm(nombre) === v) ||
      opciones.find(([slug, nombre]) => norm(nombre).startsWith(v) || v.startsWith(norm(nombre)));
    return o ? o[0] : "";
  }
  const siNo = v => ["si", "sí", "x", "1", "true", "verdadero", "yes"].includes(norm(v));
  /* números del Excel o escritos: «25.000», «25,000», «$ 25 000» y 25000 son veinticinco mil; «12,5» es doce y medio */
  const numero = v => {
    let s = String(v == null ? "" : v).replace(/[$\s]/g, "");
    if (s === "") return "";
    if (/^\d{1,3}([.,]\d{3})+$/.test(s)) s = s.replace(/[.,]/g, "");
    else s = s.replace(/\.(?=\d{3}(\D|$))/g, "").replace(",", ".");
    return Number.isFinite(+s) && +s >= 0 ? String(Math.round(+s)) : "x";
  };
  const leerCampo = el => el.hasAttribute("data-pesos") ? (JohaPesos.leer(el.value) == null ? "" : String(JohaPesos.leer(el.value))) : (el.type === "number" ? numero(el.value) : el.value);
  const baseArchivo = n => norm(String(n || "").replace(/\.[^.]+$/, "")).replace(/[^a-z0-9]+/g, "");
  function nombreSugerido(archivo) {
    const b = String(archivo || "").replace(/\.[^.]+$/, "");
    if (/^(whatsapp|img|image|imagen|dsc|photo|foto|pxl|screenshot|captura)[\s_-]?/i.test(b) || /^\d+$/.test(b)) return "";
    const t = b.replace(/[_-]+/g, " ").replace(/\s+/g, " ").replace(/\bjoha\b/ig, "").trim();
    return t ? t.charAt(0).toUpperCase() + t.slice(1).toLowerCase() : "";
  }
  const hoyISO = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
  function nuevaFila(datos) {
    return Object.assign({ id: ++seq, archivo: "", base: "", foto: null, url: "", extras: [], esperaExtras: [], sinFondo: null, esperaSinFondo: "", nombre: "", tipo: lote.tipo, para: lote.para, material: lote.material,
      stock: lote.stock, costo: lote.costo, precio: lote.precio, minimo: lote.minimo, destacado: false, regalo: lote.regalo, activo: lote.activo, error: "" }, datos);
  }

  /* ---------- fotos ---------- */
  /* «aretes-flor-2.jpg», «aretes flor (3).jpg» o «aretes_flor_4.png» son fotos extra de «aretes-flor.jpg» */
  function raizExtra(nombre) {
    const b = String(nombre || "").replace(/\.[^.]+$/, "");
    const m = b.match(/^(.*?\S)(?:[\s_-]+\(?|\s*\()(\d{1,2})\)?$/);
    return m && +m[2] >= 2 ? baseArchivo(m[1]) : "";
  }
  function ponerExtra(fila, f) {
    if (fila.extras.length >= MAX_EXTRAS) return false;
    fila.extras.push({ foto: f, url: URL.createObjectURL(f), archivo: f.name });
    return true;
  }
  /* «aretes-flor-sin-fondo.png» o «aretes-flor-portada.png» es la foto sin fondo de «aretes-flor.jpg» (solo para la portada) */
  function raizSinFondo(nombre) {
    const b = String(nombre || "").replace(/\.[^.]+$/, "");
    const m = b.match(/^(.*?\S)[\s_-]*(?:\(?\s*(?:sin[\s_-]*fondo|portada)\s*\)?)$/i);
    return m ? baseArchivo(m[1]) : "";
  }
  function ponerSinFondo(fila, f) {
    if (fila.sinFondo) URL.revokeObjectURL(fila.sinFondo.url);
    fila.sinFondo = { foto: f, url: URL.createObjectURL(f), archivo: f.name };
    if (/jpe?g$/i.test(f.type)) C.toast(`«${f.name}» es JPG: esas fotos no tienen fondo transparente. Para la portada usa PNG sin fondo.`, true);
  }
  const soltarUrls = r => { if (r.url) URL.revokeObjectURL(r.url); (r.extras || []).forEach(x => URL.revokeObjectURL(x.url)); if (r.sinFondo) URL.revokeObjectURL(r.sinFondo.url); };
  function agregarFotos(lista) {
    // primero las fotos principales, después las extra (así la extra encuentra su pieza aunque vengan juntas)
    const secundaria = f => (raizExtra(f.name) || raizSinFondo(f.name) ? 1 : 0);
    const archivos = [...lista].filter(f => f && f.type !== undefined).sort((a, b) => secundaria(a) - secundaria(b));
    let nuevas = 0, extras = 0, sinFondo = 0, sinCupo = 0, malas = [];
    for (const f of archivos) {
      if (!/^image\/(jpeg|png|webp)$/i.test(f.type)) { malas.push(f.name); continue; }
      const base = baseArchivo(f.name);
      // foto sin fondo para la portada: la pide el Excel (columna «Foto sin fondo») o su nombre termina en -sin-fondo / -portada
      const rsf = raizSinFondo(f.name);
      const duenaSf = filas.find(r => r.esperaSinFondo && r.esperaSinFondo === base) || (rsf && filas.find(r => r.base === rsf && (r.foto || r.archivo)));
      if (duenaSf) { ponerSinFondo(duenaSf, f); sinFondo++; continue; }
      // foto extra: la pide el Excel (columna «Fotos extra») o su nombre termina en -2, -3, (2)…
      const deExcel = filas.find(r => r.esperaExtras.includes(base));
      const raiz = raizExtra(f.name), duenaFila = deExcel || (raiz && filas.find(r => r.base === raiz && (r.foto || r.archivo)));
      if (duenaFila) { if (ponerExtra(duenaFila, f)) extras++; else sinCupo++; continue; }
      // si una fila del Excel espera esta foto, se la asigna
      let fila = filas.find(r => !r.foto && r.base && r.base === base);
      if (!fila) {
        if (filas.length >= MAX_FILAS) { C.toast(`Máximo ${MAX_FILAS} productos por carga.`, true); break; }
        fila = nuevaFila({ nombre: nombreSugerido(f.name) });
        filas.push(fila); nuevas++;
      }
      if (fila.url) URL.revokeObjectURL(fila.url);
      fila.foto = f; fila.archivo = f.name; fila.base = base; fila.url = URL.createObjectURL(f);
    }
    if (sinCupo) C.toast(`${sinCupo} ${sinCupo === 1 ? "foto extra no cupo" : "fotos extra no cupieron"}: cada pieza lleva la principal y hasta ${MAX_EXTRAS} más.`, true);
    if (malas.length) C.toast(`No se pueden usar: ${malas.slice(0, 3).join(", ")}${malas.length > 3 ? "…" : ""}. Usa JPG, PNG o WebP (las HEIC del iPhone, expórtalas como JPG).`, true);
    pintar();
    if (nuevas || extras || sinFondo) C.toast([nuevas ? `${nuevas} ${nuevas === 1 ? "pieza nueva" : "piezas nuevas"}` : "", extras ? `${extras} ${extras === 1 ? "foto extra" : "fotos extra"}` : "",
      sinFondo ? `${sinFondo} ${sinFondo === 1 ? "foto sin fondo" : "fotos sin fondo"} para la portada` : ""].filter(Boolean).join(", ").replace(/, ([^,]*)$/, " y $1") + ".");
  }
  async function optimizar(file) {
    const bmp = await createImageBitmap(file);
    const k = Math.min(1, MAX_LADO / Math.max(bmp.width, bmp.height));
    const c = document.createElement("canvas");
    c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
    bmp.close && bmp.close();
    const blob = await new Promise(r => c.toBlob(r, "image/webp", 0.84));
    if (!blob) throw new Error("No se pudo procesar la foto " + file.name);
    return blob;
  }
  const aBase64 = blob => new Promise((ok, mal) => {
    const r = new FileReader();
    r.onload = () => ok(String(r.result).split(",")[1]);
    r.onerror = () => mal(new Error("No se pudo leer la foto."));
    r.readAsDataURL(blob);
  });

  /* ---------- Excel (.xlsx) y CSV, sin librerías externas ---------- */
  async function leerZip(buf) {
    const dv = new DataView(buf), u8 = new Uint8Array(buf);
    let fin = -1;
    for (let i = buf.byteLength - 22; i >= Math.max(0, buf.byteLength - 65557); i--) if (dv.getUint32(i, true) === 0x06054b50) { fin = i; break; }
    if (fin < 0) throw new Error("El archivo no es un Excel válido.");
    const total = dv.getUint16(fin + 10, true);
    let p = dv.getUint32(fin + 16, true);
    const archivos = {};
    const dec = new TextDecoder();
    for (let k = 0; k < total; k++) {
      if (dv.getUint32(p, true) !== 0x02014b50) break;
      const metodo = dv.getUint16(p + 10, true), comp = dv.getUint32(p + 20, true);
      const ln = dv.getUint16(p + 28, true), le = dv.getUint16(p + 30, true), lc = dv.getUint16(p + 32, true);
      const local = dv.getUint32(p + 42, true);
      const nombre = dec.decode(u8.subarray(p + 46, p + 46 + ln));
      archivos[nombre] = { metodo, comp, local };
      p += 46 + ln + le + lc;
    }
    return async nombre => {
      const a = archivos[nombre];
      if (!a) return null;
      const ini = a.local + 30 + dv.getUint16(a.local + 26, true) + dv.getUint16(a.local + 28, true);
      const datos = u8.slice(ini, ini + a.comp);
      if (a.metodo === 0) return dec.decode(datos);
      const s = new Blob([datos]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
      return await new Response(s).text();
    };
  }
  const colNum = ref => { let n = 0; for (const ch of ref.replace(/\d+/g, "")) n = n * 26 + (ch.charCodeAt(0) - 64); return n - 1; };
  async function leerXlsx(buf) {
    const leer = await leerZip(buf);
    const xml = s => new DOMParser().parseFromString(s, "application/xml");
    const compartidos = [];
    const ss = await leer("xl/sharedStrings.xml");
    if (ss) xml(ss).querySelectorAll("si").forEach(si => compartidos.push([...si.querySelectorAll("t")].map(t => t.textContent).join("")));
    // primera hoja del libro
    let ruta = "xl/worksheets/sheet1.xml";
    try {
      const wb = xml(await leer("xl/workbook.xml")), rels = xml(await leer("xl/_rels/workbook.xml.rels"));
      const rid = wb.querySelector("sheet").getAttribute("r:id") || wb.querySelector("sheet").getAttributeNS("http://schemas.openxmlformats.org/officeDocument/2006/relationships", "id");
      const t = [...rels.querySelectorAll("Relationship")].find(r => r.getAttribute("Id") === rid);
      if (t) ruta = "xl/" + t.getAttribute("Target").replace(/^\/?xl\//, "");
    } catch (e) {}
    const hoja = await leer(ruta);
    if (!hoja) throw new Error("No se encontró la hoja de productos.");
    const tabla = [];
    xml(hoja).querySelectorAll("sheetData > row").forEach(row => {
      const fila = [];
      row.querySelectorAll("c").forEach(c => {
        const t = c.getAttribute("t"), v = c.querySelector("v");
        let val = "";
        if (t === "s" && v) val = compartidos[+v.textContent] || "";
        else if (t === "inlineStr") val = [...c.querySelectorAll("t")].map(x => x.textContent).join("");
        else if (t === "b" && v) val = v.textContent === "1" ? "si" : "";
        else if (v) val = v.textContent;
        fila[colNum(c.getAttribute("r") || "A")] = val;
      });
      tabla.push(fila);
    });
    return tabla;
  }
  function leerCsv(texto) {
    const sep = (texto.split("\n")[0].match(/;/g) || []).length > (texto.split("\n")[0].match(/,/g) || []).length ? ";" : ",";
    const filas = []; let fila = [], campo = "", comillas = false;
    for (let i = 0; i < texto.length; i++) {
      const ch = texto[i];
      if (comillas) { if (ch === '"' && texto[i + 1] === '"') { campo += '"'; i++; } else if (ch === '"') comillas = false; else campo += ch; }
      else if (ch === '"') comillas = true;
      else if (ch === sep) { fila.push(campo); campo = ""; }
      else if (ch === "\n" || ch === "\r") { if (ch === "\r" && texto[i + 1] === "\n") i++; fila.push(campo); filas.push(fila); fila = []; campo = ""; }
      else campo += ch;
    }
    if (campo || fila.length) { fila.push(campo); filas.push(fila); }
    return filas;
  }
  const COLS = {
    nombre: ["nombre", "producto", "pieza"], foto: ["foto", "archivo", "imagen", "archivo de foto", "foto (nombre del archivo)", "foto principal"],
    extras: ["fotos extra", "mas fotos", "otras fotos", "fotos adicionales", "galeria"],
    sinFondo: ["foto sin fondo", "sin fondo", "foto portada", "foto para portada", "foto sin fondo (portada)", "foto sin fondo para la portada"],
    tipo: ["tipo"], para: ["para", "para quien", "linea"], material: ["material"], stock: ["stock", "cantidad", "unidades", "existencias"],
    costo: ["costo", "costo unitario"], precio: ["precio", "precio de venta"], minimo: ["minimo", "stock minimo"],
    destacado: ["portada", "en portada", "destacado"], regalo: ["regalo", "regalo de temporada"], estado: ["estado", "activo", "activa"]
  };
  async function importarArchivo(file) {
    let tabla;
    try {
      tabla = /\.csv$/i.test(file.name) ? leerCsv(await file.text()) : await leerXlsx(await file.arrayBuffer());
    } catch (e) { return C.toast(e.message || "No se pudo leer el archivo.", true); }
    const iCab = tabla.findIndex(r => r && r.some(v => COLS.nombre.includes(norm(v))));
    if (iCab < 0) return C.toast("No encontré la columna «Nombre». Usa la plantilla.", true);
    const cab = tabla[iCab].map(norm), col = {};
    Object.entries(COLS).forEach(([k, alias]) => { const i = cab.findIndex(h => alias.includes(h)); if (i >= 0) col[k] = i; });
    const get = (r, k) => (col[k] === undefined ? "" : String(r[col[k]] == null ? "" : r[col[k]]).trim());
    let n = 0;
    for (const r of tabla.slice(iCab + 1)) {
      if (!r || !get(r, "nombre")) continue;
      if (filas.length >= MAX_FILAS) { C.toast(`Máximo ${MAX_FILAS} productos por carga.`, true); break; }
      const archivo = get(r, "foto");
      filas.push(nuevaFila({
        nombre: get(r, "nombre").slice(0, 60), archivo, base: archivo ? baseArchivo(archivo) : "",
        esperaSinFondo: get(r, "sinFondo") ? baseArchivo(get(r, "sinFondo")) : "",
        esperaExtras: get(r, "extras").split(/[,;|\n]+/).map(baseArchivo).filter(Boolean).slice(0, MAX_EXTRAS),
        tipo: buscarOpcion(get(r, "tipo"), tipos()) || lote.tipo,
        para: buscarOpcion(get(r, "para"), PARA) || lote.para,
        material: buscarOpcion(get(r, "material"), MAT) || lote.material,
        stock: col.stock !== undefined ? numero(get(r, "stock")) : lote.stock,
        costo: col.costo !== undefined ? numero(get(r, "costo")) : lote.costo,
        precio: col.precio !== undefined ? numero(get(r, "precio")) : lote.precio,
        minimo: col.minimo !== undefined ? numero(get(r, "minimo")) : lote.minimo,
        destacado: siNo(get(r, "destacado")), regalo: col.regalo !== undefined ? siNo(get(r, "regalo")) : lote.regalo,
        activo: col.estado !== undefined && get(r, "estado") ? !["inactivo", "inactiva", "no", "0", "oculto", "oculta", "false"].includes(norm(get(r, "estado"))) : lote.activo
      }));
      n++;
    }
    pintar();
    C.toast(n ? `${n} productos importados. Ahora agrega sus fotos: se asignan solas por el nombre del archivo.` : "El archivo no tiene productos.", !n);
  }

  /* ---------- validación ---------- */
  function validar() {
    const tiposOk = new Set(Object.keys(C.E.tipos));
    let ok = true;
    filas.forEach(r => {
      const e = [];
      if (!r.foto) e.push(r.archivo ? `falta la foto «${r.archivo}»` : "falta la foto");
      if (r.nombre.trim().length < 2) e.push("escribe el nombre");
      if (!tiposOk.has(r.tipo)) e.push("elige el tipo");
      ["stock", "costo", "precio", "minimo"].forEach(k => { if (r[k] === "x") e.push(`${k} no es un número`); });
      // el precio y el costo viven en el inventario: sin existencias no hay dónde guardarlos
      if (r.stock === "" && ((r.costo !== "" && r.costo !== "x") || (r.precio !== "" && r.precio !== "x"))) e.push("pon el stock (aunque sea 0) para guardar el precio y el costo");
      r.error = e.join(" · ");
      if (e.length) ok = false;
    });
    return ok;
  }

  /* ---------- vista ---------- */
  const sel = (campo, valor, opciones, vacio, id) =>
    `<select data-c="${campo}"${id ? ` data-id="${id}"` : ""} aria-label="${campo}">${vacio ? `<option value="">${vacio}</option>` : ""}${opciones.map(([v, t]) => `<option value="${esc(v)}"${v === valor ? " selected" : ""}>${esc(t)}</option>`).join("")}</select>`;
  const inp = (campo, valor, id, extra) => `<input data-c="${campo}"${id ? ` data-id="${id}"` : ""} value="${esc(valor === "x" ? "" : valor)}" ${extra || ""} aria-label="${campo}">`;
  const numAttr = 'type="number" inputmode="numeric" min="0" step="1"';
  const pesosAttr = 'type="text" ' + JohaPesos.ATTR + ' placeholder="$"';
  const verPesos = v => (v === "" || v === "x" || v == null ? v : JohaPesos.fmt(v));

  function textoPublicar() {
    const b = filas.filter(r => !r.activo).length, n = filas.length - b;
    if (!b) return `Publicar ${n} ${n === 1 ? "producto" : "productos"}`;
    if (!n) return `Guardar ${b} ${b === 1 ? "inactivo" : "inactivos"}`;
    return `Publicar ${n} y guardar ${b} ${b === 1 ? "inactivo" : "inactivos"}`;
  }
  /* interruptor Activo / Inactivo */
  const interruptor = (activo, id) => `<button type="button" class="sw${activo ? " on" : ""}" role="switch" aria-checked="${activo}" data-sw="${id}" aria-label="Estado en la página">
      <span class="sw-pista" aria-hidden="true"><span class="sw-bola"></span></span><span class="sw-t">${activo ? "Activo" : "Inactivo"}</span></button>`;

  /* ---------- piezas inactivas: subidas pero sin mostrarse en la página ---------- */
  async function cargarBorradores() {
    borr.estado = "cargando"; borr.error = "";
    try {
      const [dueno, repo] = C.E.datos.repo.split("/");
      const r = await fetch("https://api.github.com/graphql", {
        method: "POST",
        headers: { Authorization: "Bearer " + C.token(), "Content-Type": "application/json" },
        body: JSON.stringify({ query: `query($o:String!,$n:String!){repository(owner:$o,name:$n){object(expression:"main:content/productos"){... on Tree{entries{name object{... on Blob{text}}}}}}}`, variables: { o: dueno, n: repo } })
      });
      const d = await r.json();
      if (!r.ok || d.errors) throw new Error((d.errors && d.errors[0] && d.errors[0].message) || "GitHub respondió " + r.status);
      const entradas = (((d.data || {}).repository || {}).object || {}).entries || [];
      borr.lista = entradas.filter(e => /\.json$/.test(e.name) && e.object && e.object.text).map(e => {
        try { const f = JSON.parse(e.object.text); return f.inactivo === true || f.borrador === true ? { slug: e.name.replace(/\.json$/, ""), ficha: f } : null; } catch (x) { return null; }
      }).filter(Boolean).sort((a, b) => String(b.ficha.fecha || "").localeCompare(String(a.ficha.fecha || "")) || a.slug.localeCompare(b.slug));
      borr.sel = new Set([...borr.sel].filter(s => borr.lista.some(x => x.slug === s)));
      borr.estado = "listo";
    } catch (e) { borr.estado = "error"; borr.error = e.message; }
    if (C.E.vista === "carga") pintar();
  }
  function htmlBorradores() {
    const head = `<section class="borradores" aria-labelledby="borr-t"><div class="borr-cab"><div><h2 id="borr-t">Piezas inactivas</h2>
      <p class="carga-ayuda">Piezas ya subidas que todavía no se ven en la página. Marca las que estén listas y actívalas juntas.</p></div>
      <button type="button" class="btn-sec" id="borr-recargar">Actualizar</button></div>`;
    if (borr.estado === "cargando" || borr.estado === "nada") return head + `<p class="vacio">Buscando piezas inactivas…</p></section>`;
    if (borr.estado === "error") return head + `<p class="vacio">No se pudieron leer las piezas inactivas: ${esc(borr.error)}</p></section>`;
    if (!borr.lista.length) return head + `<p class="vacio">No hay piezas inactivas. Para subir piezas sin mostrarlas, ponlas en «Inactivo» antes de publicar.</p></section>`;
    const todas = borr.lista.every(x => borr.sel.has(x.slug));
    return head + `<div class="borr-barra"><label class="chk"><input type="checkbox" id="borr-todas"${todas ? " checked" : ""}> Seleccionar todas (${borr.lista.length})</label>
        <button type="button" class="btn-pri" id="borr-publicar"${borr.sel.size ? "" : " disabled"}>Activar ${borr.sel.size || ""} ${borr.sel.size === 1 ? "seleccionada" : "seleccionadas"}</button></div>
      <ul class="borr-lista">${borr.lista.map(x => `<li><label><input type="checkbox" data-borr="${esc(x.slug)}"${borr.sel.has(x.slug) ? " checked" : ""}>
          ${x.ficha.image ? `<img src="${esc(x.ficha.image)}" alt="" loading="lazy">` : ""}
          <span><b>${esc(x.ficha.nombre || x.slug)}</b><small>${esc(C.E.tipos[x.ficha.tipo] || x.ficha.tipo || "")}${Array.isArray(x.ficha.galeria) && x.ficha.galeria.length ? ` · ${x.ficha.galeria.length + 1} fotos` : ""}${x.ficha.fecha ? ` · subida ${esc(x.ficha.fecha)}` : ""}</small></span></label>
          <a class="btn-min" href="/admin/#/collections/productos/entries/${encodeURIComponent(x.slug)}">Editar</a></li>`).join("")}</ul></section>`;
  }
  async function publicarBorradores() {
    if (ocupado || !borr.sel.size) return;
    const elegidos = borr.lista.filter(x => borr.sel.has(x.slug));
    if (!confirm(`¿Activar ${elegidos.length} ${elegidos.length === 1 ? "pieza" : "piezas"}? Aparecerán en la página en uno o dos minutos.`)) return;
    ocupado = true;
    const btn = C.vista.querySelector("#borr-publicar"); if (btn) { btn.disabled = true; btn.textContent = "Activando…"; }
    try {
      const arbol = elegidos.map(x => ({ path: `content/productos/${x.slug}.json`, mode: "100644", type: "blob",
        content: JSON.stringify((f => { delete f.borrador; return f; })(Object.assign({}, x.ficha, { inactivo: false, fecha: hoyISO() })), null, 2) + "\n" }));
      await commit(arbol, `Activar ${elegidos.length} ${elegidos.length === 1 ? "pieza" : "piezas"}`);
      borr.sel.clear();
      ocupado = false;
      C.toast(`Listo: ${elegidos.length} ${elegidos.length === 1 ? "pieza activada" : "piezas activadas"}. Se verán en la página en uno o dos minutos.`);
      await cargarBorradores();
      C.cargar().catch(() => {});
    } catch (e) {
      ocupado = false;
      if (btn) { btn.disabled = false; btn.textContent = "Activar seleccionadas"; }
      C.toast("No se pudo activar: " + (e.status === 401 || e.status === 403 ? "tu sesión venció, vuelve a entrar al panel." : e.message), true);
    }
  }

  function pintar() {
    const v = C.vista;
    const hechas = filas.filter(r => r.foto && r.nombre.trim().length > 1 && r.tipo).length;
    v.innerHTML = `
      <div class="cab"><div><h1>Carga rápida</h1>
        <p>Sube varias piezas de una vez: arrastra las fotos o importa un Excel, completa la tabla y publica todo junto. Se crean las fichas, las fotos optimizadas y su inventario en una sola publicación.</p>
        <p><b>Varias fotos de una pieza:</b> usa «+ Fotos» en su fila, o nombra los archivos <i>aretes-flor.jpg</i>, <i>aretes-flor-2.jpg</i>, <i>aretes-flor-3.jpg</i>… y arrástralos juntos: la primera es la principal y las demás quedan como fotos extra (hasta ${MAX_EXTRAS}).</p>
        <p><b>Foto sin fondo para la portada (opcional):</b> usa «+ Sin fondo» en su fila, o nómbrala <i>aretes-flor-sin-fondo.png</i>. Solo sale en las joyas del inicio, no en el catálogo ni en la página de la pieza.</p></div>
        <div class="acc-fila"><button type="button" class="btn-pri" id="carga-una">+ Una sola pieza</button><a class="btn-sec" href="/admin/gestion/plantilla-productos.xlsx" download>Descargar plantilla de Excel</a></div></div>

      <section class="carga-lote" aria-labelledby="lote-t">
        <h2 id="lote-t">Valores para todo el lote</h2>
        <p class="carga-ayuda">Se usan para las piezas nuevas. «Aplicar a todas» los copia también a las que ya están en la tabla.</p>
        <div class="lote-campos">
          <label>Tipo ${sel("tipo", lote.tipo, tipos(), "Elegir…")}</label>
          <label>Para quién ${sel("para", lote.para, PARA)}</label>
          <label>Material ${sel("material", lote.material, MAT)}</label>
          <label>Stock ${inp("stock", lote.stock, "", numAttr)}</label>
          <label>Costo ${inp("costo", verPesos(lote.costo), "", pesosAttr)}</label>
          <label>Precio ${inp("precio", verPesos(lote.precio), "", pesosAttr)}</label>
          <label>Mínimo ${inp("minimo", lote.minimo, "", numAttr)}</label>
          <label class="chk"><input type="checkbox" data-c="regalo"${lote.regalo ? " checked" : ""}> Regalo de temporada</label>
          <div class="lote-estado"><span class="lote-et">Estado en la página</span>${interruptor(lote.activo, "lote")}
            <small>Activo: se publica y se ve. Inactivo: se guarda sin mostrarse; lo activas después.</small></div>
        </div>
        <button type="button" class="btn-sec" id="lote-aplicar"${filas.length ? "" : " disabled"}>Aplicar a todas</button>
      </section>

      <label class="dropzone" id="drop">
        <input type="file" id="fotos" accept="image/jpeg,image/png,image/webp" multiple>
        <span class="dz-t">Arrastra aquí las fotos o toca para elegirlas</span>
        <span class="dz-s">JPG, PNG o WebP · se reducen y optimizan solas · hasta ${MAX_FILAS} piezas por carga · «nombre-2.jpg» se une a «nombre.jpg» como foto extra</span>
      </label>
      <div class="carga-acc">
        <label class="btn-sec">Importar Excel o CSV<input type="file" id="excel" accept=".xlsx,.csv" hidden></label>
        ${filas.length ? `<button type="button" class="btn-sec peligro-t" id="vaciar">Vaciar tabla</button>` : ""}
      </div>

      ${filas.length ? `
      <div class="tabla-caja carga-tabla"><table>
        <thead><tr><th>Foto</th><th>Nombre</th><th>Tipo</th><th>Para</th><th>Material</th><th class="num">Stock</th><th class="num">Costo</th><th class="num">Precio</th><th class="num">Mín.</th><th>Portada</th><th>Regalo</th><th>Estado</th><th></th></tr></thead>
        <tbody>${filas.map(r => `
          <tr data-fila="${r.id}" class="${r.error ? "con-error" : ""}">
            <td class="fotos-celda">${r.url ? `<img class="mini-foto" src="${r.url}" alt="">` : `<label class="falta-foto">Elegir<input type="file" accept="image/jpeg,image/png,image/webp" data-foto="${r.id}" hidden></label>`}
              ${r.archivo ? `<div class="archivo" title="${esc(r.archivo)}">${esc(r.archivo)}</div>` : ""}
              <div class="extras">${r.extras.map((x, i) => `<span class="extra"><img src="${x.url}" alt="" title="${esc(x.archivo)}"><button type="button" data-quitar-extra="${r.id}:${i}" aria-label="Quitar foto extra ${i + 1}">×</button></span>`).join("")}
                ${r.extras.length < MAX_EXTRAS ? `<label class="mas-extra" title="Agregar más fotos de esta pieza">+ Fotos<input type="file" accept="image/jpeg,image/png,image/webp" multiple data-extras="${r.id}" hidden></label>` : ""}</div>
              <div class="sf">${r.sinFondo ? `<span class="extra sf-foto" title="Foto sin fondo para la portada: ${esc(r.sinFondo.archivo)}"><img src="${r.sinFondo.url}" alt=""><button type="button" data-quitar-sf="${r.id}" aria-label="Quitar foto sin fondo">×</button></span><span class="sf-et">Sin fondo</span>`
                : `<label class="mas-extra sf-btn" title="Opcional: foto PNG sin fondo. Solo sale en la portada del inicio, no en el catálogo">+ Sin fondo<input type="file" accept="image/png,image/webp" data-sf="${r.id}" hidden></label>`}</div>
              ${r.esperaSinFondo && !r.sinFondo ? `<div class="archivo">Esperando la foto sin fondo</div>` : ""}
              ${r.esperaExtras.length > r.extras.length ? `<div class="archivo">Esperando ${r.esperaExtras.length - r.extras.length} ${r.esperaExtras.length - r.extras.length === 1 ? "foto extra" : "fotos extra"}</div>` : ""}</td>
            <td>${inp("nombre", r.nombre, r.id, 'maxlength="60" placeholder="Nombre de la pieza"')}${r.error ? `<div class="fila-error">${esc(r.error)}</div>` : ""}</td>
            <td>${sel("tipo", r.tipo, tipos(), "Elegir…", r.id)}</td>
            <td>${sel("para", r.para, PARA, "", r.id)}</td>
            <td>${sel("material", r.material, MAT, "", r.id)}</td>
            <td class="num">${inp("stock", r.stock, r.id, numAttr)}</td>
            <td class="num">${inp("costo", verPesos(r.costo), r.id, pesosAttr)}</td>
            <td class="num">${inp("precio", verPesos(r.precio), r.id, pesosAttr)}</td>
            <td class="num">${inp("minimo", r.minimo, r.id, numAttr)}</td>
            <td class="ctr"><input type="checkbox" data-c="destacado" data-id="${r.id}"${r.destacado ? " checked" : ""} aria-label="Mostrar en la portada"></td>
            <td class="ctr"><input type="checkbox" data-c="regalo" data-id="${r.id}"${r.regalo ? " checked" : ""} aria-label="Regalo de temporada"></td>
            <td class="ctr">${interruptor(r.activo, r.id)}</td>
            <td><button type="button" class="btn-min peligro" data-quitar="${r.id}" aria-label="Quitar fila">Quitar</button></td>
          </tr>`).join("")}</tbody></table></div>
      <div class="carga-pie">
        <p id="carga-estado" aria-live="polite">${hechas} de ${filas.length} ${filas.length === 1 ? "pieza lista" : "piezas listas"}. Si dejas el stock vacío, la pieza no entra al inventario.</p>
        <button type="button" class="btn-pri" id="publicar">${textoPublicar()}</button>
      </div>` : `<p class="vacio">Aún no hay piezas en la tabla.</p>`}
      ${htmlBorradores()}`;
    enlazar();
  }

  function enlazar() {
    const v = C.vista;
    const drop = v.querySelector("#drop");
    ["dragenter", "dragover"].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.add("sobre"); }));
    ["dragleave", "drop"].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.remove("sobre"); }));
    drop.addEventListener("drop", e => agregarFotos(e.dataTransfer.files));
    v.querySelector("#fotos").addEventListener("change", e => { agregarFotos(e.target.files); });
    v.querySelector("#excel").addEventListener("change", e => { if (e.target.files[0]) importarArchivo(e.target.files[0]); });
    const vac = v.querySelector("#vaciar");
    if (vac) vac.addEventListener("click", () => { if (confirm("¿Vaciar la tabla? Se pierde lo que no hayas publicado.")) { filas.forEach(soltarUrls); filas = []; pintar(); } });
    v.querySelector("#lote-aplicar").addEventListener("click", () => {
      filas.forEach(r => Object.keys(lote).forEach(k => { if (lote[k] !== "" || k === "regalo") r[k] = lote[k]; }));
      pintar(); C.toast("Valores aplicados a todas las piezas.");
    });
    // cambios en el lote
    v.querySelectorAll(".carga-lote [data-c]").forEach(el => el.addEventListener("change", () => {
      lote[el.dataset.c] = el.type === "checkbox" ? el.checked : leerCampo(el);
    }));
    // cambios en la tabla (sin volver a pintar para no perder el foco)
    v.querySelectorAll("tbody [data-c]").forEach(el => el.addEventListener(el.tagName === "INPUT" && el.type !== "checkbox" ? "input" : "change", () => {
      const r = filas.find(x => x.id === +el.dataset.id);
      if (!r) return;
      r[el.dataset.c] = el.type === "checkbox" ? el.checked : leerCampo(el);
      const estado = v.querySelector("#carga-estado");
      const listas = filas.filter(x => x.foto && x.nombre.trim().length > 1 && x.tipo).length;
      if (estado) estado.firstChild.textContent = `${listas} de ${filas.length} ${filas.length === 1 ? "pieza lista" : "piezas listas"}. Si dejas el stock vacío, la pieza no entra al inventario.`;
    }));
    v.querySelectorAll("[data-quitar]").forEach(b => b.addEventListener("click", () => {
      const i = filas.findIndex(x => x.id === +b.dataset.quitar);
      if (i >= 0) { soltarUrls(filas[i]); filas.splice(i, 1); pintar(); }
    }));
    v.querySelectorAll("[data-extras]").forEach(inpE => inpE.addEventListener("change", () => {
      const r = filas.find(x => x.id === +inpE.dataset.extras);
      if (!r) return;
      let n = 0, malas = 0, sinCupo = 0;
      [...inpE.files].forEach(f => { if (!/^image\/(jpeg|png|webp)$/i.test(f.type)) malas++; else if (ponerExtra(r, f)) n++; else sinCupo++; });
      pintar();
      if (malas) C.toast("Usa JPG, PNG o WebP.", true);
      else if (sinCupo) C.toast(`Cada pieza lleva hasta ${MAX_EXTRAS} fotos extra.`, true);
      else if (n) C.toast(`${n} ${n === 1 ? "foto extra agregada" : "fotos extra agregadas"}.`);
    }));
    v.querySelectorAll("[data-quitar-extra]").forEach(b => b.addEventListener("click", () => {
      const [id, i] = b.dataset.quitarExtra.split(":").map(Number);
      const r = filas.find(x => x.id === id);
      if (!r || !r.extras[i]) return;
      URL.revokeObjectURL(r.extras[i].url); r.extras.splice(i, 1); pintar();
    }));
    v.querySelectorAll("[data-sf]").forEach(inpS => inpS.addEventListener("change", () => {
      const r = filas.find(x => x.id === +inpS.dataset.sf), f = inpS.files[0];
      if (!r || !f) return;
      if (!/^image\/(jpeg|png|webp)$/i.test(f.type)) return C.toast("Usa una foto PNG sin fondo.", true);
      ponerSinFondo(r, f); pintar();
    }));
    v.querySelectorAll("[data-quitar-sf]").forEach(b => b.addEventListener("click", () => {
      const r = filas.find(x => x.id === +b.dataset.quitarSf);
      if (!r || !r.sinFondo) return;
      URL.revokeObjectURL(r.sinFondo.url); r.sinFondo = null; r.esperaSinFondo = ""; pintar();
    }));
    v.querySelectorAll("[data-foto]").forEach(inpF => inpF.addEventListener("change", () => {
      const r = filas.find(x => x.id === +inpF.dataset.foto), f = inpF.files[0];
      if (!r || !f) return;
      if (!/^image\/(jpeg|png|webp)$/i.test(f.type)) return C.toast("Usa JPG, PNG o WebP.", true);
      r.foto = f; r.url = URL.createObjectURL(f); if (!r.archivo) r.archivo = f.name; pintar();
    }));
    const pub = v.querySelector("#publicar");
    if (pub) pub.addEventListener("click", publicar);
    // interruptores Activo / Inactivo (lote y cada fila), sin volver a pintar la tabla
    v.querySelectorAll("[data-sw]").forEach(bt => bt.addEventListener("click", () => {
      const id = bt.dataset.sw;
      let activo;
      if (id === "lote") { lote.activo = !lote.activo; activo = lote.activo; }
      else { const r = filas.find(x => x.id === +id); if (!r) return; r.activo = !r.activo; activo = r.activo; }
      bt.classList.toggle("on", activo); bt.setAttribute("aria-checked", String(activo));
      bt.querySelector(".sw-t").textContent = activo ? "Activo" : "Inactivo";
      const b = v.querySelector("#publicar"); if (b) b.textContent = textoPublicar();
    }));
    // piezas inactivas
    const una = v.querySelector("#carga-una"); if (una) una.addEventListener("click", () => nuevaPieza());
    const rec = v.querySelector("#borr-recargar"); if (rec) rec.addEventListener("click", cargarBorradores);
    v.querySelectorAll("[data-borr]").forEach(ch => ch.addEventListener("change", () => {
      if (ch.checked) borr.sel.add(ch.dataset.borr); else borr.sel.delete(ch.dataset.borr);
      pintar();
    }));
    const todas = v.querySelector("#borr-todas");
    if (todas) todas.addEventListener("change", () => { borr.sel = todas.checked ? new Set(borr.lista.map(x => x.slug)) : new Set(); pintar(); });
    const bp = v.querySelector("#borr-publicar"); if (bp) bp.addEventListener("click", publicarBorradores);
  }

  /* ---------- publicar: un solo commit en GitHub ---------- */
  async function gh(ruta, opciones) {
    const r = await fetch("https://api.github.com/repos/" + C.E.datos.repo + ruta, Object.assign({}, opciones, {
      headers: Object.assign({ Authorization: "Bearer " + C.token(), Accept: "application/vnd.github+json" }, opciones && opciones.body ? { "Content-Type": "application/json" } : {})
    }));
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(d.message || ("GitHub respondió " + r.status)), { status: r.status });
    return d;
  }
  /* un solo commit en main (si alguien publicó en ese instante, se reintenta una vez) */
  async function commit(arbol, mensaje) {
    for (let intento = 0; intento < 2; intento++) {
      const ref = await gh("/git/ref/heads/main");
      const base = await gh("/git/commits/" + ref.object.sha);
      const tree = await gh("/git/trees", { method: "POST", body: JSON.stringify({ base_tree: base.tree.sha, tree: arbol }) });
      const c = await gh("/git/commits", { method: "POST", body: JSON.stringify({ message: mensaje, tree: tree.sha, parents: [ref.object.sha] }) });
      try { await gh("/git/refs/heads/main", { method: "PATCH", body: JSON.stringify({ sha: c.sha, force: false }) }); return; }
      catch (e) { if (intento || e.status !== 422) throw e; }
    }
  }
  async function publicar() {
    if (ocupado) return;
    if (!validar()) { pintar(); C.toast("Revisa las filas marcadas en rojo.", true); return; }
    const nB = filas.filter(r => !r.activo).length, nP = filas.length - nB;
    if (!confirm(nB ? `¿${textoPublicar()}? ${nP ? "Las activas aparecerán en la página en uno o dos minutos; " : ""}las inactivas quedan guardadas sin mostrarse y las activas después en «Piezas inactivas».` : `¿Publicar ${filas.length} ${filas.length === 1 ? "producto" : "productos"}? Aparecerán en la página en uno o dos minutos.`)) return;
    ocupado = true;
    let publicado = false;
    const btn = C.vista.querySelector("#publicar"), estado = C.vista.querySelector("#carga-estado");
    const paso = t => { estado.textContent = t; };
    btn.disabled = true;
    try {
      paso("Revisando el catálogo…");
      let existentes = new Set();
      try { existentes = new Set((await gh("/contents/content/productos?ref=main")).map(f => f.name.replace(/\.json$/, ""))); } catch (e) { if (e.status !== 404) throw e; }
      const usados = new Set(existentes);
      filas.forEach(r => {
        let s = slugify(r.nombre) || "pieza", k = 2;
        while (usados.has(s)) s = `${slugify(r.nombre) || "pieza"}-${k++}`;
        usados.add(s); r.slug = s;
      });

      const arbol = [];
      for (let i = 0; i < filas.length; i++) {
        const r = filas[i];
        paso(`Optimizando y subiendo fotos… pieza ${i + 1} de ${filas.length}`);
        const subir = async (archivo, ruta) => {
          const b = await gh("/git/blobs", { method: "POST", body: JSON.stringify({ content: await aBase64(await optimizar(archivo)), encoding: "base64" }) });
          arbol.push({ path: "public" + ruta, mode: "100644", type: "blob", sha: b.sha });
          return ruta;
        };
        const foto = await subir(r.foto, `/images/productos/${r.slug}.webp`);
        const galeria = [];
        for (let k = 0; k < r.extras.length; k++) galeria.push({ foto: await subir(r.extras[k].foto, `/images/productos/${r.slug}-foto-${k + 2}.webp`) });
        const ficha = { nombre: r.nombre.trim(), tipo: r.tipo, para: r.para, material: r.material, image: foto, galeria, inactivo: !r.activo,
          agotado: false, destacado: !!r.destacado, regalo: !!r.regalo, orden: 100, fecha: hoyISO() };
        // solo para la portada del inicio: no se suma a las fotos del catálogo
        if (r.sinFondo) ficha.foto_portada = await subir(r.sinFondo.foto, `/images/productos/${r.slug}-sin-fondo.webp`);
        arbol.push({ path: `content/productos/${r.slug}.json`, mode: "100644", type: "blob", content: JSON.stringify(ficha, null, 2) + "\n" });
      }

      paso("Publicando…");
      const nb = filas.filter(r => !r.activo).length;
      await commit(arbol, `Carga rápida: ${filas.length} ${filas.length === 1 ? "producto" : "productos"}${nb ? ` (${nb} ${nb === 1 ? "inactivo" : "inactivos"})` : ""}`);
      publicado = true;

      // inventario
      const conStock = filas.filter(r => r.stock !== "" && r.stock !== "x");
      for (let i = 0; i < conStock.length; i++) {
        const r = conStock[i];
        paso(`Registrando inventario… ${i + 1} de ${conStock.length}`);
        await C.api("movimiento", { slug: r.slug, tipo: +r.stock > 0 ? "compra" : "ajuste", cant: r.stock, costo: r.costo, precio: r.precio, minimo: r.minimo, nota: "Carga rápida" });
      }
      const n = filas.length;
      filas.forEach(soltarUrls);
      filas = [];
      ocupado = false;
      await C.cargar();
      C.irA("carga");
      C.toast(nB ? `Listo: ${nP ? `${nP} ${nP === 1 ? "publicado" : "publicados"} y ` : ""}${nB} ${nB === 1 ? "inactivo" : "inactivos"} (no se ven en la página).` : `Listo: ${n} ${n === 1 ? "producto publicado" : "productos publicados"}. Se verán en la página en uno o dos minutos.`);
      cargarBorradores();
    } catch (e) {
      ocupado = false;
      btn.disabled = false;
      if (publicado) {
        // las piezas ya están publicadas; solo falló el inventario
        filas.forEach(soltarUrls);
        filas = [];
        await C.cargar().catch(() => {});
        C.irA("inventario");
        C.toast("Los productos se publicaron, pero no se pudo registrar todo su inventario. Complétalo en Inventario.", true);
        return;
      }
      paso("No se publicó nada. " + (e.status === 401 || e.status === 403 ? "Tu sesión venció: vuelve a entrar al panel." : e.message));
      C.toast("No se pudo publicar: " + e.message, true);
    }
  }

  /* ---------- una sola pieza: foto, datos, existencias, costo y precio en un solo formulario ---------- */
  function nuevaPieza(ctx) {
    if (ctx) C = Object.assign({}, C || {}, ctx);
    if (ocupado) return;
    const d = document.createElement("dialog");
    d.className = "dlg ven-dlg una-dlg";
    const op = (l, v) => l.map(([k, t]) => `<option value="${esc(k)}"${k === v ? " selected" : ""}>${esc(t)}</option>`).join("");
    d.innerHTML = `<form method="dialog" novalidate><h2>Nueva pieza</h2>
      <p class="sub">Se publica con su foto y queda en el inventario con sus existencias, costo y precio. Se ve en la página en uno o dos minutos.</p>
      <div class="una-fotos">
        <label class="una-foto" id="u-ph"><input type="file" id="u-foto" accept="image/jpeg,image/png,image/webp"><span>+ Foto principal</span><img alt="" hidden></label>
        <div class="una-mas"><label class="btn-min"><input type="file" id="u-extras" accept="image/jpeg,image/png,image/webp" multiple hidden>+ Más fotos (hasta ${MAX_EXTRAS})</label>
          <label class="btn-min"><input type="file" id="u-sf" accept="image/png,image/webp" hidden>+ Sin fondo para la portada</label>
          <div class="una-mini" id="u-minis"></div></div>
      </div>
      <div class="campo"><label for="u-nom">Nombre de la pieza</label><input id="u-nom" maxlength="60" placeholder="Ej.: Aretes flor de cristal"></div>
      <div class="vn-fila erp-3">
        <div class="campo"><label for="u-tipo">Tipo</label><select id="u-tipo"><option value="">Elegir…</option>${op(tipos(), lote.tipo)}</select></div>
        <div class="campo"><label for="u-para">Para quién</label><select id="u-para">${op(PARA, lote.para)}</select></div>
        <div class="campo"><label for="u-mat">Material</label><select id="u-mat">${op(MAT, lote.material)}</select></div>
      </div>
      <div class="vn-fila erp-3">
        <div class="campo"><label for="u-stock">Existencias</label><input id="u-stock" type="number" inputmode="numeric" min="0" step="1" value="1"></div>
        <div class="campo"><label for="u-costo">Costo c/u</label><input id="u-costo" type="text" ${JohaPesos.ATTR} placeholder="$"></div>
        <div class="campo"><label for="u-precio">Precio de venta</label><input id="u-precio" type="text" ${JohaPesos.ATTR} placeholder="$"></div>
      </div>
      <p class="una-margen" id="u-margen" hidden></p>
      <div class="vn-fila">
        <div class="campo"><label for="u-min">Avisar cuando queden (opcional)</label><input id="u-min" type="number" inputmode="numeric" min="0" step="1" placeholder="Ej.: 1"></div>
        <div class="campo una-chk"><label class="chk"><input type="checkbox" id="u-act" checked> Se ve en la página</label><label class="chk"><input type="checkbox" id="u-reg"> Regalo de temporada</label></div>
      </div>
      <p class="vn-error" hidden></p><p class="una-paso" aria-live="polite" hidden></p>
      <div class="dlg-pie"><button type="button" class="btn-sec" data-no>Cancelar</button><button type="submit" class="btn-pri">Publicar pieza</button></div></form>`;
    document.body.appendChild(d);
    const $u = q => d.querySelector(q);
    const f = { foto: null, extras: [], sf: null };
    const urls = [];
    const url = file => { const u = URL.createObjectURL(file); urls.push(u); return u; };
    const minis = () => { $u("#u-minis").innerHTML = [...f.extras.map(x => `<img src="${url(x)}" alt="">`), f.sf ? `<span class="sf"><img src="${url(f.sf)}" alt=""><small>sin fondo</small></span>` : ""].join(""); };
    const valida = file => file && /^image\/(jpeg|png|webp)$/i.test(file.type);
    $u("#u-foto").addEventListener("change", e => {
      const file = e.target.files[0]; if (!file) return;
      if (!valida(file)) { C.toast("Usa una foto JPG, PNG o WebP (las HEIC del iPhone, expórtalas como JPG).", true); return; }
      f.foto = file; const im = $u("#u-ph img"); im.src = url(file); im.hidden = false; $u("#u-ph").classList.add("con");
      if (!$u("#u-nom").value) $u("#u-nom").value = nombreSugerido(file.name);
    });
    $u("#u-extras").addEventListener("change", e => { [...e.target.files].filter(valida).forEach(x => { if (f.extras.length < MAX_EXTRAS) f.extras.push(x); }); e.target.value = ""; minis(); });
    $u("#u-sf").addEventListener("change", e => { const x = e.target.files[0]; if (valida(x)) { f.sf = x; minis(); } e.target.value = ""; });
    const margen = () => {
      const c = JohaPesos.leer($u("#u-costo").value), p = JohaPesos.leer($u("#u-precio").value), m = $u("#u-margen");
      m.hidden = !(c > 0 && p > 0);
      if (!m.hidden) m.innerHTML = p > c ? `Ganancia por pieza: <b>$${JohaPesos.fmt(p - c)}</b> (${Math.round((p - c) / p * 100)} % del precio)` : `<b class="rojo">El precio es menor o igual al costo.</b>`;
    };
    $u("#u-costo").addEventListener("input", margen); $u("#u-precio").addEventListener("input", margen);
    const cerrar = () => { urls.forEach(u => URL.revokeObjectURL(u)); d.close(); };
    $u("[data-no]").addEventListener("click", () => { if (!ocupado) cerrar(); });
    d.addEventListener("cancel", e => { if (ocupado) e.preventDefault(); });
    d.addEventListener("close", () => d.remove());
    const err = t => { const e = $u(".vn-error"); e.textContent = t; e.hidden = !t; };
    $u("form").addEventListener("submit", async e => {
      e.preventDefault();
      if (ocupado) return;
      const nombre = $u("#u-nom").value.trim(), tipo = $u("#u-tipo").value, stock = $u("#u-stock").value.trim();
      const costo = JohaPesos.leer($u("#u-costo").value), precio = JohaPesos.leer($u("#u-precio").value), minimo = $u("#u-min").value.trim();
      if (!f.foto) return err("Sube la foto principal.");
      if (nombre.length < 2) return err("Escribe el nombre de la pieza.");
      if (!tipo) return err("Elige el tipo.");
      if (!/^\d+$/.test(stock)) return err("Escribe cuántas unidades hay (0 si está agotada).");
      if (minimo && !/^\d+$/.test(minimo)) return err("«Avisar cuando queden» debe ser un número.");
      err("");
      const r = nuevaFila({ foto: f.foto, archivo: f.foto.name, extras: f.extras.map(x => ({ foto: x, url: "", archivo: x.name })), sinFondo: f.sf ? { foto: f.sf, url: "", archivo: f.sf.name } : null,
        nombre, tipo, para: $u("#u-para").value, material: $u("#u-mat").value, stock, costo: costo == null ? "" : String(costo), precio: precio == null ? "" : String(precio),
        minimo, regalo: $u("#u-reg").checked, activo: $u("#u-act").checked });
      ocupado = true;
      d.querySelectorAll("button, input, select").forEach(x => { x.disabled = true; });
      const paso = t => { const p = $u(".una-paso"); p.textContent = t; p.hidden = false; };
      let publicado = false;
      try {
        await publicarUna(r, paso, () => { publicado = true; });
        ocupado = false; cerrar();
        await C.cargar();
        C.toast(r.activo ? `«${nombre}» publicada con ${stock} ${+stock === 1 ? "unidad" : "unidades"}. Se verá en la página en uno o dos minutos.` : `«${nombre}» guardada como inactiva (no se ve en la página).`);
      } catch (x) {
        ocupado = false;
        if (publicado) { cerrar(); await C.cargar().catch(() => {}); C.toast("La pieza se publicó, pero no se guardaron sus existencias y precio. Complétalos en Inventario.", true); return; }
        d.querySelectorAll("button, input, select").forEach(y => { y.disabled = false; });
        $u(".una-paso").hidden = true;
        err("No se publicó nada. " + (x.status === 401 || x.status === 403 ? "Tu sesión venció: vuelve a entrar al panel." : x.message));
      }
    });
    d.showModal();
  }
  async function publicarUna(r, paso, alPublicar) {
    paso("Revisando el catálogo…");
    let existentes = new Set();
    try { existentes = new Set((await gh("/contents/content/productos?ref=main")).map(f => f.name.replace(/\.json$/, ""))); } catch (e) { if (e.status !== 404) throw e; }
    const b0 = slugify(r.nombre) || "pieza"; let slug = b0, k = 2;
    while (existentes.has(slug)) slug = `${b0}-${k++}`;
    r.slug = slug;
    const arbol = [];
    const subir = async (archivo, ruta) => {
      const b = await gh("/git/blobs", { method: "POST", body: JSON.stringify({ content: await aBase64(await optimizar(archivo)), encoding: "base64" }) });
      arbol.push({ path: "public" + ruta, mode: "100644", type: "blob", sha: b.sha });
      return ruta;
    };
    paso("Optimizando y subiendo las fotos…");
    const foto = await subir(r.foto, `/images/productos/${slug}.webp`);
    const galeria = [];
    for (let i = 0; i < r.extras.length; i++) galeria.push({ foto: await subir(r.extras[i].foto, `/images/productos/${slug}-foto-${i + 2}.webp`) });
    const ficha = { nombre: r.nombre, tipo: r.tipo, para: r.para, material: r.material, image: foto, galeria, inactivo: !r.activo,
      agotado: false, destacado: false, regalo: !!r.regalo, orden: 100, fecha: hoyISO() };
    if (r.sinFondo) ficha.foto_portada = await subir(r.sinFondo.foto, `/images/productos/${slug}-sin-fondo.webp`);
    arbol.push({ path: `content/productos/${slug}.json`, mode: "100644", type: "blob", content: JSON.stringify(ficha, null, 2) + "\n" });
    paso("Publicando…");
    await commit(arbol, `Nueva pieza «${r.nombre}»${r.activo ? "" : " (inactiva)"}`);
    alPublicar();
    paso("Guardando existencias, costo y precio…");
    await C.api("movimiento", { slug, tipo: +r.stock > 0 ? "compra" : "ajuste", cant: r.stock, costo: r.costo, precio: r.precio, minimo: r.minimo, nota: "Nueva pieza" });
  }

  window.JohaCarga = {
    nuevaPieza, vista(ctx) { C = ctx; pintar(); if (borr.estado === "nada" || borr.estado === "error") cargarBorradores(); }, pendientes: () => filas.length };
})();
