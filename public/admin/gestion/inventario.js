/* Inventario (Gestión JOHA): todas las piezas, activas e inactivas, en un solo lugar.
   - Colores por existencias: Disponible (verde) · Pocas, bajo el mínimo (ámbar) · Agotada (rojo) · Sin controlar (gris).
   - Filtros por existencias, activas/inactivas, tipo, material, para quién y faltantes (sin precio, sin costo,
     sin foto sin fondo); vista en tarjetas o en tabla.
   - Edición completa de la ficha (datos y fotos) y, con los botones de siempre, precio, compras y conteos.
   - Los cambios de la ficha se juntan y «Publicar cambios» los sube en UNA sola publicación;
     precio, costo y existencias se guardan al instante (no publican el sitio).
   - Borrar definitivamente varias piezas a la vez (ficha, fotos y fila de inventario), confirmando con BORRAR.
     Sus ventas y movimientos se conservan. */
(function () {
  "use strict";
  const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const norm = s => String(s == null ? "" : s).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
  const PARA = [["mujer", "Mujer"], ["hombre", "Hombre"], ["unisex", "Unisex"]];
  const MAT = [["rodio", "Rodio"], ["plata", "Plata"], ["oro", "Baño en oro"]];
  const EST = { disponible: "Disponible", pocas: "Pocas", agotada: "Agotada", sin: "Sin controlar" };
  const MAX_LADO = 1200, MAX_EXTRAS = 5, LIM_ARCH = 20000;
  const inactiva = f => f.inactivo === true || f.borrador === true;

  let C = null;
  const S = {
    estado: "nada", error: "", lista: [], arbol: null,
    cambios: new Map(),          // slug -> ficha nueva (copia completa)
    fotos: new Map(),            // ruta pública nueva (/images/productos/x.webp) -> { blob, url }
    sel: new Set(),
    f: { stock: "", act: "", tipo: "", mat: "", para: "", falta: "", q: "" },
    orden: "recientes",
    vistaTabla: false, ocupado: false
  };
  try { S.vistaTabla = localStorage.getItem("joha-inv-vista") === "tabla"; } catch (e) {}

  /* ---------- GitHub ---------- */
  async function gh(ruta, opciones) {
    const r = await fetch("https://api.github.com/repos/" + C.E.datos.repo + ruta, Object.assign({}, opciones, {
      headers: Object.assign({ Authorization: "Bearer " + C.token(), Accept: "application/vnd.github+json" }, opciones && opciones.body ? { "Content-Type": "application/json" } : {})
    }));
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(d.message || ("GitHub respondió " + r.status)), { status: r.status });
    return d;
  }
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
  const msgError = e => e.status === 401 || e.status === 403 ? "tu sesión venció, vuelve a entrar al panel." : e.message;

  async function leer() {
    S.estado = "cargando"; S.error = "";
    if (C.E.vista === "inventario") pintar();
    try {
      const [o, n] = C.E.datos.repo.split("/");
      const r = await fetch("https://api.github.com/graphql", {
        method: "POST",
        headers: { Authorization: "Bearer " + C.token(), "Content-Type": "application/json" },
        body: JSON.stringify({ query: `query($o:String!,$n:String!){repository(owner:$o,name:$n){object(expression:"main:content/productos"){... on Tree{entries{name object{... on Blob{text}}}}}}}`, variables: { o, n } })
      });
      const d = await r.json();
      if (!r.ok || d.errors) throw Object.assign(new Error((d.errors && d.errors[0] && d.errors[0].message) || "GitHub respondió " + r.status), { status: r.status });
      const entradas = (((d.data || {}).repository || {}).object || {}).entries || [];
      S.lista = entradas.filter(e => /\.json$/.test(e.name) && e.object && e.object.text).map(e => {
        try { return { slug: e.name.replace(/\.json$/, ""), ficha: JSON.parse(e.object.text) }; } catch (x) { return null; }
      }).filter(Boolean).sort((a, b) => String(b.ficha.fecha || "").localeCompare(String(a.ficha.fecha || "")) || String(a.ficha.nombre).localeCompare(String(b.ficha.nombre)));
      S.estado = "listo";
      medirArbol();
    } catch (e) {
      S.estado = "error";
      S.error = e.status === 401 || e.status === 403 ? "Tu sesión venció: vuelve a entrar al panel." : e.message;
    }
    if (C.E.vista === "inventario") pintar();
  }
  // archivos del sitio (para el medidor de espacio y para saber qué fotos existen al borrar)
  async function medirArbol() {
    try {
      const ref = await gh("/git/ref/heads/main");
      const t = await gh(`/git/trees/${ref.object.sha}?recursive=1`);
      S.arbol = new Set(t.tree.filter(x => x.type === "blob").map(x => x.path));
    } catch (e) { S.arbol = null; }
    if (C.E.vista === "inventario") pintar();
  }

  /* ---------- datos ---------- */
  const actual = x => S.cambios.get(x.slug) || x.ficha;
  const buscar = slug => S.lista.find(y => y.slug === slug);
  function cambiar(slug, parche) {
    const x = buscar(slug); if (!x) return;
    const nueva = Object.assign({}, actual(x), parche);
    if (parche.inactivo === false) delete nueva.borrador;
    Object.keys(nueva).forEach(k => { if (nueva[k] === undefined) delete nueva[k]; });
    const limpio = f => JSON.stringify(Object.assign({}, f, { borrador: undefined }));
    if (limpio(nueva) === limpio(x.ficha) && inactiva(nueva) === inactiva(x.ficha)) S.cambios.delete(slug); else S.cambios.set(slug, nueva);
  }
  const fotosDe = f => [f.image, ...(Array.isArray(f.galeria) ? f.galeria.map(g => g && (g.foto || g)) : []), f.foto_portada].filter(u => typeof u === "string" && u);
  const urlFoto = u => (S.fotos.get(u) || {}).url || u;

  // estado de existencias: decide el color de la pieza
  function estado(slug, f) {
    const i = C.E.inv.get(slug);
    if (!i) return f && f.agotado ? "agotada" : "sin";
    if (Number(i.stock) <= 0) return "agotada";
    if (i.minimo > 0 && i.stock <= i.minimo) return "pocas";
    return "disponible";
  }
  const retirada = (slug, f) => !!(f && f.descontinuada) || ((C.E.datos && C.E.datos.retiradas) || []).includes(slug);

  function pasa(x, sinCampo) {
    const f = actual(x), F = S.f, i = C.E.inv.get(x.slug);
    if (sinCampo !== "stock" && F.stock && estado(x.slug, f) !== F.stock) return false;
    if (sinCampo !== "act" && F.act === "activas" && inactiva(f)) return false;
    if (sinCampo !== "act" && F.act === "inactivas" && !inactiva(f)) return false;
    if (F.tipo && f.tipo !== F.tipo) return false;
    if (F.mat && (f.material || "rodio") !== F.mat) return false;
    if (F.para && (f.para || "mujer") !== F.para) return false;
    if (F.falta === "precio" && i && i.precio > 0) return false;
    if (F.falta === "costo" && i && i.costo > 0) return false;
    if (F.falta === "sinfondo" && f.foto_portada) return false;
    if (F.falta === "cambios" && !S.cambios.has(x.slug)) return false;
    const q = norm(F.q);
    return !q || norm([f.nombre, x.slug, C.E.tipos[f.tipo] || f.tipo].join(" ")).includes(q);
  }
  /* ordenar */
  const ORDEN = [["recientes", "Más recientes"], ["precio-desc", "Precio: mayor a menor"], ["precio-asc", "Precio: menor a mayor"],
    ["activas", "Activas primero"], ["inactivas", "Inactivas primero"], ["agotadas", "Agotadas primero"],
    ["stock-desc", "Más stock primero"], ["stock-asc", "Menos stock primero"], ["vendidas", "Más vendidas"], ["nombre", "Nombre (A-Z)"]];
  const RANGO_EST = { agotada: 0, pocas: 1, disponible: 2, sin: 3 };
  function ordenar(l) {
    const f = x => actual(x), inv = x => C.E.inv.get(x.slug);
    const precio = x => (inv(x) && inv(x).precio) || 0, stock = x => (inv(x) ? Number(inv(x).stock) : -1);
    const vend = x => Math.max(0, (C.E.tot.get(x.slug) || {}).vendidas || 0);
    const rec = (a, b) => String(f(b).fecha || "").localeCompare(String(f(a).fecha || "")) || String(f(a).nombre).localeCompare(String(f(b).nombre), "es");
    const cmp = {
      recientes: rec,
      "precio-desc": (a, b) => (precio(b) - precio(a)) || rec(a, b),
      // las que no tienen precio van al final
      "precio-asc": (a, b) => ((precio(a) || Infinity) - (precio(b) || Infinity)) || rec(a, b),
      activas: (a, b) => (inactiva(f(a)) - inactiva(f(b))) || rec(a, b),
      inactivas: (a, b) => (inactiva(f(b)) - inactiva(f(a))) || rec(a, b),
      agotadas: (a, b) => (RANGO_EST[estado(a.slug, f(a))] - RANGO_EST[estado(b.slug, f(b))]) || rec(a, b),
      "stock-desc": (a, b) => (stock(b) - stock(a)) || rec(a, b),
      "stock-asc": (a, b) => ((stock(a) < 0 ? Infinity : stock(a)) - (stock(b) < 0 ? Infinity : stock(b))) || rec(a, b),
      vendidas: (a, b) => (vend(b) - vend(a)) || rec(a, b),
      nombre: (a, b) => String(f(a).nombre || a.slug).localeCompare(String(f(b).nombre || b.slug), "es")
    }[S.orden] || rec;
    return l.slice().sort((a, b) => cmp(a, b) || (a.slug < b.slug ? -1 : 1));
  }
  const filtradas = () => ordenar(S.lista.filter(x => pasa(x)));

  /* ---------- vista ---------- */
  const opciones = (lista, valor) => lista.map(([v, t]) => `<option value="${esc(v)}"${v === valor ? " selected" : ""}>${esc(t)}</option>`).join("");
  const sw = (activo, slug) => `<button type="button" class="sw${activo ? " on" : ""}" role="switch" aria-checked="${activo}" data-act="${esc(slug)}" aria-label="Se ve en la página">
      <span class="sw-pista" aria-hidden="true"><span class="sw-bola"></span></span><span class="sw-t">${activo ? "Activa" : "Inactiva"}</span></button>`;
  const lapiz = `<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M4 20h4L19 9l-4-4L4 16v4z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>`;

  function chipEstado(slug, f) {
    const e = estado(slug, f), i = C.E.inv.get(slug);
    const det = i ? (e === "agotada" ? "stock 0" : `stock ${i.stock}${e === "pocas" ? ` · mín. ${i.minimo}` : ""}`) : (e === "agotada" ? "marcada a mano" : "no lleva existencias");
    return `<span class="est est-${e}"><span class="pt" aria-hidden="true"></span>${EST[e]} <small>${det}</small></span>`;
  }
  function etiquetas(x, f) {
    const t = [];
    if (S.cambios.has(x.slug)) t.push(`<span class="tag pend">Sin publicar</span>`);
    if (retirada(x.slug, f)) t.push(`<span class="tag ret">Retirada del catálogo</span>`);
    if (f.destacado) t.push(`<span class="tag">Portada</span>`);
    if (f.regalo) t.push(`<span class="tag">Regalo</span>`);
    if (f.foto_portada) t.push(`<span class="tag">Foto sin fondo</span>`);
    return t.join("");
  }
  function precioBtn(x) {
    const i = C.E.inv.get(x.slug);
    return `<button type="button" class="prod-precio${i && i.precio ? "" : " sin"}" data-precio="${esc(x.slug)}" title="Precio, costo y descuento">${i && i.precio ? C.pesos(i.precio) : "Poner precio"}${lapiz}</button>`;
  }
  function botones(x) {
    const i = C.E.inv.get(x.slug);
    return `<button type="button" class="btn-min" data-editar="${esc(x.slug)}">Editar</button>
      ${i ? `<button type="button" class="btn-min" data-mov="compra" data-slug="${esc(x.slug)}">Compra</button><button type="button" class="btn-min" data-mov="ajuste" data-slug="${esc(x.slug)}">Contar</button>`
        : `<button type="button" class="btn-min" data-mov="agregar" data-slug="${esc(x.slug)}">Llevar existencias</button>`}`;
  }
  const meta = f => `${esc(C.E.tipos[f.tipo] || f.tipo || "Sin tipo")} · ${esc((MAT.find(m => m[0] === (f.material || "rodio")) || ["", "Rodio"])[1])} · ${esc((PARA.find(p => p[0] === (f.para || "mujer")) || ["", "Mujer"])[1])}`;

  function tarjeta(x) {
    const f = actual(x), act = !inactiva(f), e = estado(x.slug, f), n = fotosDe(f).length - (f.foto_portada ? 1 : 0);
    return `<li class="inv-card e-${e}${act ? "" : " off"}${S.sel.has(x.slug) ? " sel" : ""}" data-slug="${esc(x.slug)}">
      <label class="inv-check" title="Seleccionar"><input type="checkbox" data-sel="${esc(x.slug)}"${S.sel.has(x.slug) ? " checked" : ""} aria-label="Seleccionar ${esc(f.nombre)}"></label>
      <button type="button" class="inv-foto" data-editar="${esc(x.slug)}" aria-label="Editar ${esc(f.nombre)}">${f.image ? `<img src="${esc(urlFoto(f.image))}" alt="" loading="lazy">` : `<span class="prod-sin"></span>`}${n > 1 ? `<span class="n-fotos">${n} fotos</span>` : ""}</button>
      <div class="inv-cuerpo">
        <b class="inv-nom">${esc(f.nombre || x.slug)}</b>
        <small class="inv-meta">${meta(f)}</small>
        <div class="inv-chips">${chipEstado(x.slug, f)}${etiquetas(x, f)}</div>
        <div class="inv-linea">${precioBtn(x)}${sw(act, x.slug)}</div>
        <div class="inv-acc">${botones(x)}</div>
      </div></li>`;
  }
  function fila(x) {
    const f = actual(x), act = !inactiva(f), e = estado(x.slug, f), i = C.E.inv.get(x.slug), t = C.E.tot.get(x.slug) || {};
    return `<tr class="e-${e}${act ? "" : " off"}${S.sel.has(x.slug) ? " sel" : ""}">
      <td class="chk-td"><input type="checkbox" data-sel="${esc(x.slug)}"${S.sel.has(x.slug) ? " checked" : ""} aria-label="Seleccionar ${esc(f.nombre)}"></td>
      <td><div class="pieza">${f.image ? `<img src="${esc(urlFoto(f.image))}" alt="" loading="lazy">` : ""}<div><div class="nom">${esc(f.nombre || x.slug)}</div><div class="tipo">${meta(f)}</div><div class="inv-chips">${etiquetas(x, f)}</div></div></div></td>
      <td>${chipEstado(x.slug, f)}</td>
      <td>${sw(act, x.slug)}</td>
      <td class="num">${i ? i.stock : "—"}</td><td class="num">${i ? i.minimo : "—"}</td><td class="num">${Math.max(0, t.vendidas || 0)}</td>
      <td class="num">${i && i.costo ? C.pesos(i.costo) : "—"}</td><td class="num">${precioBtn(x)}</td>
      <td class="menu-td"><button type="button" class="btn-menu" data-menu="${esc(x.slug)}" aria-label="Acciones de ${esc(f.nombre)}" aria-haspopup="menu">⋯</button></td></tr>`;
  }

  function pintar() {
    const v = C.vista;
    if (S.estado === "error") { v.innerHTML = cabecera() + `<p class="vacio">No se pudieron leer las piezas: ${esc(S.error)} <button type="button" class="btn-min" id="i-recargar">Reintentar</button></p>`; return enlazar(); }
    if (S.estado !== "listo") { v.innerHTML = cabecera() + `<p class="vacio">Cargando piezas…</p>`; return enlazar(); }
    const F = S.f, todas = S.lista;
    // conteos: cada filtro cuenta con los demás filtros aplicados
    const cuentaSt = e => todas.filter(x => pasa(x, "stock") && estado(x.slug, actual(x)) === e).length;
    const cuentaAct = a => todas.filter(x => pasa(x, "act") && (a === "activas" ? !inactiva(actual(x)) : inactiva(actual(x)))).length;
    const lista = filtradas();
    const pg = C.paginar("inv", lista);
    // resumen
    const n = e => todas.filter(x => estado(x.slug, actual(x)) === e).length;
    const nIn = todas.filter(x => inactiva(actual(x))).length;
    let costo = 0, venta = 0, unidades = 0;
    C.E.inv.forEach(i => { if (i.stock > 0) { costo += i.stock * (i.costo || 0); venta += i.stock * (i.precio || 0); unidades += i.stock; } });
    const activas = todas.length - nIn;
    const archivos = S.arbol ? [...S.arbol].filter(p => p.startsWith("public/")).length + activas + 6 : null;
    const pctArch = archivos == null ? 0 : Math.min(100, Math.round(archivos / LIM_ARCH * 100));
    const tile = (k, et, val, cls) => `<button type="button" class="inv-kpi ${cls}" data-kpi="${k}" aria-pressed="${k === "inactivas" ? F.act === "inactivas" : F.stock === k}"><span class="pt" aria-hidden="true"></span><span class="et">${et}</span><span class="val">${val}</span></button>`;
    const tipos = Object.entries(C.E.tipos);
    const selVis = lista.filter(x => S.sel.has(x.slug)).length;
    v.innerHTML = cabecera() + `
      <div class="inv-resumen">
        ${tile("disponible", "Disponibles", n("disponible"), "k-disponible")}${tile("pocas", "Pocas (bajo el mínimo)", n("pocas"), "k-pocas")}${tile("agotada", "Agotadas", n("agotada"), "k-agotada")}${tile("sin", "Sin controlar", n("sin"), "k-sin")}${tile("inactivas", "Inactivas", nIn, "k-inactiva")}
        <div class="inv-kpi plano"><span class="et">Valor del inventario</span><span class="val">${C.pesos(costo)}</span><small>${unidades} ${unidades === 1 ? "pieza" : "piezas"} a costo · ${C.pesos(venta)} a precio de venta</small></div>
        <div class="inv-kpi plano${pctArch >= 100 ? " lleno" : pctArch >= 80 ? " alto" : ""}"><span class="et">Espacio en Cloudflare</span><span class="val">${archivos == null ? "…" : archivos.toLocaleString("es-CO")}</span><small>${archivos == null ? "Midiendo…" : `de ${LIM_ARCH.toLocaleString("es-CO")} archivos (${pctArch} %)`}</small><span class="uso-barra" aria-hidden="true"><i style="width:${pctArch}%"></i></span></div>
      </div>
      <div class="barra inv-barra">
        <div class="filtros" role="group" aria-label="Existencias">
          <button type="button" class="chip" data-fs="" aria-pressed="${!F.stock}">Todas</button>
          ${Object.entries(EST).map(([k, t]) => `<button type="button" class="chip c-${k}" data-fs="${k}" aria-pressed="${F.stock === k}"><span class="pt" aria-hidden="true"></span>${t} <span>${cuentaSt(k)}</span></button>`).join("")}
        </div>
        <div class="filtros" role="group" aria-label="En la página">
          <button type="button" class="chip" data-fa="" aria-pressed="${!F.act}">Activas e inactivas</button>
          <button type="button" class="chip" data-fa="activas" aria-pressed="${F.act === "activas"}">Activas <span>${cuentaAct("activas")}</span></button>
          <button type="button" class="chip" data-fa="inactivas" aria-pressed="${F.act === "inactivas"}">Inactivas <span>${cuentaAct("inactivas")}</span></button>
        </div>
      </div>
      <div class="barra inv-barra">
        <select data-fsel="tipo" aria-label="Tipo"><option value="">Todos los tipos</option>${opciones(tipos, F.tipo)}</select>
        <select data-fsel="mat" aria-label="Material"><option value="">Todo material</option>${opciones(MAT, F.mat)}</select>
        <select data-fsel="para" aria-label="Para quién"><option value="">Para todos</option>${opciones(PARA, F.para)}</select>
        <select data-fsel="falta" aria-label="Faltantes"><option value="">Sin filtro de faltantes</option>${opciones([["precio", "Sin precio"], ["costo", "Sin costo"], ["sinfondo", "Sin foto sin fondo"], ["cambios", "Con cambios sin publicar"]], F.falta)}</select>
        <input class="buscar" id="i-buscar" type="search" placeholder="Buscar por nombre" value="${esc(F.q)}" aria-label="Buscar pieza">
        <label class="inv-orden"><span>Ordenar</span><select id="i-orden" aria-label="Ordenar">${opciones(ORDEN, S.orden)}</select></label>
        <div class="inv-vista" role="group" aria-label="Vista"><button type="button" class="chip" data-vt="0" aria-pressed="${!S.vistaTabla}">Tarjetas</button><button type="button" class="chip" data-vt="1" aria-pressed="${S.vistaTabla}">Tabla</button></div>
      </div>
      <div class="inv-sel">
        <label class="chk"><input type="checkbox" id="i-todas"${lista.length && selVis === lista.length ? " checked" : ""}> Seleccionar las ${lista.length} del filtro</label>
        ${S.sel.size ? `<b>${S.sel.size} ${S.sel.size === 1 ? "seleccionada" : "seleccionadas"}</b>
          <button type="button" class="btn-min" data-masivo="activar">Activar</button><button type="button" class="btn-min" data-masivo="desactivar">Desactivar</button>
          <button type="button" class="btn-min peligro" data-masivo="borrar">Borrar definitivamente</button><button type="button" class="btn-min" data-masivo="limpiar">Quitar selección</button>` : `<span class="ayuda">Selecciona piezas para activarlas, desactivarlas o borrarlas.</span>`}
        ${hayFiltro() ? `<button type="button" class="btn-min" id="i-limpiar">Limpiar filtros</button>` : ""}
      </div>
      ${!lista.length ? `<p class="vacio">Ninguna pieza coincide con los filtros.</p>`
        : S.vistaTabla ? `<div class="tabla-caja inv-tabla"><table><thead><tr><th></th><th>Pieza</th><th>Existencias</th><th>En la página</th><th class="num">Stock</th><th class="num">Mínimo</th><th class="num">Vendidas</th><th class="num">Costo</th><th class="num">Precio</th><th></th></tr></thead><tbody>${pg.items.map(fila).join("")}</tbody></table></div>${pg.nav}`
        : `<ul class="inv-lista">${pg.items.map(tarjeta).join("")}</ul>${pg.nav}`}
      ${S.cambios.size ? `<div class="prod-guardar" role="region" aria-label="Cambios sin publicar"><span><b>${S.cambios.size}</b> ${S.cambios.size === 1 ? "pieza con cambios sin publicar" : "piezas con cambios sin publicar"}</span>
        <button type="button" class="btn-sec" id="i-deshacer">Deshacer</button><button type="button" class="btn-pri" id="i-publicar"${S.ocupado ? " disabled" : ""}>${S.ocupado ? "Publicando…" : `Publicar ${S.cambios.size} ${S.cambios.size === 1 ? "cambio" : "cambios"}`}</button></div>` : ""}`;
    enlazar();
  }
  const hayFiltro = () => Object.values(S.f).some(Boolean);
  const cabecera = () => `<div class="cab"><div><h1>Inventario</h1><p>Todas tus piezas, activas e inactivas. El color dice cómo están las existencias. Toca una pieza para editarla (datos y fotos) y pulsa «Publicar cambios» para subir todo junto. Precio, compras y conteos se guardan al instante.</p></div>
      <div class="acc-fila">${["admin", "inventario"].includes(((C.E.datos || {}).yo || { rol: "admin" }).rol) ? '<button type="button" class="btn-pri" id="i-nueva">+ Nueva pieza</button>' : ""}<button type="button" class="btn-sec" id="i-recargar2">Actualizar</button></div></div>`;

  function enlazar() {
    const v = C.vista, rp = () => { C.E.pag.inv = 1; pintar(); };
    const nv = v.querySelector("#i-nueva");
    if (nv) nv.addEventListener("click", () => window.JohaCarga ? window.JohaCarga.nuevaPieza({ E: C.E, api: C.api, toast: C.toast, cargar: C.cargar, token: C.token }) : C.toast("No se pudo abrir el formulario.", true));
    [v.querySelector("#i-recargar"), v.querySelector("#i-recargar2")].forEach(b => b && b.addEventListener("click", () => {
      if (S.cambios.size && !confirm("Tienes cambios sin publicar. ¿Descartarlos y volver a cargar?")) return;
      limpiarCambios(); C.cargar().catch(() => {}); leer();
    }));
    if (S.estado !== "listo") return;
    v.querySelectorAll("[data-kpi]").forEach(b => b.addEventListener("click", () => {
      const k = b.dataset.kpi;
      if (k === "inactivas") { S.f.act = S.f.act === "inactivas" ? "" : "inactivas"; }
      else S.f.stock = S.f.stock === k ? "" : k;
      rp();
    }));
    v.querySelectorAll("[data-fs]").forEach(b => b.addEventListener("click", () => { S.f.stock = b.dataset.fs; rp(); }));
    v.querySelectorAll("[data-fa]").forEach(b => b.addEventListener("click", () => { S.f.act = b.dataset.fa; rp(); }));
    v.querySelectorAll("[data-fsel]").forEach(s => s.addEventListener("change", () => { S.f[s.dataset.fsel] = s.value; rp(); }));
    v.querySelectorAll("[data-vt]").forEach(b => b.addEventListener("click", () => {
      S.vistaTabla = b.dataset.vt === "1";
      try { localStorage.setItem("joha-inv-vista", S.vistaTabla ? "tabla" : "tarjetas"); } catch (e) {}
      pintar(); if (C.etiquetas) C.etiquetas();
    }));
    const q = v.querySelector("#i-buscar");
    q.addEventListener("input", () => {
      S.f.q = q.value; C.E.pag.inv = 1; clearTimeout(pintar.t);
      pintar.t = setTimeout(() => { pintar(); if (C.etiquetas) C.etiquetas(); const n = C.vista.querySelector("#i-buscar"); n.focus(); n.setSelectionRange(n.value.length, n.value.length); }, 250);
    });
    v.querySelector("#i-orden").addEventListener("change", e => { S.orden = e.target.value; rp(); if (C.etiquetas) C.etiquetas(); });
    v.querySelectorAll("[data-menu]").forEach(b => b.addEventListener("click", e => { e.stopPropagation(); menu(b); }));
    const lim = v.querySelector("#i-limpiar"); if (lim) lim.addEventListener("click", () => { S.f = { stock: "", act: "", tipo: "", mat: "", para: "", falta: "", q: "" }; rp(); });
    v.querySelectorAll("[data-act]").forEach(b => b.addEventListener("click", () => {
      const x = buscar(b.dataset.act); if (!x) return;
      cambiar(x.slug, { inactivo: !inactiva(actual(x)) }); pintar();
    }));
    v.querySelectorAll("[data-sel]").forEach(c => c.addEventListener("change", () => { if (c.checked) S.sel.add(c.dataset.sel); else S.sel.delete(c.dataset.sel); pintar(); }));
    const todas = v.querySelector("#i-todas");
    if (todas) todas.addEventListener("change", () => { filtradas().forEach(x => { if (todas.checked) S.sel.add(x.slug); else S.sel.delete(x.slug); }); pintar(); });
    v.querySelectorAll("[data-masivo]").forEach(b => b.addEventListener("click", () => {
      const k = b.dataset.masivo, sel = [...S.sel].filter(buscar);
      if (k === "limpiar") { S.sel.clear(); return pintar(); }
      if (k === "borrar") return borrar(sel);
      sel.forEach(s => cambiar(s, { inactivo: k === "desactivar" }));
      pintar();
      C.toast(`${sel.length} ${sel.length === 1 ? "pieza" : "piezas"} para ${k}. Pulsa «Publicar cambios».`);
    }));
    v.querySelectorAll("[data-editar]").forEach(b => b.addEventListener("click", () => editar(b.dataset.editar)));
    v.querySelectorAll("[data-precio]").forEach(b => b.addEventListener("click", () => {
      const x = buscar(b.dataset.precio); if (x) C.abrir(C.E.inv.has(x.slug) ? "editar" : "agregar", x.slug, actual(x).nombre);
    }));
    v.querySelectorAll("[data-mov]").forEach(b => b.addEventListener("click", () => {
      const x = buscar(b.dataset.slug); if (x) C.abrir(b.dataset.mov, x.slug, actual(x).nombre);
    }));
    const d = v.querySelector("#i-deshacer"); if (d) d.addEventListener("click", () => { if (confirm("¿Descartar los cambios sin publicar?")) { limpiarCambios(); pintar(); } });
    const g = v.querySelector("#i-publicar"); if (g) g.addEventListener("click", publicar);
  }
  /* menú «⋯» de cada fila de la tabla: flota sobre la página para que la tabla no se corte */
  let menuAbierto = null;
  function cerrarMenu() { if (menuAbierto) { menuAbierto.el.remove(); menuAbierto.btn.setAttribute("aria-expanded", "false"); menuAbierto = null; } }
  function menu(btn) {
    const mismo = menuAbierto && menuAbierto.btn === btn;
    cerrarMenu(); if (mismo) return;
    const x = buscar(btn.dataset.menu); if (!x) return;
    const i = C.E.inv.get(x.slug);
    const el = document.createElement("div");
    el.className = "menu-flot"; el.setAttribute("role", "menu");
    el.innerHTML = `<button type="button" role="menuitem" data-m="editar">Editar pieza y fotos</button>
      <button type="button" role="menuitem" data-m="${i ? "editar-precio" : "agregar"}">${i ? "Precio, costo y descuento" : "Llevar existencias y precio"}</button>
      ${i ? `<button type="button" role="menuitem" data-m="compra">Registrar compra</button><button type="button" role="menuitem" data-m="ajuste">Corregir stock (contar)</button>` : ""}
      <button type="button" role="menuitem" data-m="act">${inactiva(actual(x)) ? "Activar" : "Desactivar"}</button>
      <button type="button" role="menuitem" class="peligro" data-m="borrar">Borrar definitivamente</button>`;
    document.body.appendChild(el);
    const r = btn.getBoundingClientRect(), w = el.offsetWidth, h = el.offsetHeight;
    const arriba = r.bottom + h + 8 > innerHeight && r.top - h - 8 > 0;
    el.style.left = Math.max(8, Math.min(innerWidth - w - 8, r.right - w)) + "px";
    el.style.top = (arriba ? r.top - h - 6 : r.bottom + 6) + "px";
    btn.setAttribute("aria-expanded", "true");
    menuAbierto = { el, btn };
    el.querySelector("button").focus();
    el.addEventListener("click", e => {
      const b = e.target.closest("[data-m]"); if (!b) return;
      const m = b.dataset.m; cerrarMenu();
      if (m === "editar") editar(x.slug);
      else if (m === "editar-precio") C.abrir("editar", x.slug, actual(x).nombre);
      else if (m === "act") { cambiar(x.slug, { inactivo: !inactiva(actual(x)) }); pintar(); if (C.etiquetas) C.etiquetas(); }
      else if (m === "borrar") borrar([x.slug]);
      else C.abrir(m, x.slug, actual(x).nombre);
    });
    el.addEventListener("keydown", e => {
      const bs = [...el.querySelectorAll("button")], k = bs.indexOf(document.activeElement);
      if (e.key === "Escape") { cerrarMenu(); btn.focus(); }
      else if (e.key === "ArrowDown") { e.preventDefault(); bs[(k + 1) % bs.length].focus(); }
      else if (e.key === "ArrowUp") { e.preventDefault(); bs[(k - 1 + bs.length) % bs.length].focus(); }
    });
  }
  document.addEventListener("click", e => { if (menuAbierto && !menuAbierto.el.contains(e.target)) cerrarMenu(); });
  addEventListener("scroll", cerrarMenu, true);
  addEventListener("resize", cerrarMenu);

  function limpiarCambios() {
    S.cambios.clear();
    S.fotos.forEach(f => URL.revokeObjectURL(f.url)); S.fotos.clear();
  }

  /* ---------- fotos ---------- */
  async function optimizar(file) {
    const bmp = await createImageBitmap(file);
    const k = Math.min(1, MAX_LADO / Math.max(bmp.width, bmp.height));
    const c = document.createElement("canvas");
    c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);   // webp conserva la transparencia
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
  let cont = 0;
  async function fotoNueva(slug, file, sufijo) {
    if (!/^image\/(jpeg|png|webp)$/i.test(file.type)) throw new Error(`«${file.name}» no sirve: usa JPG, PNG o WebP (las HEIC del iPhone, expórtalas como JPG).`);
    const blob = await optimizar(file);
    const ruta = `/images/productos/${slug}-${sufijo}-${Date.now().toString(36)}${(cont++).toString(36)}.webp`;
    S.fotos.set(ruta, { blob, url: URL.createObjectURL(blob) });
    return ruta;
  }
  // a qué fichas les sirve cada foto (para no borrar una que use otra pieza)
  function enUso(ruta, menos) {
    return S.lista.some(x => !menos.has(x.slug) && (fotosDe(actual(x)).includes(ruta) || fotosDe(x.ficha).includes(ruta)));
  }
  const rutaRepo = u => "public" + decodeURI(String(u).split("?")[0]);
  const borrable = u => /^\/images\/productos\/[^/]+$/.test(String(u).split("?")[0]);

  /* ---------- editar la ficha completa ---------- */
  function editar(slug) {
    const x = buscar(slug); if (!x) return;
    const f0 = actual(x);
    // copia de trabajo: los cambios solo pasan a la lista al pulsar «Aplicar»
    const W = { fotos: fotosDe(Object.assign({}, f0, { foto_portada: "" })), sinFondo: f0.foto_portada || "" };
    const dlg = document.createElement("dialog");
    dlg.className = "dlg prod-dlg inv-dlg";
    const inv = () => C.E.inv.get(slug);
    const stockHtml = () => {
      const i = inv(), t = C.E.tot.get(slug) || {};
      return i ? `<div class="inv-st">${chipEstado(slug, f0)}<span>Stock <b>${i.stock}</b> · mínimo ${i.minimo} · vendidas ${Math.max(0, t.vendidas || 0)}</span>
          <span>Precio <b>${i.precio ? C.pesos(i.precio) : "sin precio"}</b> · costo ${i.costo ? C.pesos(i.costo) : "—"}</span></div>
          <div class="acc-fila"><button type="button" class="btn-min" data-dmov="editar">Precio, costo y descuento</button><button type="button" class="btn-min" data-dmov="compra">Registrar compra</button><button type="button" class="btn-min" data-dmov="ajuste">Corregir stock</button></div>`
        : `<div class="inv-st">${chipEstado(slug, f0)}<span>Esta pieza no lleva existencias: nunca se marca agotada sola. Para ponerle precio, empieza a llevar sus existencias.</span></div>
          <div class="acc-fila"><button type="button" class="btn-min pri" data-dmov="agregar">Llevar existencias y precio</button></div>`;
    };
    dlg.innerHTML = `<form method="dialog" novalidate>
      <h2>Editar pieza</h2><p class="sub">${esc(f0.nombre || slug)}</p>
      <h3 class="inv-h3">Fotos</h3>
      <div class="inv-fotos" id="ie-fotos"></div>
      <div class="acc-fila"><label class="btn-min" id="ie-mas-l">+ Agregar fotos<input type="file" id="ie-mas" accept="image/jpeg,image/png,image/webp" multiple hidden></label></div>
      <div class="inv-sf"><div id="ie-sf"></div><div><b>Foto sin fondo para la portada</b><p class="ayuda">Opcional. PNG transparente; solo sale en las joyas del inicio, no en el catálogo.</p>
        <div class="acc-fila"><label class="btn-min">${W.sinFondo ? "Cambiar" : "+ Subir"}<input type="file" id="ie-sf-in" accept="image/png,image/webp" hidden></label><button type="button" class="btn-min" id="ie-sf-x"${W.sinFondo ? "" : " hidden"}>Quitar</button></div></div></div>
      <h3 class="inv-h3">Datos</h3>
      <div class="campo"><label for="ie-nombre">Nombre</label><input id="ie-nombre" maxlength="60" value="${esc(f0.nombre || "")}"></div>
      <div class="pe-fila">
        <div class="campo"><label for="ie-tipo">Tipo</label><select id="ie-tipo">${opciones(Object.entries(C.E.tipos), f0.tipo)}</select></div>
        <div class="campo"><label for="ie-para">Para quién</label><select id="ie-para">${opciones(PARA, f0.para || "mujer")}</select></div>
        <div class="campo"><label for="ie-mat">Material</label><select id="ie-mat">${opciones(MAT, f0.material || "rodio")}</select></div>
      </div>
      <div class="pe-fila">
        <div class="campo"><label for="ie-fecha">Fecha de llegada</label><input id="ie-fecha" type="date" value="${esc(String(f0.fecha || "").slice(0, 10))}"></div>
        <div class="campo"><label for="ie-orden">Posición en el catálogo</label><input id="ie-orden" type="number" inputmode="numeric" min="0" max="9999" value="${esc(f0.orden == null ? 100 : f0.orden)}"></div>
      </div>
      <div class="pe-chk">
        <label class="chk"><input type="checkbox" id="ie-activo"${inactiva(f0) ? "" : " checked"}> Activa (se ve en la página)</label>
        <label class="chk"><input type="checkbox" id="ie-portada"${f0.destacado ? " checked" : ""}> En la portada</label>
        <label class="chk"><input type="checkbox" id="ie-regalo"${f0.regalo ? " checked" : ""}> Regalo de temporada</label>
        <label class="chk"><input type="checkbox" id="ie-desc"${f0.descontinuada ? " checked" : ""}> No se vuelve a traer</label>
        ${inv() && Number(inv().stock) <= 0
          ? `<label class="chk chk-fijo"><input type="checkbox" checked disabled> Agotada <small>(stock en 0: se quita sola al registrar una compra)</small></label>`
          : `<label class="chk"><input type="checkbox" id="ie-agotado"${f0.agotado ? " checked" : ""}> Agotada</label>`}
      </div>
      <h3 class="inv-h3">Precio y existencias <small>se guardan al instante</small></h3>
      <div id="ie-stock">${stockHtml()}</div>
      <p class="vn-error" id="ie-error" hidden></p>
      <div class="dlg-pie"><button type="button" class="btn-sec" id="ie-cancelar">Cancelar</button><button type="submit" class="btn-pri" id="ie-ok">Aplicar</button></div>
    </form>`;
    document.body.appendChild(dlg);
    const $d = s => dlg.querySelector(s);
    const err = t => { $d("#ie-error").textContent = t; $d("#ie-error").hidden = !t; };

    function pintarFotos() {
      $d("#ie-fotos").innerHTML = W.fotos.length ? W.fotos.map((u, k) => `<figure class="inv-ft${k === 0 ? " principal" : ""}">
          <img src="${esc(urlFoto(u))}" alt="">
          <figcaption>${k === 0 ? "<b>Principal</b>" : `Foto ${k + 1}`}</figcaption>
          <div class="inv-ft-acc">
            ${k > 0 ? `<button type="button" data-f="izq" data-k="${k}" aria-label="Mover a la izquierda" title="Mover antes">‹</button>` : ""}
            ${k < W.fotos.length - 1 ? `<button type="button" data-f="der" data-k="${k}" aria-label="Mover a la derecha" title="Mover después">›</button>` : ""}
            ${k > 0 ? `<button type="button" data-f="ppal" data-k="${k}" title="Usar como principal">★</button>` : ""}
            <button type="button" data-f="x" data-k="${k}" aria-label="Quitar foto" title="Quitar">×</button>
          </div></figure>`).join("") : `<p class="ayuda">Sin fotos: agrega al menos una.</p>`;
      $d("#ie-mas-l").hidden = W.fotos.length >= MAX_EXTRAS + 1;
      $d("#ie-sf").innerHTML = W.sinFondo ? `<img class="inv-sf-img" src="${esc(urlFoto(W.sinFondo))}" alt="">` : `<span class="inv-sf-img vacio-sf">Sin foto</span>`;
      $d("#ie-sf-x").hidden = !W.sinFondo;
    }
    pintarFotos();
    $d("#ie-fotos").addEventListener("click", e => {
      const b = e.target.closest("[data-f]"); if (!b) return;
      const k = +b.dataset.k, a = W.fotos;
      if (b.dataset.f === "izq") [a[k - 1], a[k]] = [a[k], a[k - 1]];
      else if (b.dataset.f === "der") [a[k + 1], a[k]] = [a[k], a[k + 1]];
      else if (b.dataset.f === "ppal") a.unshift(a.splice(k, 1)[0]);
      else if (b.dataset.f === "x") a.splice(k, 1);
      pintarFotos();
    });
    $d("#ie-mas").addEventListener("change", async e => {
      const files = [...e.target.files]; e.target.value = "";
      const cupo = MAX_EXTRAS + 1 - W.fotos.length;
      if (files.length > cupo) C.toast(`Cada pieza lleva hasta ${MAX_EXTRAS + 1} fotos: se agregan ${cupo}.`, true);
      for (const file of files.slice(0, cupo)) {
        try { W.fotos.push(await fotoNueva(slug, file, "foto")); } catch (x) { C.toast(x.message, true); }
      }
      pintarFotos();
    });
    $d("#ie-sf-in").addEventListener("change", async e => {
      const file = e.target.files[0]; e.target.value = "";
      if (!file) return;
      if (/jpe?g$/i.test(file.type)) C.toast(`«${file.name}» es JPG: no tiene fondo transparente. Usa PNG sin fondo.`, true);
      try { W.sinFondo = await fotoNueva(slug, file, "sin-fondo"); pintarFotos(); } catch (x) { C.toast(x.message, true); }
    });
    $d("#ie-sf-x").addEventListener("click", () => { W.sinFondo = ""; pintarFotos(); });
    // precio, compra y conteo: el diálogo de siempre, encima de este; al guardar se refresca el bloque
    dlg.addEventListener("click", e => { const b = e.target.closest("[data-dmov]"); if (b) C.abrir(b.dataset.dmov, slug, $d("#ie-nombre").value || f0.nombre); });
    const refrescar = () => { if (dlg.isConnected) $d("#ie-stock").innerHTML = stockHtml(); };
    document.addEventListener("joha:datos", refrescar);

    $d("#ie-cancelar").addEventListener("click", () => dlg.close());
    dlg.addEventListener("close", () => { document.removeEventListener("joha:datos", refrescar); dlg.remove(); });
    $d("#ie-ok").addEventListener("click", e => {
      e.preventDefault();
      const nombre = $d("#ie-nombre").value.trim();
      if (nombre.length < 2) { err("Escribe el nombre de la pieza."); $d("#ie-nombre").focus(); return; }
      if (!W.fotos.length) { err("La pieza necesita al menos una foto."); return; }
      const ag = $d("#ie-agotado");
      const parche = {
        nombre, tipo: $d("#ie-tipo").value, para: $d("#ie-para").value, material: $d("#ie-mat").value,
        image: W.fotos[0], galeria: W.fotos.slice(1).map(foto => ({ foto })),
        foto_portada: W.sinFondo || undefined,
        inactivo: !$d("#ie-activo").checked, destacado: $d("#ie-portada").checked, regalo: $d("#ie-regalo").checked,
        descontinuada: $d("#ie-desc").checked || undefined,
        agotado: ag ? ag.checked : !!f0.agotado,
        fecha: $d("#ie-fecha").value || f0.fecha, orden: Math.max(0, Math.min(9999, Math.round(+$d("#ie-orden").value || 0)))
      };
      if (!parche.foto_portada) parche.foto_portada = undefined;
      // los campos opcionales que quedan vacíos se quitan de la ficha
      const base = Object.assign({}, actual(x));
      ["foto_portada", "descontinuada"].forEach(k => { if (parche[k] === undefined) delete base[k]; });
      S.cambios.delete(slug);
      const sinCambio = JSON.stringify(Object.assign({}, x.ficha, { borrador: undefined }));
      const nueva = Object.assign(base, parche);
      Object.keys(nueva).forEach(k => { if (nueva[k] === undefined) delete nueva[k]; });
      if (parche.inactivo === false) delete nueva.borrador;
      if (JSON.stringify(Object.assign({}, nueva, { borrador: undefined })) !== sinCambio || inactiva(nueva) !== inactiva(x.ficha)) S.cambios.set(slug, nueva);
      dlg.close();
      pintar(); if (C.etiquetas) C.etiquetas();
      C.toast(S.cambios.has(slug) ? "Cambios listos. Pulsa «Publicar cambios» para subirlos." : "Sin cambios en la ficha.");
    });
    dlg.showModal();
  }

  /* ---------- publicar: una sola publicación ---------- */
  async function publicar() {
    if (S.ocupado || !S.cambios.size) return;
    const cambios = [...S.cambios.entries()];
    const viejo = s => buscar(s).ficha;
    const act = cambios.filter(([s, f]) => !inactiva(f) && inactiva(viejo(s))).length;
    const des = cambios.filter(([s, f]) => inactiva(f) && !inactiva(viejo(s))).length;
    const resumen = [act ? `activar ${act}` : "", des ? `desactivar ${des}` : "", cambios.length - act - des ? `editar ${cambios.length - act - des}` : ""].filter(Boolean).join(", ");
    if (!confirm(`¿Publicar ${cambios.length} ${cambios.length === 1 ? "cambio" : "cambios"} (${resumen})? Se verán en la página en uno o dos minutos.`)) return;
    S.ocupado = true; pintar();
    try {
      const arbol = [];
      // fotos nuevas que sí quedaron en alguna ficha
      const usadas = new Set(cambios.flatMap(([, f]) => fotosDe(f)));
      for (const [ruta, f] of S.fotos) {
        if (!usadas.has(ruta)) continue;
        const b = await gh("/git/blobs", { method: "POST", body: JSON.stringify({ content: await aBase64(f.blob), encoding: "base64" }) });
        arbol.push({ path: rutaRepo(ruta), mode: "100644", type: "blob", sha: b.sha });
      }
      cambios.forEach(([slug, f]) => arbol.push({ path: `content/productos/${slug}.json`, mode: "100644", type: "blob", content: JSON.stringify(f, null, 2) + "\n" }));
      // fotos que se quitaron y ya no usa ninguna pieza: se borran para ahorrar espacio
      const quitadas = new Set();
      cambios.forEach(([slug, f]) => fotosDe(viejo(slug)).forEach(u => { if (!fotosDe(f).includes(u) && borrable(u)) quitadas.add(u); }));
      const despues = new Map(S.lista.map(x => [x.slug, S.cambios.get(x.slug) || x.ficha]));
      quitadas.forEach(u => {
        const sigue = [...despues.values()].some(f => fotosDe(f).includes(u));
        if (!sigue && (!S.arbol || S.arbol.has(rutaRepo(u)))) arbol.push({ path: rutaRepo(u), mode: "100644", type: "blob", sha: null });
      });
      await commit(arbol, `Inventario: ${resumen}`);
      cambios.forEach(([slug, f]) => { const x = buscar(slug); if (x) x.ficha = f; });
      limpiarCambios();
      S.ocupado = false; pintar();
      C.toast(`Listo: ${resumen}. Se verá en la página en uno o dos minutos.`);
      C.cargar().catch(() => {}); medirArbol();
    } catch (e) {
      S.ocupado = false; pintar();
      C.toast("No se pudo publicar: " + msgError(e), true);
    }
  }

  /* ---------- borrar definitivamente ---------- */
  function borrar(slugs) {
    if (!slugs.length) return;
    const piezas = slugs.map(buscar).filter(Boolean);
    const quitar = new Set(slugs);
    // fotos de esas piezas que no usa ninguna otra
    const fotos = new Set();
    piezas.forEach(x => [...fotosDe(x.ficha), ...fotosDe(actual(x))].forEach(u => { if (borrable(u) && !S.fotos.has(u) && !enUso(u, quitar)) fotos.add(u); }));
    const nInv = piezas.filter(x => C.E.inv.has(x.slug)).length;
    const dlg = document.createElement("dialog");
    dlg.className = "dlg prod-dlg inv-dlg";
    dlg.innerHTML = `<form method="dialog" novalidate><h2>Borrar definitivamente</h2>
      <p class="sub">Se borran <b>${piezas.length} ${piezas.length === 1 ? "pieza" : "piezas"}</b> con <b>${fotos.size} ${fotos.size === 1 ? "foto" : "fotos"}</b>${nInv ? ` y ${nInv} ${nInv === 1 ? "fila" : "filas"} del inventario` : ""}. Dejan de verse en la página y liberan espacio en Cloudflare.
        Sus ventas y movimientos se conservan. No se puede deshacer desde el panel.</p>
      <ul class="inv-borrar">${piezas.map(x => { const f = actual(x); return `<li>${f.image ? `<img src="${esc(urlFoto(f.image))}" alt="">` : ""}<span>${esc(f.nombre || x.slug)}</span><small>${inactiva(f) ? "inactiva" : "activa"}</small></li>`; }).join("")}</ul>
      <div class="campo"><label for="ib-conf">Escribe <b>BORRAR</b> para confirmar</label><input id="ib-conf" autocomplete="off" autocapitalize="characters"></div>
      <p class="vn-error" id="ib-error" hidden></p>
      <div class="dlg-pie"><button type="button" class="btn-sec" id="ib-no">Cancelar</button><button type="submit" class="btn-pri peligro" id="ib-ok" disabled>Borrar ${piezas.length}</button></div></form>`;
    document.body.appendChild(dlg);
    const conf = dlg.querySelector("#ib-conf"), ok = dlg.querySelector("#ib-ok");
    conf.addEventListener("input", () => { ok.disabled = conf.value.trim().toUpperCase() !== "BORRAR"; });
    dlg.querySelector("#ib-no").addEventListener("click", () => dlg.close());
    dlg.addEventListener("close", () => dlg.remove());
    ok.addEventListener("click", async e => {
      e.preventDefault();
      if (conf.value.trim().toUpperCase() !== "BORRAR") return;
      ok.disabled = true; ok.textContent = "Borrando…";
      try {
        if (!S.arbol) await medirArbol();
        const existe = p => !S.arbol || S.arbol.has(p);
        const arbol = [
          ...piezas.map(x => `content/productos/${x.slug}.json`),
          ...[...fotos].map(rutaRepo)
        ].filter(existe).map(path => ({ path, mode: "100644", type: "blob", sha: null }));
        if (arbol.length) await commit(arbol, `Inventario: borrar ${piezas.length} ${piezas.length === 1 ? "pieza" : "piezas"} (${piezas.map(x => x.slug).slice(0, 5).join(", ")}${piezas.length > 5 ? "…" : ""})`);
        // la fila del inventario (las ventas y movimientos se conservan)
        for (const x of piezas) if (C.E.inv.has(x.slug)) { try { await C.api("pieza", { slug: x.slug, quitar: true }); } catch (y) {} }
        S.lista = S.lista.filter(x => !quitar.has(x.slug));
        slugs.forEach(s => { S.cambios.delete(s); S.sel.delete(s); });
        dlg.close();
        C.toast(`${piezas.length} ${piezas.length === 1 ? "pieza borrada" : "piezas borradas"} con ${fotos.size} ${fotos.size === 1 ? "foto" : "fotos"}. La página se actualiza en uno o dos minutos.`);
        await C.cargar().catch(() => {});
        medirArbol();
      } catch (x) {
        const er = dlg.querySelector("#ib-error"); er.textContent = "No se pudo borrar: " + msgError(x); er.hidden = false;
        ok.disabled = false; ok.textContent = `Borrar ${piezas.length}`;
      }
    });
    dlg.showModal();
    conf.focus();
  }

  window.JohaInventario = {
    vista(ctx) { C = ctx; pintar(); if (S.estado === "nada" || S.estado === "error") leer(); },
    pendientes: () => S.cambios.size,
    // para Excel: todas las fichas (con los cambios sin publicar) y dejar cambios de ficha en cola
    async fichas(ctx) {
      if (!C) C = ctx;
      if (S.estado !== "listo") await leer();
      return S.estado === "listo" ? S.lista.map(x => ({ slug: x.slug, ficha: actual(x) })) : null;
    },
    encolar(slug, parche) { if (!buscar(slug)) return false; cambiar(slug, parche); return S.cambios.has(slug); }
  };
})();
