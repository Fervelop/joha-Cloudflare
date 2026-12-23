/* Gestión JOHA → Excel: descargar todo en un Excel (.xlsx), corregirlo en Excel o Google Sheets y subirlo.
   - Antes de guardar se muestra cada cambio (antes → después) y se eligen cuáles aplicar.
   - Solo se corrigen registros que ya existen (por su ID): el Excel no crea ni borra nada.
   - Solo administradores pueden subir; «Solo lectura» puede descargar. El servidor vuelve a validar todo
     y deja cada importación en el registro de cambios.
   - Nombre, tipo y «activa» de una pieza viven en su ficha: esos cambios quedan listos en Inventario
     para publicarlos con «Publicar cambios», como cualquier edición de ficha.
   Sin librerías externas: el .xlsx se arma y se lee aquí mismo. */
(function () {
  "use strict";
  const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const norm = s => String(s == null ? "" : s).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
  let C = null;
  const S = { hojas: new Set(["Inventario", "Clientes", "Ventas", "Gastos", "Compras"]), ocupado: "", rev: null, error: "" };

  /* =================== escribir .xlsx =================== */
  const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  const crc32 = u8 => { let c = 0xffffffff; for (let i = 0; i < u8.length; i++) c = CRC[(c ^ u8[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  function zip(archivos) {
    const enc = new TextEncoder(), partes = [], central = [];
    let pos = 0;
    archivos.forEach(({ nombre, texto }) => {
      const n = enc.encode(nombre), d = enc.encode(texto), crc = crc32(d);
      const h = new DataView(new ArrayBuffer(30));
      h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(8, 0, true);
      h.setUint32(14, crc, true); h.setUint32(18, d.length, true); h.setUint32(22, d.length, true); h.setUint16(26, n.length, true);
      const c = new DataView(new ArrayBuffer(46));
      c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true);
      c.setUint32(16, crc, true); c.setUint32(20, d.length, true); c.setUint32(24, d.length, true); c.setUint16(28, n.length, true); c.setUint32(42, pos, true);
      partes.push(new Uint8Array(h.buffer), n, d);
      central.push(new Uint8Array(c.buffer), n);
      pos += 30 + n.length + d.length;
    });
    const tam = central.reduce((s, x) => s + x.length, 0);
    const fin = new DataView(new ArrayBuffer(22));
    fin.setUint32(0, 0x06054b50, true); fin.setUint16(8, archivos.length, true); fin.setUint16(10, archivos.length, true);
    fin.setUint32(12, tam, true); fin.setUint32(16, pos, true);
    return new Blob([...partes, ...central, new Uint8Array(fin.buffer)], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
  }
  const xmlEsc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c])).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "");
  const letra = i => { let s = ""; i++; while (i) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; };
  // estilos: 0 normal · 1 encabezado editable · 2 encabezado solo informativo · 3 celda informativa (gris) · 4 texto de instrucciones
  const ESTILOS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<fonts count="4"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FF5A1E2E"/><name val="Calibri"/></font><font><sz val="11"/><color rgb="FF6B5B60"/><name val="Calibri"/></font></fonts>
<fills count="5"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF5A1E2E"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFEFE6E8"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFF7F3F4"/></patternFill></fill></fills>
<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="5"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/><xf numFmtId="0" fontId="2" fillId="3" borderId="0" xfId="0" applyFont="1" applyFill="1"/><xf numFmtId="0" fontId="3" fillId="4" borderId="0" xfId="0" applyFont="1" applyFill="1"/><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment wrapText="1" vertical="top"/></xf></cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`;
  function hojaXml(cols, filas, instr) {
    const celda = (v, r, c, s) => {
      const ref = letra(c) + r, st = s ? ` s="${s}"` : "";
      if (v === null || v === undefined || v === "") return s ? `<c r="${ref}"${st}/>` : "";
      if (typeof v === "number" && Number.isFinite(v)) return `<c r="${ref}"${st}><v>${v}</v></c>`;
      return `<c r="${ref}" t="inlineStr"${st}><is><t xml:space="preserve">${xmlEsc(v)}</t></is></c>`;
    };
    let datos = "";
    if (instr) {
      filas.forEach((f, i) => { datos += `<row r="${i + 1}">${celda(f[0], i + 1, 0, i === 0 ? 2 : 4)}</row>`; });
    } else {
      datos += `<row r="1">${cols.map((c, i) => celda(c.t, 1, i, c.ed ? 1 : 2)).join("")}</row>`;
      filas.forEach((f, j) => { datos += `<row r="${j + 2}">${cols.map((c, i) => celda(f[c.k], j + 2, i, c.ed ? 0 : 3)).join("")}</row>`; });
    }
    const n = Math.max(2, filas.length + 1);
    const anchos = `<cols>${cols.map((c, i) => `<col min="${i + 1}" max="${i + 1}" width="${c.w || 14}" customWidth="1"/>`).join("")}</cols>`;
    const vista = instr ? "" : `<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>`;
    const listas = instr ? [] : cols.map((c, i) => c.lista ? { i, l: c.lista() } : null).filter(x => x && x.l.length && x.l.join(",").length < 250);
    const val = listas.length ? `<dataValidations count="${listas.length}">${listas.map(x => `<dataValidation type="list" allowBlank="1" showErrorMessage="1" errorTitle="Valor no válido" error="Elige un valor de la lista." sqref="${letra(x.i)}2:${letra(x.i)}${n + 200}"><formula1>"${xmlEsc(x.l.map(v => String(v).replace(/[",]/g, " ")).join(","))}"</formula1></dataValidation>`).join("")}</dataValidations>` : "";
    const filtro = instr || !filas.length ? "" : `<autoFilter ref="A1:${letra(cols.length - 1)}${filas.length + 1}"/>`;
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">${vista}${anchos}<sheetData>${datos}</sheetData>${filtro}${val}</worksheet>`;
  }
  function libro(hojas) {
    const ws = hojas.map((h, i) => ({ nombre: `xl/worksheets/sheet${i + 1}.xml`, texto: hojaXml(h.cols, h.filas, h.instr) }));
    return zip([
      { nombre: "[Content_Types].xml", texto: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${hojas.map((h, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("")}</Types>` },
      { nombre: "_rels/.rels", texto: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>` },
      { nombre: "xl/workbook.xml", texto: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${hojas.map((h, i) => `<sheet name="${xmlEsc(h.nombre)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets></workbook>` },
      { nombre: "xl/_rels/workbook.xml.rels", texto: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${hojas.map((h, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}<Relationship Id="rId${hojas.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>` },
      { nombre: "xl/styles.xml", texto: ESTILOS },
      ...ws
    ]);
  }

  /* =================== leer .xlsx (todas las hojas) =================== */
  async function leerZip(buf) {
    const dv = new DataView(buf), u8 = new Uint8Array(buf);
    let fin = -1;
    for (let i = buf.byteLength - 22; i >= Math.max(0, buf.byteLength - 65557); i--) if (dv.getUint32(i, true) === 0x06054b50) { fin = i; break; }
    if (fin < 0) throw new Error("El archivo no es un Excel (.xlsx) válido.");
    const total = dv.getUint16(fin + 10, true);
    let p = dv.getUint32(fin + 16, true);
    const archivos = {};
    for (let k = 0; k < total; k++) {
      if (dv.getUint32(p, true) !== 0x02014b50) break;
      const metodo = dv.getUint16(p + 10, true), comp = dv.getUint32(p + 20, true);
      const ln = dv.getUint16(p + 28, true), le = dv.getUint16(p + 30, true), lc = dv.getUint16(p + 32, true), off = dv.getUint32(p + 42, true);
      const nombre = new TextDecoder().decode(u8.subarray(p + 46, p + 46 + ln));
      archivos[nombre] = { metodo, comp, off };
      p += 46 + ln + le + lc;
    }
    return async nombre => {
      const a = archivos[nombre] || archivos[Object.keys(archivos).find(k => k.toLowerCase() === nombre.toLowerCase())];
      if (!a) return null;
      const ini = a.off + 30 + dv.getUint16(a.off + 26, true) + dv.getUint16(a.off + 28, true);
      const datos = u8.subarray(ini, ini + a.comp);
      if (a.metodo === 0) return new TextDecoder().decode(datos);
      if (a.metodo !== 8) throw new Error("Formato de compresión no soportado.");
      const s = new Blob([datos]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
      return await new Response(s).text();
    };
  }
  const colNum = ref => { const m = /^[A-Z]+/.exec(ref) || ["A"]; let n = 0; for (const ch of m[0]) n = n * 26 + ch.charCodeAt(0) - 64; return n - 1; };
  async function leerLibro(buf) {
    const leer = await leerZip(buf);
    const xml = s => new DOMParser().parseFromString(s, "application/xml");
    const compartidos = [];
    const ss = await leer("xl/sharedStrings.xml");
    if (ss) xml(ss).querySelectorAll("si").forEach(si => compartidos.push([...si.querySelectorAll("t")].map(t => t.textContent).join("")));
    const wb = xml(await leer("xl/workbook.xml")), rels = xml(await leer("xl/_rels/workbook.xml.rels") || "<x/>");
    const NSR = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
    const libro = {};
    for (const sh of wb.querySelectorAll("sheet")) {
      const rid = sh.getAttribute("r:id") || sh.getAttributeNS(NSR, "id");
      const rel = [...rels.querySelectorAll("Relationship")].find(r => r.getAttribute("Id") === rid);
      if (!rel) continue;
      const tgt = rel.getAttribute("Target");
      const ruta = tgt.startsWith("/") ? tgt.slice(1) : "xl/" + tgt.replace(/^\.\//, "");
      const hoja = await leer(ruta);
      if (!hoja) continue;
      const tabla = [];
      xml(hoja).querySelectorAll("sheetData > row").forEach(row => {
        const fila = [], r = +(row.getAttribute("r") || tabla.length + 1) - 1;
        row.querySelectorAll("c").forEach(c => {
          const t = c.getAttribute("t"), v = c.querySelector("v");
          let val = "";
          if (t === "s" && v) val = compartidos[+v.textContent] || "";
          else if (t === "inlineStr") val = [...c.querySelectorAll("t")].map(x => x.textContent).join("");
          else if (t === "b" && v) val = v.textContent === "1" ? "SI" : "NO";
          else if (t === "str" && v) val = v.textContent;
          else if (v) val = Number(v.textContent);
          fila[colNum(c.getAttribute("r") || "A")] = val;
        });
        tabla[r] = fila;
      });
      libro[norm(sh.getAttribute("name"))] = { nombre: sh.getAttribute("name"), tabla: Array.from(tabla, f => f || []) };
    }
    return libro;
  }

  /* =================== qué va en cada hoja =================== */
  const lista = (clave, def) => {
    const v = C.E.ajustes && C.E.ajustes[clave];
    const l = Array.isArray(v) ? v.map(x => String(typeof x === "string" ? x : (x && x.nombre) || "").trim()).filter(Boolean) : [];
    return l.length ? l : def;
  };
  const vendedores = () => lista("vendedores", ["JOHA", "FER"]);
  const medios = () => lista("medios_pago", ["Efectivo", "Nequi", "Daviplata", "Transferencia"]);
  const categorias = () => lista("categorias_gasto", ["Envíos y domicilios", "Empaques y bolsas", "Publicidad y redes", "Comisiones bancarias", "Transporte", "Servicios (internet y teléfono)", "Otros"]);
  const tiposNombres = () => Object.values(C.E.tipos || {});
  const dia = iso => { const t = Date.parse(iso); return isNaN(t) ? "" : new Date(t - 5 * 3600000).toISOString().slice(0, 10); };
  const EST_CLI = { sin_cuenta: "Sin cuenta", pendiente: "Por activar", activa: "Cuenta activa", bloqueada: "Bloqueada" };
  const EST_CO = { pedido: "Pedida", en_camino: "En camino", recibido: "Recibida", cancelado: "Cancelada" };

  // tipo de cada campo editable: texto · num (entero ≥ 0) · num1 (entero ≥ 1) · numv (vacío o entero) · fecha · sino · cel
  const HOJAS = {
    Inventario: {
      id: "slug",
      cols: [
        { t: "Código (no cambiar)", k: "slug", w: 30 },
        { t: "Pieza", k: "nombre", ed: "texto", w: 34, ficha: true },
        { t: "Tipo", k: "tipo", ed: "lista", w: 16, lista: tiposNombres, ficha: true },
        { t: "Activa (se ve en la página)", k: "activa", ed: "sino", w: 14, lista: () => ["SI", "NO"], ficha: true },
        { t: "Existencias", k: "stock", ed: "numv", w: 12 },
        { t: "Avisar cuando queden", k: "minimo", ed: "num", w: 12 },
        { t: "Costo c/u", k: "costo", ed: "num", w: 12 },
        { t: "Precio", k: "precio", ed: "num", w: 12 },
        { t: "Precio antes (vacío = automático, 0 = sin tachado)", k: "precio_antes", ed: "numv", w: 18 },
        { t: "Vendidas (30 días)", k: "v30", w: 12 }
      ]
    },
    Clientes: {
      id: "id",
      cols: [
        { t: "ID (no cambiar)", k: "id", w: 9 },
        { t: "Nombres", k: "nombre", ed: "texto", w: 22 },
        { t: "Apellidos", k: "apellidos", ed: "texto", w: 22 },
        { t: "Celular", k: "celular", ed: "cel", w: 14 },
        { t: "Ciudad", k: "ciudad", ed: "texto", w: 14 },
        { t: "Instagram", k: "instagram", ed: "texto", w: 18 },
        { t: "Estado", k: "estado", w: 14 },
        { t: "Sellos", k: "sellos", w: 8 },
        { t: "Compras pagadas", k: "compras", w: 10 },
        { t: "Código de recomendación", k: "codigo", w: 20 }
      ]
    },
    Ventas: {
      id: "iid",
      cols: [
        { t: "Venta (no cambiar)", k: "pid", w: 9 },
        { t: "Línea (no cambiar)", k: "iid", w: 9 },
        { t: "Código", k: "ref", w: 11 },
        { t: "Fecha (AAAA-MM-DD)", k: "fecha", ed: "fecha", w: 13, venta: true },
        { t: "Vendió", k: "vendedor", ed: "lista", w: 10, lista: vendedores, venta: true },
        { t: "Cliente", k: "nombre", ed: "texto", w: 24, venta: true },
        { t: "Celular", k: "celular", ed: "celv", w: 14, venta: true },
        { t: "Pieza", k: "pieza", w: 30 },
        { t: "Cantidad", k: "cant", w: 9 },
        { t: "Precio c/u", k: "precio", ed: "num", w: 12 },
        { t: "Total de la venta", k: "total", w: 12 },
        { t: "Pagado", k: "pagado", w: 12 },
        { t: "Saldo", k: "saldo", w: 12 }
      ]
    },
    Gastos: {
      id: "id",
      cols: [
        { t: "ID (no cambiar)", k: "id", w: 9 },
        { t: "Fecha (AAAA-MM-DD)", k: "fecha", ed: "fecha", w: 13 },
        { t: "Categoría", k: "categoria", ed: "lista", w: 24, lista: categorias },
        { t: "Descripción", k: "descripcion", ed: "texto", w: 34 },
        { t: "Medio de pago", k: "medio", ed: "lista", w: 14, lista: medios },
        { t: "Valor", k: "valor", ed: "num1", w: 12 },
        { t: "Registró", k: "autor", w: 12 }
      ]
    },
    Compras: {
      id: "id",
      cols: [
        { t: "ID (no cambiar)", k: "id", w: 9 },
        { t: "Fecha (AAAA-MM-DD)", k: "fecha", ed: "fecha", w: 13 },
        { t: "Proveedor", k: "proveedor", ed: "texto", w: 18 },
        { t: "Referencia", k: "ref", ed: "texto", w: 18 },
        { t: "Estado", k: "estado", w: 11 },
        { t: "Piezas", k: "piezas", w: 40 },
        { t: "Total", k: "total", w: 12 },
        { t: "Pagado", k: "pagado", ed: "num", w: 12 },
        { t: "Medio de pago", k: "medio", ed: "lista", w: 14, lista: medios },
        { t: "Nota", k: "nota", ed: "texto", w: 30 }
      ]
    }
  };

  /* datos actuales de cada hoja (filas con los valores tal como van en el Excel) */
  async function datosActuales(cuales) {
    const E = C.E, out = {};
    if (cuales.has("Inventario")) {
      const fichas = window.JohaInventario ? await window.JohaInventario.fichas(C) : null;
      if (!fichas) throw new Error("No se pudieron leer las fichas de las piezas. Revisa tu sesión y vuelve a intentar.");
      const tot = E.tot || new Map();
      out.Inventario = fichas.map(({ slug, ficha }) => {
        const i = E.inv.get(slug) || {};
        return { slug, nombre: ficha.nombre || "", tipo: (E.tipos || {})[ficha.tipo] || ficha.tipo || "", activa: ficha.inactivo === true || ficha.borrador === true ? "NO" : "SI",
          stock: E.inv.has(slug) ? i.stock : "", minimo: i.minimo || 0, costo: i.costo || 0, precio: i.precio || 0,
          precio_antes: i.precio_antes == null ? "" : i.precio_antes, v30: (tot.get(slug) || {}).vendidas30 || 0, _tipoSlug: ficha.tipo };
      }).sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
    }
    if (cuales.has("Clientes")) {
      if (window.JohaFid && !E.fid) await window.JohaFid.cargar(Object.assign({}, C));
      out.Clientes = ((E.fid && E.fid.clientas) || []).map(c => ({ id: c.id, nombre: c.nombre || "", apellidos: c.apellidos || "", celular: c.celular || "", ciudad: c.ciudad || "",
        instagram: c.instagram || "", estado: EST_CLI[c.estado] || c.estado, sellos: c.sellos || 0, compras: c.compras || 0, codigo: c.codigo || "" }));
    }
    if (cuales.has("Ventas")) {
      out.Ventas = [];
      E.datos.pedidos.filter(p => p.estado === "vendida").forEach(p => {
        const bruto = p.items.reduce((s, i) => s + i.cant * (i.precio || 0), 0), total = Math.max(0, bruto - (p.descuento || 0));
        const pagado = (p.abonos || []).filter(a => a.tipo === "cobro").reduce((s, a) => s + a.valor, 0);
        p.items.forEach(i => out.Ventas.push({ pid: p.id, iid: i.iid, ref: p.ref, fecha: dia(p.vendido || p.actualizado || p.creado), vendedor: p.vendedor || "", nombre: p.nombre || "",
          celular: p.celular || "", pieza: i.nombre || i.slug, cant: i.cant, precio: i.precio || 0, total, pagado, saldo: Math.max(0, total - pagado) }));
      });
    }
    if (cuales.has("Gastos") || cuales.has("Compras")) {
      const R = window.JohaERP ? await window.JohaERP.recargar(C) : null;
      if (!R) throw new Error("No se pudieron leer gastos y compras.");
      if (cuales.has("Gastos")) out.Gastos = (R.gastos || []).map(g => ({ id: g.id, fecha: dia(g.fecha), categoria: g.categoria, descripcion: g.descripcion || "", medio: g.medio || "", valor: g.valor, autor: g.autor || "" }));
      if (cuales.has("Compras")) out.Compras = (R.compras || []).map(c => ({ id: c.id, fecha: dia(c.fecha), proveedor: c.proveedor, ref: c.ref || "", estado: EST_CO[c.estado] || c.estado,
        piezas: c.items.map(i => `${i.cant} × ${i.nombre || i.slug}`).join(", "), total: c.items.reduce((s, i) => s + i.cant * i.costo, 0) + (c.envio || 0) + (c.impuestos || 0) + (c.otros || 0),
        pagado: c.pagado || 0, medio: c.medio || "", nota: c.nota || "" }));
    }
    return out;
  }

  const INSTRUCCIONES = [
    "JOHA · Datos de Gestión",
    "Corrige aquí y vuelve a subir este archivo en Gestión → Excel. Antes de guardar verás cada cambio y eliges cuáles aplicar.",
    "Las columnas con encabezado vinotinto se pueden cambiar. Las grises son solo para consultar: si las cambias, no pasa nada.",
    "No cambies las columnas «ID», «Código», «Venta» ni «Línea»: así se sabe qué registro es cada fila.",
    "El Excel solo corrige lo que ya existe: no crea ni borra registros. Para crear, usa el panel.",
    "Fechas como 2026-12-23. Precios y valores sin puntos ni signo de pesos (35000).",
    "Inventario: si cambias Existencias queda como un conteo en Movimientos. Pieza, Tipo y Activa se publican desde Inventario → «Publicar cambios».",
    "Ventas: cada fila es una pieza vendida. Fecha, Vendió, Cliente y Celular son de toda la venta. Pagos y entregas se siguen manejando en el panel.",
    "Funciona igual en Google Sheets: Archivo → Importar este archivo y, al terminar, Archivo → Descargar → Microsoft Excel (.xlsx).",
    "Este archivo tiene datos personales de clientes: guárdalo solo en tus equipos y bórralo cuando termines."
  ];

  async function descargar() {
    if (S.ocupado) return;
    S.ocupado = "descargando"; pintar();
    try {
      const cuales = new Set(S.hojas);
      if (!cuales.size) throw new Error("Elige al menos una hoja.");
      const datos = await datosActuales(cuales);
      const hojas = [{ nombre: "Instrucciones", instr: true, cols: [{ w: 120 }], filas: INSTRUCCIONES.map(x => [x]) }];
      Object.keys(HOJAS).filter(n => cuales.has(n)).forEach(n => hojas.push({ nombre: n, cols: HOJAS[n].cols, filas: datos[n] }));
      const a = document.createElement("a");
      a.href = URL.createObjectURL(libro(hojas));
      a.download = `JOHA-gestion-${new Date(Date.now() - 5 * 3600000).toISOString().slice(0, 10)}.xlsx`;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
      C.toast("Excel descargado.");
    } catch (e) { C.toast(e.message, true); }
    S.ocupado = ""; pintar();
  }

  /* =================== comparar el Excel subido con lo actual =================== */
  const serialAFecha = n => new Date(Math.round((n - 25569) * 86400000)).toISOString().slice(0, 10);
  // valor del Excel → valor del sistema (o {error})
  function leerValor(tipo, v) {
    const s = typeof v === "number" ? v : String(v == null ? "" : v).trim();
    const entero = (min, vacio) => {
      if (s === "" || s === null) return vacio ? "" : { error: "está vacío" };
      const n = typeof s === "number" ? s : Number(String(s).replace(/[$\s]/g, "").replace(/\.(?=\d{3}(\D|$))/g, "").replace(",", "."));
      return Number.isInteger(n) && n >= min ? n : { error: `«${v}» no es un número entero${min ? " mayor que 0" : ""}` };
    };
    switch (tipo) {
      case "num": return entero(0, false);
      case "num1": return entero(1, false);
      case "numv": return entero(0, true);
      case "fecha": {
        if (typeof s === "number") return s > 20000 && s < 80000 ? serialAFecha(s) : { error: "fecha no válida" };
        const m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s) || /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s);
        if (!m) return { error: `«${s}» no es una fecha (usa AAAA-MM-DD)` };
        const [a, me, d] = m[1].length === 4 ? [m[1], m[2], m[3]] : [m[3], m[2], m[1]];
        const f = `${a}-${String(me).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
        return isNaN(Date.parse(f)) ? { error: "fecha no válida" } : f;
      }
      case "sino": { const x = norm(s); return ["si", "sí", "s", "x", "1", "true", "verdadero"].includes(x) ? "SI" : ["no", "n", "0", "false", "falso", ""].includes(x) ? "NO" : { error: `escribe SI o NO` }; }
      case "cel": case "celv": {
        let d = String(s).replace(/\D/g, ""); if (d.length === 12 && d.startsWith("57")) d = d.slice(2);
        if (!d) return tipo === "celv" ? "" : { error: "el celular está vacío" };
        return /^3\d{9}$/.test(d) || (tipo === "celv" && /^\d{7,12}$/.test(d)) ? d : { error: `«${s}» no es un celular válido` };
      }
      default: return String(s);
    }
  }
  const igual = (a, b) => String(a == null ? "" : a).trim() === String(b == null ? "" : b).trim();

  async function revisarArchivo(file) {
    S.ocupado = "leyendo"; S.rev = null; S.error = ""; pintar();
    try {
      if (!/\.xlsx$/i.test(file.name)) throw new Error("Sube el archivo en formato Excel (.xlsx). En Google Sheets: Archivo → Descargar → Microsoft Excel.");
      if (file.size > 8 * 1024 * 1024) throw new Error("El archivo es muy grande (máximo 8 MB).");
      const lib = await leerLibro(await file.arrayBuffer());
      const presentes = Object.keys(HOJAS).filter(n => lib[norm(n)]);
      if (!presentes.length) throw new Error("No encontré hojas de Gestión (Inventario, Clientes, Ventas, Gastos o Compras). Usa el Excel que descargas aquí.");
      await C.cargar();                                  // comparar contra lo más reciente
      const act = await datosActuales(new Set(presentes));
      const cambios = [], avisos = [];
      for (const n of presentes) {
        const def = HOJAS[n], tabla = lib[norm(n)].tabla, enc = (tabla[0] || []).map(norm);
        const pos = {}; def.cols.forEach(c => { const i = enc.indexOf(norm(c.t)); if (i >= 0) pos[c.k] = i; });
        const idCol = def.cols.find(c => c.k === def.id);
        if (pos[def.id] == null) { avisos.push(`${n}: falta la columna «${idCol.t}». Esa hoja no se revisó.`); continue; }
        const porId = new Map(act[n].map(r => [String(r[def.id]), r]));
        let sinId = 0, desconocidos = 0;
        const ventasVistas = new Map();   // pid|campo → valor (para que una venta no reciba dos valores distintos)
        for (let r = 1; r < tabla.length; r++) {
          const fila = tabla[r] || [];
          if (!fila.some(v => v !== "" && v != null)) continue;
          const idv = String(fila[pos[def.id]] == null ? "" : fila[pos[def.id]]).trim();
          if (!idv) { sinId++; continue; }
          const cur = porId.get(idv);
          if (!cur) { desconocidos++; continue; }
          for (const c of def.cols) {
            if (!c.ed || pos[c.k] == null) continue;
            const crudo = fila[pos[c.k]];
            let nuevo = c.ed === "lista" ? String(crudo == null ? "" : crudo).trim() : leerValor(c.ed, crudo);
            let error = nuevo && typeof nuevo === "object" ? nuevo.error : "";
            if (!error && c.ed === "lista") {
              const l = c.lista(), hit = l.find(x => norm(x) === norm(nuevo));
              if (!nuevo && c.k === "medio") nuevo = "";
              else if (hit) nuevo = hit; else error = `«${nuevo}» no está en la lista (${l.slice(0, 6).join(", ")}${l.length > 6 ? "…" : ""})`;
            }
            if (!error && c.ed === "texto" && ["nombre", "proveedor"].includes(c.k) && String(nuevo).trim().length < 2 && n !== "Ventas") error = "no puede quedar vacío";
            const antes = cur[c.k];
            if (!error && c.k === "stock" && nuevo === "" && antes !== "") error = "no puede quedar vacío: pon 0 si no hay";
            if (!error && igual(antes, nuevo)) continue;
            // celulares: «300 111 2233» y «3001112233» son el mismo número
            if (!error && (c.ed === "cel" || c.ed === "celv") && igual(String(antes || "").replace(/\D/g, "").replace(/^57(?=\d{10}$)/, ""), nuevo)) continue;
            if (!error && c.venta) {
              const llave = cur.pid + "|" + c.k;
              if (ventasVistas.has(llave)) { if (!igual(ventasVistas.get(llave), nuevo)) error = "otra fila de esta misma venta tiene un valor distinto"; else continue; }
              else ventasVistas.set(llave, nuevo);
            }
            cambios.push({ hoja: n, id: idv, reg: etiquetaReg(n, cur), campo: c.t.replace(/ \(.*\)$/, ""), k: c.k, antes, despues: error ? crudo : nuevo, error, ficha: !!c.ficha, venta: !!c.venta, cur, ok: !error });
          }
        }
        if (sinId) avisos.push(`${n}: ${sinId} ${sinId === 1 ? "fila sin ID se ignoró" : "filas sin ID se ignoraron"} (el Excel no crea registros nuevos).`);
        if (desconocidos) avisos.push(`${n}: ${desconocidos} ${desconocidos === 1 ? "fila con un ID que ya no existe" : "filas con un ID que ya no existe"}.`);
      }
      // las piezas de Inventario sin existencias controladas: precio/costo requieren existencias
      cambios.filter(x => x.hoja === "Inventario" && ["costo", "precio", "minimo", "precio_antes"].includes(x.k) && x.cur.stock === "").forEach(x => {
        const st = cambios.find(y => y.hoja === "Inventario" && y.id === x.id && y.k === "stock" && y.ok && y.despues !== "");
        if (!st) { x.error = "pon también las Existencias (aunque sea 0): el precio vive en el inventario"; x.ok = false; }
      });
      S.rev = { archivo: file.name, cambios, avisos, hojas: presentes };
    } catch (e) { S.error = e.message; }
    S.ocupado = ""; pintar();
  }
  function etiquetaReg(n, r) {
    if (n === "Inventario") return r.nombre || r.slug;
    if (n === "Clientes") return [r.nombre, r.apellidos].filter(Boolean).join(" ") || r.celular;
    if (n === "Ventas") return `${r.ref} · ${r.pieza}`;
    if (n === "Gastos") return `${r.fecha} · ${r.categoria}`;
    return `#${r.id} · ${r.proveedor}`;
  }

  /* =================== aplicar =================== */
  async function aplicar() {
    const elegidos = S.rev.cambios.filter(x => x.ok && x.sel !== false);
    if (!elegidos.length || S.ocupado) return;
    const fichas = elegidos.filter(x => x.ficha), resto = elegidos.filter(x => !x.ficha);
    const agrupar = (hoja, idk, filtro) => {
      const m = new Map();
      resto.filter(x => x.hoja === hoja && (!filtro || filtro(x))).forEach(x => {
        const key = idk(x); if (!m.has(key)) m.set(key, {});
        Object.assign(m.get(key), { [x.k]: x.despues }, hoja === "Inventario" ? { slug: x.id } : hoja === "Ventas" ? (x.venta ? { id: x.cur.pid } : { pedido: x.cur.pid, iid: x.cur.iid }) : { id: Number(x.id) });
      });
      return [...m.values()];
    };
    const cambios = {
      inventario: agrupar("Inventario", x => x.id),
      clientes: agrupar("Clientes", x => x.id),
      ventas: agrupar("Ventas", x => x.cur.pid, x => x.venta),
      lineas: agrupar("Ventas", x => x.cur.iid, x => !x.venta),
      gastos: agrupar("Gastos", x => x.id),
      compras: agrupar("Compras", x => x.id)
    };
    // el inventario sin existencias controladas necesita precio/costo/mínimo completos al crear la fila
    cambios.inventario.forEach(f => { const cur = (S.rev.cambios.find(x => x.hoja === "Inventario" && x.id === f.slug) || {}).cur; if (cur && f.stock === "") delete f.stock; });
    const nServidor = Object.values(cambios).reduce((s, l) => s + l.length, 0);
    const resumen = `${elegidos.length} ${elegidos.length === 1 ? "cambio" : "cambios"}`;
    if (!confirm(`¿Aplicar ${resumen}?${fichas.length ? `\n\n${fichas.length} de nombre, tipo o «activa» de piezas quedarán listos en Inventario para publicarlos.` : ""}`)) return;
    S.ocupado = "aplicando"; pintar();
    try {
      if (nServidor) await C.api("importar", { cambios, vendedores: vendedores() });
      let enCola = 0;
      if (fichas.length && window.JohaInventario) {
        const slugTipo = Object.fromEntries(Object.entries(C.E.tipos || {}).map(([s, n]) => [norm(n), s]));
        const porSlug = new Map();
        fichas.forEach(x => { const p = porSlug.get(x.id) || {}; if (x.k === "nombre") p.nombre = String(x.despues).trim(); if (x.k === "tipo") p.tipo = slugTipo[norm(x.despues)] || x.cur._tipoSlug; if (x.k === "activa") p.inactivo = x.despues === "NO"; porSlug.set(x.id, p); });
        porSlug.forEach((p, slug) => { if (window.JohaInventario.encolar(slug, p)) enCola++; });
      }
      S.rev.cambios.forEach(x => { if (elegidos.includes(x)) x.hecho = true; });
      S.rev.listo = { n: elegidos.length - fichas.length, enCola };
      await C.cargar().catch(() => {});
      if (window.JohaERP) window.JohaERP.recargar(C).catch(() => {});
      if (window.JohaFid && S.rev.cambios.some(x => x.hecho && (x.hoja === "Clientes" || x.hoja === "Ventas"))) window.JohaFid.cargar().catch(() => {});
      C.toast(enCola ? `Listo. ${enCola} ${enCola === 1 ? "pieza quedó" : "piezas quedaron"} en Inventario para publicar.` : "Cambios aplicados.");
    } catch (e) {
      S.error = e.message + (e.datos && e.datos.errores ? "\n• " + e.datos.errores.join("\n• ") : "");
    }
    S.ocupado = ""; pintar();
  }

  /* =================== vista =================== */
  const puedeSubir = () => ((C.E.datos && C.E.datos.yo) || { rol: "admin" }).rol === "admin";
  const mostrar = v => v === "" || v == null ? '<span class="xl-vacio">vacío</span>' : esc(typeof v === "number" ? v.toLocaleString("es-CO") : v);
  function pintar() {
    if (!C || C.E.vista !== "excel") return;
    const ocup = S.ocupado, R = S.rev;
    let rev = "";
    if (S.error) rev = `<div class="xl-error" role="alert"><b>No se pudo:</b> ${esc(S.error).replace(/\n/g, "<br>")}</div>`;
    if (R) {
      const validos = R.cambios.filter(x => x.ok && !x.hecho), errores = R.cambios.filter(x => !x.ok), sel = validos.filter(x => x.sel !== false);
      const porHoja = R.hojas.map(h => [h, R.cambios.filter(x => x.hoja === h && !x.hecho).length]);
      rev += `<section class="bloque xl-rev">
        <div class="xl-rev-cab"><div><h2>Cambios encontrados</h2><p class="erp-ayuda">En <b>${esc(R.archivo)}</b>: ${porHoja.map(([h, n]) => `${h} ${n}`).join(" · ")}</p></div>
          ${validos.length ? `<div class="erp-acc"><button type="button" class="btn-sec" id="xl-todos">${sel.length === validos.length ? "Quitar todos" : "Marcar todos"}</button><button type="button" class="btn-pri" id="xl-aplicar"${ocup || !sel.length ? " disabled" : ""}>${ocup === "aplicando" ? "Aplicando…" : `Aplicar ${sel.length} ${sel.length === 1 ? "cambio" : "cambios"}`}</button></div>` : ""}</div>
        ${R.listo ? `<div class="xl-ok">✓ Se aplicaron ${R.listo.n} ${R.listo.n === 1 ? "cambio" : "cambios"}.${R.listo.enCola ? ` ${R.listo.enCola} ${R.listo.enCola === 1 ? "pieza tiene" : "piezas tienen"} cambios de ficha listos: <button type="button" class="btn-min" id="xl-inv">Ir a Inventario y publicar</button>` : ""}</div>` : ""}
        ${R.avisos.length ? `<ul class="xl-avisos">${R.avisos.map(a => `<li>${esc(a)}</li>`).join("")}</ul>` : ""}
        ${errores.length ? `<p class="xl-err-t"><b>${errores.length} ${errores.length === 1 ? "valor por corregir" : "valores por corregir"}</b> (no se aplican hasta que los corrijas en el Excel y lo subas de nuevo):</p>` : ""}
        ${R.cambios.length ? `<div class="tabla-caja"><table class="xl-tabla"><thead><tr><th></th><th>Hoja</th><th>Registro</th><th>Campo</th><th>Antes</th><th>Después</th></tr></thead><tbody>
          ${R.cambios.map((x, i) => `<tr class="${x.hecho ? "hecho" : x.ok ? "" : "mal"}"><td>${x.hecho ? "✓" : x.ok ? `<input type="checkbox" data-xl="${i}" aria-label="Aplicar este cambio"${x.sel !== false ? " checked" : ""}>` : "⚠"}</td>
            <td>${esc(x.hoja)}</td><td>${esc(x.reg)}</td><td>${esc(x.campo)}${x.ficha ? ' <small class="xl-tag">ficha</small>' : ""}</td>
            <td class="xl-antes">${mostrar(x.antes)}</td><td class="xl-desp">${mostrar(x.despues)}${x.error ? `<small class="xl-msg">${esc(x.error)}</small>` : ""}</td></tr>`).join("")}
          </tbody></table></div>` : '<p class="vacio">El Excel es igual a lo que hay en Gestión: no hay nada que cambiar.</p>'}
      </section>`;
    }
    C.vista.innerHTML = `
      <div class="cab"><div><h1>Excel</h1><p>Descarga los datos en un Excel, corrígelos en Excel o en Google Sheets y súbelo. Antes de guardar ves cada cambio y eliges cuáles aplicar.</p></div></div>
      <div class="dos-col xl-pasos">
        <section class="bloque xl-paso"><span class="xl-n">1</span><h2>Descargar</h2>
          <p class="erp-ayuda">Elige qué hojas quieres. Las columnas con encabezado vinotinto se pueden corregir; las grises son para consultar.</p>
          <div class="xl-hojas">${Object.keys(HOJAS).map(n => `<label class="chk"><input type="checkbox" data-hoja="${n}"${S.hojas.has(n) ? " checked" : ""}> ${n}</label>`).join("")}</div>
          <button type="button" class="btn-pri" id="xl-bajar"${ocup ? " disabled" : ""}>${ocup === "descargando" ? "Preparando…" : "Descargar Excel"}</button>
          <p class="xl-nota">Tiene datos personales de clientes: guárdalo solo en tus equipos.</p>
        </section>
        <section class="bloque xl-paso"><span class="xl-n">2</span><h2>Subir el Excel corregido</h2>
          ${puedeSubir() ? `<label class="xl-zona${ocup === "leyendo" ? " ocupada" : ""}" id="xl-zona"><input type="file" id="xl-archivo" accept=".xlsx"${ocup ? " disabled" : ""}>
              <b>${ocup === "leyendo" ? "Revisando…" : "Elige o arrastra el archivo .xlsx"}</b><small>Nada se guarda hasta que confirmes.</small></label>
            <ul class="xl-reglas"><li>Solo corrige lo que ya existe: no crea ni borra.</li><li>Cada importación queda en Equipo → Registro de cambios.</li><li>Desde Google Sheets: Archivo → Descargar → Microsoft Excel (.xlsx).</li></ul>`
          : `<p class="erp-ayuda">Solo un administrador puede subir cambios. Tú puedes descargar el Excel para consultar.</p>`}
        </section>
      </div>
      ${rev}`;
    const v = C.vista;
    v.querySelectorAll("[data-hoja]").forEach(c => c.addEventListener("change", () => { c.checked ? S.hojas.add(c.dataset.hoja) : S.hojas.delete(c.dataset.hoja); }));
    v.querySelector("#xl-bajar").addEventListener("click", descargar);
    const arch = v.querySelector("#xl-archivo");
    if (arch) arch.addEventListener("change", () => { if (arch.files[0]) revisarArchivo(arch.files[0]); });
    const zona = v.querySelector("#xl-zona");
    if (zona) {
      ["dragenter", "dragover"].forEach(ev => zona.addEventListener(ev, e => { e.preventDefault(); zona.classList.add("encima"); }));
      ["dragleave", "drop"].forEach(ev => zona.addEventListener(ev, () => zona.classList.remove("encima")));
      zona.addEventListener("drop", e => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f && !S.ocupado) revisarArchivo(f); });
    }
    v.querySelectorAll("[data-xl]").forEach(c => c.addEventListener("change", () => { R.cambios[+c.dataset.xl].sel = c.checked; pintar(); }));
    const todos = v.querySelector("#xl-todos");
    if (todos) todos.addEventListener("click", () => { const val = R.cambios.filter(x => x.ok && !x.hecho), marcar = val.some(x => x.sel === false); val.forEach(x => { x.sel = marcar; }); pintar(); });
    const ap = v.querySelector("#xl-aplicar"); if (ap) ap.addEventListener("click", aplicar);
    const inv = v.querySelector("#xl-inv"); if (inv) inv.addEventListener("click", () => C.irA("inventario"));
  }

  window.JohaExcel = { vista(ctx) { C = ctx; pintar(); } };
})();
