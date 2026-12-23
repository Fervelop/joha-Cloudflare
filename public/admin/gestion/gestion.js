/* Gestión JOHA: pedidos, inventario, sugerencias de compra y movimientos.
   Usa la misma sesión del panel (GitHub). Los datos viven en Cloudflare D1. */
(function () {
  "use strict";
  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  /* «precio antes» que verá la página: fijo, automático con el % de Ajustes, o ninguno */
  const redondear = n => Math.round(n / 1000) * 1000;
  function antesDe(i) {
    if (!i || !i.precio) return null;
    if (i.precio_antes === 0) return null;
    const a = i.precio_antes > 0 ? i.precio_antes : (E.dto > 0 ? redondear(i.precio / (1 - E.dto / 100)) : 0);
    return a > i.precio ? { antes: a, pct: Math.round((1 - i.precio / a) * 100), auto: !(i.precio_antes > 0) } : null;
  }
  const pesos = n => new Intl.NumberFormat("es-CO", { style: "currency", currency: "COP", maximumFractionDigits: 0 }).format(n || 0);
  const fecha = iso => { try { return new Intl.DateTimeFormat("es-CO", { dateStyle: "medium", timeStyle: "short" }).format(new Date(iso)); } catch (e) { return iso || ""; } };
  const DIAS30 = 30 * 86400000;

  const E = { vista: "resumen", filtro: "nueva", buscar: "", buscarInv: "", productos: new Map(), tipos: {}, datos: null, inv: new Map(), tot: new Map(), pag: {}, porPag: 20 };
  try { const n = +localStorage.getItem("joha-gestion-porpag"); if ([10, 20, 50].includes(n)) E.porPag = n; } catch (e) {}

  /* ---------- paginación (pedidos, inventario, por comprar y movimientos) ---------- */
  const norm = s => String(s == null ? "" : s).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
  function paginar(clave, lista) {
    const total = lista.length, paginas = Math.max(1, Math.ceil(total / E.porPag));
    const actual = Math.min(Math.max(1, E.pag[clave] || 1), paginas);
    E.pag[clave] = actual;
    const desde = (actual - 1) * E.porPag;
    const items = lista.slice(desde, desde + E.porPag);
    if (total <= 10) return { items, nav: "" };
    // números visibles: primera, última y las cercanas a la actual
    const nums = [];
    for (let n = 1; n <= paginas; n++) if (n === 1 || n === paginas || Math.abs(n - actual) <= 1) nums.push(n);
    const botones = nums.map((n, i) => (i && n - nums[i - 1] > 1 ? '<span class="pg-sep" aria-hidden="true">…</span>' : "") +
      `<button type="button" class="pg-n" data-pag="${clave}:${n}"${n === actual ? ' aria-current="page"' : ""} aria-label="Página ${n}">${n}</button>`).join("");
    const nav = `<nav class="pg" aria-label="Páginas">
      <span class="pg-info">${desde + 1}–${desde + items.length} de ${total}</span>
      <div class="pg-btns"><button type="button" class="pg-n" data-pag="${clave}:${actual - 1}" ${actual === 1 ? "disabled" : ""} aria-label="Página anterior">‹</button>${botones}<button type="button" class="pg-n" data-pag="${clave}:${actual + 1}" ${actual === paginas ? "disabled" : ""} aria-label="Página siguiente">›</button></div>
      <label class="pg-por">Mostrar <select data-porpag>${[10, 20, 50].map(n => `<option value="${n}"${n === E.porPag ? " selected" : ""}>${n}</option>`).join("")}</select> por página</label></nav>`;
    return { items, nav };
  }

  /* ---------- sesión ---------- */
  function token() {
    try { const u = JSON.parse(localStorage.getItem("decap-cms-user") || "null"); return u && u.token ? u.token : null; } catch (e) { return null; }
  }
  async function api(ruta, cuerpo) {
    const t = token();
    if (!t) throw Object.assign(new Error("Inicia sesión en el panel."), { status: 401 });
    const pedir = () => fetch("/api/admin/" + ruta, {
      method: cuerpo ? "POST" : "GET",
      headers: Object.assign({ Authorization: "Bearer " + t }, cuerpo ? { "Content-Type": "application/json" } : {}),
      body: cuerpo ? JSON.stringify(cuerpo) : undefined
    });
    let r;
    try { r = await pedir(); }
    catch (e) {
      // se cortó la conexión («Failed to fetch»): las consultas se reintentan una vez; los cambios no,
      // para no guardar dos veces algo que quizá sí llegó
      if (!cuerpo) { await new Promise(ok => setTimeout(ok, 1200)); try { r = await pedir(); } catch (e2) {} }
      if (!r) throw Object.assign(new Error(cuerpo
        ? "Se cortó la conexión. Revisa tu internet; actualizo la lista para que veas si el cambio quedó guardado."
        : "Sin conexión con el servidor. Revisa tu internet e intenta de nuevo."), { red: true });
    }
    let d = {};
    try { d = await r.json(); } catch (e) {}
    if (!r.ok) throw Object.assign(new Error(d.error || "No se pudo completar la operación."), { status: r.status, datos: d });
    return d;
  }
  function toast(texto, error) {
    const t = $("toast");
    t.textContent = texto; t.className = "toast" + (error ? " error" : ""); t.hidden = false;
    clearTimeout(toast.t); toast.t = setTimeout(() => { t.hidden = true; }, error ? 6000 : 3000);
  }

  /* ---------- carga ---------- */
  async function cargar() {
    try {
      const [cat, tipos, datos, ajustes] = await Promise.all([
        fetch("/data/productos.json", { cache: "no-cache" }).then(r => r.json()),
        fetch("/data/tipos.json", { cache: "no-cache" }).then(r => r.json()).catch(() => ({ tipos: [] })),
        api("datos"),
        fetch("/data/ajustes.json", { cache: "no-cache" }).then(r => r.json()).catch(() => ({}))
      ]);
      const dto = Number(ajustes.descuento_defecto);
      E.dto = Number.isFinite(dto) && dto >= 0 && dto < 90 ? dto : 30;
      E.ajustes = ajustes || {};
      E.productos = new Map((cat.productos || []).map(p => [p.id, p]));
      E.tipos = Object.fromEntries((tipos.tipos || []).map(t => [t.slug, t.nombre]));
      E.datos = datos;
      E.nombresVentas = null;
      aplicarRol(datos.yo);
      E.inv = new Map(datos.inventario.map(i => [i.slug, i]));
      E.tot = new Map(datos.totales.map(t => [t.slug, t]));
      E.avisos = new Map((datos.avisos || []).map(a => [a.slug, a.n]));
      pintar();
      document.dispatchEvent(new Event("joha:datos"));
      // aviso de cuentas por activar y menciones por revisar (pestaña Clientas), una vez por carga del panel
      if (window.JohaFid && !E.fidPedido) { E.fidPedido = true; window.JohaFid.cargar({ E, vista: $("vista"), toast, cargar, api, paginar, pesos }).catch(() => {}); }
    } catch (e) {
      if (e.status === 403 && /equipo/i.test(e.message)) return acceso("Sin acceso a Gestión", e.message, true);
      if (e.status === 401) return acceso("Inicia sesión", "Para ver pedidos e inventario, entra primero al panel con tu cuenta de GitHub y vuelve aquí.");
      if (e.status === 503) return acceso("Falta la base de datos", "Conecta la base de datos D1 en Cloudflare con el nombre «DB» y vuelve a publicar. Los pasos están en el README.", true);
      acceso("No se pudo cargar", e.message, true);
    }
  }
  function acceso(titulo, texto, sinBoton) {
    $("vista").innerHTML = `<div class="acceso"><h1>${esc(titulo)}</h1><p>${esc(texto)}</p>${sinBoton ? "" : '<a class="btn-pri" href="/admin/">Ir al panel</a>'}</div>`;
  }

  /* ---------- rol (Gestión → Equipo): qué pestañas ve cada persona ---------- */
  const PESTANAS = {
    admin: null,   // todas
    vendedor: ["ventas", "pedidos", "clientas"],
    inventario: ["inventario", "sugerencias", "movimientos", "carga", "compras"],
    lectura: ["resumen", "pedidos", "ventas", "clientas", "inventario", "sugerencias", "movimientos", "compras", "dinero", "reportes", "excel"]
  };
  function aplicarRol(yo) {
    const rol = (yo && yo.rol) || "admin", ok = PESTANAS[rol];
    document.querySelectorAll("#tabs button[data-v]").forEach(b => { b.hidden = !!ok && !ok.includes(b.dataset.v); });
    if (ok && !ok.includes(E.vista)) E.vista = ok[0];
    document.body.dataset.rol = rol;
  }

  /* ---------- cálculos ---------- */
  // nombre de una pieza: el publicado; si está inactiva o se borró, el que quedó en sus ventas; si no, el código legible
  const nombreDe = slug => {
    const p = E.productos.get(slug); if (p && p.nombre) return p.nombre;
    if (!E.nombresVentas) { E.nombresVentas = new Map(); (E.datos ? E.datos.pedidos : []).forEach(x => x.items.forEach(i => { const ya = E.nombresVentas.get(i.slug); if (i.nombre && (!ya || (!/[A-ZÁÉÍÓÚÑ]/.test(ya) && /[A-ZÁÉÍÓÚÑ]/.test(i.nombre)))) E.nombresVentas.set(i.slug, i.nombre); })); }
    const n = E.nombresVentas.get(slug); if (n) return n;
    const t = String(slug || "").replace(/-\d+$/, m => " " + m.slice(1)).replace(/-/g, " ");
    return t.charAt(0).toUpperCase() + t.slice(1);
  };
  const fotoDe = slug => (E.productos.get(slug) || {}).foto || "";
  function pendientes() {            // piezas pedidas en cotizaciones nuevas
    const m = new Map();
    E.datos.pedidos.filter(p => p.estado === "nueva").forEach(p => p.items.forEach(i => m.set(i.slug, (m.get(i.slug) || 0) + i.cant)));
    return m;
  }
  /* pieza retirada del catálogo: marcada «No se vuelve a traer» o agotada hace más de los días de Ajustes */
  const retirada = slug => { const p = E.productos.get(slug); return !!(p && p.descontinuada) || (E.datos && (E.datos.retiradas || []).includes(slug)); };
  function sugerencias() {
    const pend = pendientes(), out = [];
    // piezas con «Avísame cuando vuelva» aunque no lleven inventario
    const todas = new Map(E.inv);
    (E.avisos || new Map()).forEach((n, slug) => { if (!todas.has(slug) && E.productos.has(slug)) todas.set(slug, { slug, stock: 0, minimo: 0, costo: 0, sinInv: true }); });
    todas.forEach((i, slug) => {
      if (retirada(slug)) return;   // no se vuelve a traer: no se sugiere comprarla
      if (!E.productos.has(slug)) return;   // borrador o ficha borrada: aún no está en el catálogo
      const avisos = (E.avisos && E.avisos.get(slug)) || 0;
      const v30 = Math.max(0, (E.tot.get(slug) || {}).vendidas30 || 0);
      const ritmo = v30 / 30;
      const dias = ritmo > 0 ? Math.floor(i.stock / ritmo) : Infinity;
      const pedidas = pend.get(slug) || 0;
      const razones = [];
      if (i.stock <= 0 && !i.sinInv) razones.push("<b>Sin existencias</b>");
      else if (i.minimo > 0 && i.stock <= i.minimo) razones.push(`<b>Bajo el mínimo</b> (${i.stock} de ${i.minimo})`);
      if (i.stock > 0 && dias <= 14) razones.push(`Al ritmo actual <b>se acaba en ${dias} ${dias === 1 ? "día" : "días"}</b> (${v30} vendidas en 30 días)`);
      if (pedidas > i.stock) razones.push(`Hay <b>${pedidas} pedidas</b> en cotizaciones nuevas y ${i.stock} en stock`);
      if (avisos) razones.push(`<b>${avisos} ${avisos === 1 ? "persona pidió" : "personas pidieron"}</b> «Avísame cuando vuelva» (60 días)`);
      if (i.sinInv && !avisos) return;
      if (!razones.length) return;
      if (i.sinInv) razones.unshift("Marcada agotada en el catálogo");
      const cant = Math.max(i.minimo * 2 - i.stock, Math.ceil(ritmo * 30) - i.stock, pedidas - i.stock, avisos, 1);
      out.push({ slug, razones, cant, stock: i.stock, costo: i.costo, sinInv: !!i.sinInv, urgencia: (i.stock <= 0 ? 0 : 1) * 1000 + (Number.isFinite(dias) ? dias : 500) });
    });
    return out.sort((a, b) => a.urgencia - b.urgencia);
  }

  /* ---------- vistas ---------- */
  /* en celular las tablas se ven como tarjetas: cada dato lleva el nombre de su columna */
  function etiquetasTablas() {
    document.querySelectorAll("#vista .tabla-caja table").forEach(t => {
      const th = [...t.querySelectorAll("thead th")].map(x => x.textContent.trim());
      t.classList.toggle("con-cab", th.length > 0);
      if (th.length) t.querySelectorAll("tbody tr").forEach(tr => [...tr.children].forEach((td, i) => { if (th[i]) td.dataset.et = th[i]; }));
    });
  }
  function pintar() {
    const nuevas = E.datos.pedidos.filter(p => p.estado === "nueva").length;
    const sug = sugerencias();
    $("n-pedidos").textContent = nuevas; $("n-pedidos").hidden = !nuevas;
    $("n-sug").textContent = sug.length; $("n-sug").hidden = !sug.length;
    document.querySelectorAll("#tabs button").forEach(b => { if (b.dataset.v === E.vista) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current"); });
    ({ resumen: vResumen, pedidos: vPedidos, inventario: vInventario, sugerencias: vSugerencias, movimientos: vMovimientos, carga: vCarga, ventas: vVentas, clientas: vClientas, dinero: vErp, compras: vErp, reportes: vErp, equipo: vErp, excel: vExcel }[E.vista] || vResumen)(sug);
    etiquetasTablas();
  }

  function vResumen(sug) {
    const hace = Date.now() - DIAS30;
    const vendidas = E.datos.pedidos.filter(p => p.estado === "vendida" && new Date(p.vendido || p.actualizado || p.creado).getTime() > hace);
    let ingresos = 0, ganancia = 0, unidades = 0;
    vendidas.forEach(p => { p.items.forEach(i => { ingresos += i.cant * i.precio; ganancia += i.cant * (i.precio - i.costo); unidades += i.cant; }); ingresos -= p.descuento || 0; ganancia -= p.descuento || 0; });
    let valor = 0, enStock = 0;
    E.inv.forEach(i => { valor += i.stock * i.costo; enStock += i.stock; });
    const nuevas = E.datos.pedidos.filter(p => p.estado === "nueva");
    const top = new Map();
    E.datos.pedidos.filter(p => new Date(p.creado).getTime() > hace).forEach(p => p.items.forEach(i => top.set(i.slug, (top.get(i.slug) || 0) + i.cant)));
    const masPedidas = [...top.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6);

    $("vista").innerHTML = `
      <div class="cab"><div><h1>Resumen</h1><p>Hola, ${esc(E.datos.usuario)}. Así va JOHA en los últimos 30 días.</p></div></div>
      <div class="kpis">
        <div class="kpi"><div class="et">Cotizaciones por atender</div><div class="val">${nuevas.length}</div><div class="nota">${nuevas.length ? "Revísalas en Pedidos" : "Todo al día"}</div></div>
        <div class="kpi"><div class="et">Ventas (30 días)</div><div class="val">${pesos(ingresos)}</div><div class="nota">${unidades} ${unidades === 1 ? "pieza" : "piezas"} en ${vendidas.length} ${vendidas.length === 1 ? "pedido" : "pedidos"}</div></div>
        <div class="kpi"><div class="et">Ganancia estimada (30 días)</div><div class="val">${pesos(ganancia)}</div><div class="nota">Precio de venta menos costo</div></div>
        <div class="kpi"><div class="et">Valor del inventario</div><div class="val">${pesos(valor)}</div><div class="nota">${enStock} piezas en stock, a costo</div></div>
      </div>
      <div class="dos-col">
        <div class="bloque"><h2>Últimas cotizaciones</h2>
          ${nuevas.length ? `<ul class="lista-simple">${nuevas.slice(0, 6).map(p => `<li><span><b>${esc(p.nombre)}</b> · ${esc(p.ciudad)}<br><span class="razon">${fecha(p.creado)} · ${p.items.reduce((s, i) => s + i.cant, 0)} piezas</span></span><span class="n">${esc(p.ref)}</span></li>`).join("")}</ul>` : '<p class="vacio">No hay cotizaciones nuevas.</p>'}
        </div>
        <div class="bloque"><h2>Lo más pedido</h2>
          ${masPedidas.length ? `<ul class="lista-simple">${masPedidas.map(([s, n]) => `<li><span>${esc(nombreDe(s))}</span><span class="n">${n}</span></li>`).join("")}</ul>` : '<p class="vacio">Aún no hay pedidos.</p>'}
          <h2 style="margin-top:26px">Por comprar</h2>
          ${sug.length ? `<ul class="lista-simple">${sug.slice(0, 5).map(s => `<li><span>${esc(nombreDe(s.slug))}</span><span class="n">+${s.cant}</span></li>`).join("")}</ul>` : '<p class="vacio">No hay nada urgente por reponer.</p>'}
        </div>
      </div>
      <section class="bloque uso" id="uso" aria-label="Uso del plan gratis"></section>`;
    if (window.JohaUso) window.JohaUso.pintar({ E, toast, token }, $("uso")); else $("uso").remove();
  }

  function vPedidos() {
    const q = E.buscar.toLowerCase();
    const lista = E.datos.pedidos.filter(p => (E.filtro === "todas" || p.estado === E.filtro) &&
      (!q || [p.nombre, p.ciudad, p.celular, p.ref].concat(p.items.map(i => i.nombre)).join(" ").toLowerCase().includes(q)));
    const pg = paginar("pedidos", lista);
    const cuenta = e => E.datos.pedidos.filter(p => p.estado === e).length;
    const chips = [["nueva", `Nuevas (${cuenta("nueva")})`], ["vendida", `Vendidas (${cuenta("vendida")})`], ["cancelada", `Canceladas (${cuenta("cancelada")})`], ["todas", "Todas"]];
    $("vista").innerHTML = `
      <div class="cab"><div><h1>Pedidos</h1><p>Cada cotización enviada desde la página queda aquí. Márcala como vendida cuando se concrete: ahí se descuenta del inventario.</p></div></div>
      <div class="barra">${chips.map(([v, t]) => `<button type="button" class="chip" data-filtro="${v}" aria-pressed="${E.filtro === v}">${t}</button>`).join("")}
        <input class="buscar" id="buscar" type="search" placeholder="Buscar por nombre, ciudad, pieza o código" value="${esc(E.buscar)}" aria-label="Buscar pedidos"></div>
      <div class="pedidos">${lista.length ? pg.items.map(tarjetaPedido).join("") : '<p class="vacio">No hay pedidos en esta lista.</p>'}</div>${pg.nav}`;
    const b = $("buscar");
    b.addEventListener("input", () => { E.buscar = b.value; E.pag.pedidos = 1; clearTimeout(vPedidos.t); vPedidos.t = setTimeout(() => { vPedidos(); const n = $("buscar"); n.focus(); n.setSelectionRange(n.value.length, n.value.length); }, 250); });
  }
  /* cotización para la clienta, con el formato JOHA (formas de pago y entrega salen de Ajustes generales) */
  function emojiPieza(nombre) {
    const n = String(nombre || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
    if (/negr/.test(n)) return "🖤";
    if (/coraz/.test(n)) return "💖";
    if (/rosa|rosad|fucsia/.test(n)) return "🌸";
    if (/flor|margarit|tulip/.test(n)) return "🌷";
    if (/perla|blanc|plata|rodio/.test(n)) return "🤍";
    if (/mariposa/.test(n)) return "🦋";
    if (/estrella|luna|sol\b/.test(n)) return "⭐";
    if (/oro|dorad/.test(n)) return "✨";
    return "🌷";
  }
  const PAGOS_DEF = [{ medio: "Daviplata", dato: "3183623168" }, { medio: "Llave Bre-B", dato: "1014255102" }];
  function iconoPago(medio) {
    const m = String(medio || "").toLowerCase();
    return /llave|bre-?b/.test(m) ? "🔑" : /banco|bancolombia|cuenta|davivienda|bbva|ahorro/.test(m) ? "🏦" : "📱";
  }
  const pesosWa = n => "$" + Math.round(n || 0).toLocaleString("es-CO");
  function cotizacion(p) {
    const A = E.ajustes || {};
    const pagos = (Array.isArray(A.pagos) && A.pagos.filter(x => x && x.medio && x.dato).length ? A.pagos.filter(x => x && x.medio && x.dato) : PAGOS_DEF);
    const pagoTxt = (A.pago_texto || "Una vez realizado el pago, envíanos el comprobante por WhatsApp para confirmar tu pedido.").trim();
    const entrega = (A.entrega_texto || "Coordinaremos contigo la entrega en Bogotá. El costo y tiempo de envío se confirmarán previamente.").trim();
    const nombre = String(p.nombre || "").trim().split(/\s+/)[0] || "";
    let total = 0, faltan = false;
    const lineas = p.items.map(i => {
      const inv = E.inv.get(i.slug);
      const precio = p.estado === "vendida" ? i.precio : (inv ? inv.precio : 0);
      if (precio) total += precio * i.cant; else faltan = true;
      return `${emojiPieza(i.nombre)} ${i.cant} × ${i.nombre} — ${precio ? pesosWa(precio * i.cant) : "por confirmar"}`;
    });
    const raya = "━━━━━━━━━━━━━━━━━━";
    // tarjeta de sellos del programa «Soy cliente»: 1 sello por compra pagada desde el mínimo
    const R = (E.fid && E.fid.reglas) || { selloMinimo: 40000, sellosTarjeta: 5 };
    const cl = window.JohaFid && E.fid ? window.JohaFid.clientaDe(p.celular) : null;
    const neto = Math.max(0, total - (p.descuento || 0));
    const lleva = cl ? `\nHoy llevas *${cl.sellos} de ${R.sellosTarjeta}* sellos.` : "";
    const sellos = faltan && neto < R.selloMinimo
      ? `🌹 *TARJETA DE SELLOS JOHA*\nPor compras desde ${pesosWa(R.selloMinimo)} ganas *1 sello* al confirmar tu pago. Al completar *${R.sellosTarjeta} sellos* recibes un *descuento especial* en tu siguiente compra.${lleva}`
      : neto >= R.selloMinimo
        ? `🌹 *TARJETA DE SELLOS JOHA*\nCon esta compra ganas *1 sello* ✦ cuando confirmemos tu pago. Al completar *${R.sellosTarjeta} sellos* recibes un *descuento especial* en tu siguiente compra.${lleva}`
        : `🌹 *TARJETA DE SELLOS JOHA*\nRecuerda: por compras desde ${pesosWa(R.selloMinimo)} ganas *1 sello*${neto ? ` (a esta compra le faltan ${pesosWa(R.selloMinimo - neto)})` : ""}. Al completar *${R.sellosTarjeta} sellos* recibes un *descuento especial* en tu siguiente compra.${lleva}`;
    const verSellos = `Mira tus sellos y beneficios en ${location.origin}/cliente/`;
    return [
      "🌸✨ *JOHA – COTIZACIÓN DE TU PEDIDO* ✨🌸",
      "",
      `¡Hola${nombre ? ", " + nombre : ""}! 💕`,
      faltan ? "¡Gracias por tu pedido! Esta es tu cotización:" : "¡Tus accesorios están disponibles!",
      "",
      `*PEDIDO: ${p.ref}*`,
      "",
      ...lineas,
      "",
      raya,
      `*TOTAL: ${pesosWa(total)} COP*` + (faltan ? "\n_(más las piezas por confirmar)_" : ""),
      raya,
      "",
      "💳 *FORMAS DE PAGO*",
      "Puedes realizar tu pago por cualquiera de estos medios:",
      "",
      ...pagos.flatMap((x, n) => [`*${n + 1}. ${String(x.medio).trim()}*`, `${iconoPago(x.medio)} ${String(x.dato).trim()}`, ""]),
      pagoTxt,
      "",
      sellos,
      verSellos,
      "",
      "📦 *ENTREGA*",
      entrega,
      "",
      "💕 ¡Gracias por elegir JOHA!",
      "",
      "🌹 *JOHA – Brilla con tu esencia.*"
    ].join("\n");
  }
  function tarjetaPedido(p) {
    const dig = p.celular.replace(/\D/g, ""), wa = dig.length === 10 ? "57" + dig : dig;
    let total = 0, conPrecio = true;
    const items = p.items.map(i => {
      const inv = E.inv.get(i.slug);
      const precio = p.estado === "vendida" ? i.precio : (inv ? inv.precio : 0);
      if (precio) total += precio * i.cant; else conPrecio = false;
      const stk = !inv || p.estado !== "nueva" ? "" : `<span class="stk${inv.stock < i.cant ? " falta" : ""}">${inv.stock < i.cant ? "solo " + inv.stock + " en stock" : inv.stock + " en stock"}</span>`;
      return `<li><span><b>${i.cant} ×</b> ${esc(i.nombre)}</span>${stk}</li>`;
    }).join("");
    const cot = p.estado !== "cancelada" && wa
      ? `<a class="btn-min wa" href="https://api.whatsapp.com/send?phone=${esc(wa)}&amp;text=${encodeURIComponent(cotizacion(p))}" target="_blank" rel="noopener">Enviar cotización por WhatsApp</a>` : "";
    const acc = cot + (p.estado === "nueva"
      ? `<button type="button" class="btn-min pri" data-ped="${p.id}" data-est="vendida">Marcar vendida</button><button type="button" class="btn-min" data-ped="${p.id}" data-est="cancelada">Cancelar</button>`
      : p.estado === "vendida"
        ? `<button type="button" class="btn-min" data-ped="${p.id}" data-est="nueva">Deshacer venta</button>`
        : `<button type="button" class="btn-min" data-ped="${p.id}" data-est="nueva">Reabrir</button><button type="button" class="btn-min peligro" data-borrar="${p.id}">Eliminar</button>`);
    return `<article class="pedido">
      <div><span class="ref">${esc(p.ref)}</span><span class="estado ${p.estado}">${{ nueva: "Nueva", vendida: "Vendida", cancelada: "Cancelada" }[p.estado]}</span>
        <div class="fecha">${fecha(p.creado)}</div>
        <div class="cli">${esc(p.nombre)}</div>
        <div class="dato">${esc(p.ciudad)} · <a href="https://wa.me/${esc(wa)}" target="_blank" rel="noopener">${esc(p.celular)}</a></div>
        ${p.nota ? `<div class="nota">${esc(p.nota)}</div>` : ""}
        ${p.beneficio_pedido && !p.beneficio_id ? `<div class="nota fid-nota">✨ Pidió usar un beneficio: se aplica solo al marcarla vendida.</div>` : ""}
        ${p.codigo_ref ? `<div class="nota fid-nota">💌 La recomendó el código ${esc(p.codigo_ref)}</div>` : ""}</div>
      <div><ul>${items}</ul>${total ? `<div class="total">${conPrecio ? "Total" : "Total parcial"}: ${pesos(total)}</div>` : ""}</div>
      <div class="acc">${acc}</div></article>`;
  }

  const celdaPieza = p => `<div class="pieza">${p.foto ? `<img src="${esc(p.foto)}" alt="" loading="lazy">` : ""}<div><div class="nom">${esc(p.nombre)}</div><div class="tipo">${esc(E.tipos[p.tipo] || "")}${p.premium ? " · Premium" : ""}${retirada(p.id) ? ` <span class="ret" title="${p.descontinuada ? "Marcada «No se vuelve a traer»" : `Más de ${(E.datos && E.datos.dias_retiro) || 30} días agotada`}">Retirada del catálogo</span>` : ""}</div></div></div>`;

  function vInventario() {
    if (!window.JohaInventario) return acceso("No disponible", "No se pudo cargar el inventario.", true);
    window.JohaInventario.vista({ E, vista: $("vista"), toast, cargar, token, paginar, pesos, api, etiquetas: etiquetasTablas,
      // compra, conteo, precio o empezar a llevar existencias: el diálogo de siempre, con el nombre de la ficha
      abrir: (tipo, slug, nombre) => { abrir(tipo, slug); if (nombre) $("dlg-sub").textContent = nombre; } });
  }

  function vSugerencias(sug) {
    const totalInv = sug.reduce((s, x) => s + x.cant * x.costo, 0);
    const pg = paginar("sug", sug);
    $("vista").innerHTML = `
      <div class="cab"><div><h1>Por comprar</h1><p>Piezas que conviene reponer: están bajo su mínimo, se acabarían en menos de 14 días al ritmo de ventas, hay más pedidas que en stock o alguien pidió «Avísame cuando vuelva».</p></div>
        ${totalInv ? `<div class="kpi"><div class="et">Inversión sugerida</div><div class="val">${pesos(totalInv)}</div></div>` : ""}</div>
      ${sug.length ? `<div class="tabla-caja"><table><thead><tr><th>Pieza</th><th>Por qué</th><th class="num">En stock</th><th class="num">Comprar</th><th></th></tr></thead><tbody>
        ${pg.items.map(s => { const p = E.productos.get(s.slug) || { id: s.slug, nombre: nombreDe(s.slug) }; return `<tr><td>${celdaPieza(p)}</td><td class="razon">${s.razones.join("<br>")}</td><td class="num">${s.stock}</td><td class="num"><b>${s.cant}</b></td>
          <td><div class="acc-fila">${s.sinInv ? `<button type="button" class="btn-min pri" data-dlg="agregar" data-slug="${esc(s.slug)}">Agregar al inventario</button>` : `<button type="button" class="btn-min pri" data-dlg="compra" data-slug="${esc(s.slug)}" data-cant="${s.cant}">Registrar compra</button>`}</div></td></tr>`; }).join("")}
        </tbody></table></div>${pg.nav}` : '<p class="vacio">No hay nada por reponer. Las sugerencias aparecen cuando una pieza del inventario baja de su mínimo o se vende rápido.</p>'}`;
  }

  function vMovimientos() {
    const T = { compra: "Compra", venta: "Venta", ajuste: "Conteo", devolucion: "Venta deshecha" };
    E.mov = E.mov || { q: "", tipo: "" };
    const q = norm(E.mov.q);
    const lista = E.datos.movimientos.filter(m => (!E.mov.tipo || m.tipo === E.mov.tipo) && (!q || norm([nombreDe(m.slug), m.slug, m.nota, m.autor].join(" ")).includes(q)));
    const pg = paginar("mov", lista);
    $("vista").innerHTML = `
      <div class="cab"><div><h1>Movimientos</h1><p>Historial de entradas y salidas del inventario (los 600 más recientes).</p></div></div>
      <div class="barra mov-barra"><select id="mov-tipo" aria-label="Tipo de movimiento"><option value="">Todos los movimientos</option>${Object.entries(T).map(([k, t]) => `<option value="${k}"${E.mov.tipo === k ? " selected" : ""}>${t}s</option>`).join("")}</select>
        <input type="search" id="mov-q" placeholder="Buscar pieza, nota o persona" value="${esc(E.mov.q)}" aria-label="Buscar en movimientos"></div>
      ${!lista.length && E.datos.movimientos.length ? '<p class="vacio">Ningún movimiento coincide con la búsqueda.</p>' : ""}
      ${lista.length ? `<div class="tabla-caja mov-tabla"><table><thead><tr><th>Fecha</th><th>Pieza</th><th>Movimiento</th><th class="num">Cantidad</th><th class="num">Valor unitario</th><th>Nota</th><th>Quién</th></tr></thead><tbody>
        ${pg.items.map(m => { const s = m.tipo === "venta" ? -m.cant : m.cant; return `<tr><td>${fecha(m.fecha)}</td><td>${esc(nombreDe(m.slug))}</td><td>${T[m.tipo] || esc(m.tipo)}</td><td class="num">${s > 0 ? "+" : ""}${s}</td><td class="num">${m.valor ? pesos(m.valor) : "—"}</td><td>${esc(m.nota)}</td><td>${esc(m.autor)}</td></tr>`; }).join("")}
        </tbody></table></div>${pg.nav}` : E.datos.movimientos.length ? "" : '<p class="vacio">Todavía no hay movimientos.</p>'}`;
    $("mov-tipo").addEventListener("change", e => { E.mov.tipo = e.target.value; E.pag.mov = 1; vMovimientos(); });
    const mq = $("mov-q");
    mq.addEventListener("input", () => { E.mov.q = mq.value; E.pag.mov = 1; clearTimeout(vMovimientos.t); vMovimientos.t = setTimeout(() => { vMovimientos(); const n = $("mov-q"); n.focus(); n.setSelectionRange(n.value.length, n.value.length); }, 200); });
  }

  function vCarga() {
    if (!window.JohaCarga) return acceso("No disponible", "No se pudo cargar la herramienta de carga rápida.", true);
    window.JohaCarga.vista({ E, vista: $("vista"), api, toast, cargar, token, irA: v => { E.vista = v; pintar(); window.scrollTo(0, 0); } });
  }
  function vClientas() {
    if (!window.JohaFid) return acceso("No disponible", "No se pudo cargar el apartado de clientas.", true);
    window.JohaFid.vista({ E, vista: $("vista"), toast, cargar, api, paginar, pesos });
  }
  function vExcel() {
    if (!window.JohaExcel) return acceso("No disponible", "No se pudo cargar este apartado.", true);
    window.JohaExcel.vista({ E, vista: $("vista"), api, toast, cargar, token, pesos, irA: v => { E.vista = v; pintar(); window.scrollTo(0, 0); } });
  }
  function vErp() {
    if (!window.JohaERP) return acceso("No disponible", "No se pudo cargar este apartado.", true);
    window.JohaERP.vista({ E, vista: $("vista"), toast, cargar, api, paginar, pesos, fecha, etiquetas: etiquetasTablas }, E.vista);
  }
  function vVentas() {
    if (!window.JohaVentas) return acceso("No disponible", "No se pudo cargar el apartado de ventas.", true);
    window.JohaVentas.vista({ E, vista: $("vista"), toast, cargar, api, paginar, pesos });
  }
  window.addEventListener("beforeunload", e => {
    if ((window.JohaCarga && window.JohaCarga.pendientes()) || (window.JohaInventario && window.JohaInventario.pendientes())) { e.preventDefault(); e.returnValue = ""; }
  });

  /* ---------- diálogos ---------- */
  const campo = (id, label, tipo, valor, ayuda, extra) => `<div class="campo"><label for="${id}">${label}</label><input id="${id}" type="${tipo}" value="${esc(valor == null ? "" : valor)}" ${extra || ""}>${ayuda ? `<div class="ayuda">${ayuda}</div>` : ""}</div>`;
  const num = 'inputmode="numeric" min="0" step="1"';
  const dinero = JohaPesos.ATTR + ' placeholder="$"', fp = v => (v ? JohaPesos.fmt(v) : "");
  let enviar = null;
  function abrir(tipo, slug, cantSug) {
    const p = E.productos.get(slug) || { nombre: slug }, i = E.inv.get(slug) || { stock: 0, minimo: 0, costo: 0, precio: 0 };
    $("dlg-error").hidden = true; $("dlg-sub").textContent = p.nombre; $("dlg-ok").textContent = "Guardar";
    // los campos de pesos se leen como entero (25.000 → 25000); el resto, tal cual
    const val = id => { const el = $(id); if (!el.hasAttribute("data-pesos")) return el.value.trim(); const n = JohaPesos.leer(el.value); return n == null ? "" : n; };
    if (tipo === "compra") {
      $("dlg-t").textContent = "Registrar compra";
      $("dlg-campos").innerHTML = `<div class="campo-2">${campo("f-cant", "Cantidad comprada", "number", cantSug || "", "", num + ' min="1" required')}${campo("f-costo", "Costo por unidad", "text", fp(i.costo), "En pesos. Opcional.", dinero)}</div>${campo("f-nota", "Nota", "text", "", "Opcional: proveedor, factura…", 'maxlength="140"')}`;
      enviar = () => api("movimiento", { slug, tipo: "compra", cant: val("f-cant"), costo: val("f-costo"), nota: val("f-nota") });
    } else if (tipo === "ajuste") {
      $("dlg-t").textContent = "Contar existencias";
      $("dlg-campos").innerHTML = campo("f-cant", "Unidades que hay realmente", "number", i.stock, `El sistema dice ${i.stock}. Escribe lo que contaste y se corrige.`, num + " required") + campo("f-nota", "Nota", "text", "", "Opcional: por qué cambió.", 'maxlength="140"');
      enviar = () => api("movimiento", { slug, tipo: "ajuste", cant: val("f-cant"), nota: val("f-nota") });
    } else if (tipo === "agregar") {
      $("dlg-t").textContent = "Agregar al inventario";
      $("dlg-campos").innerHTML = campo("f-cant", "Unidades en stock ahora", "number", "", "Si pones 0, la página la mostrará como «Agotado».", num + " required") +
        `<div class="campo-2">${campo("f-costo", "Costo por unidad", "text", "", "", dinero)}${campo("f-precio", "Precio de venta", "text", "", "", dinero)}</div>` +
        campo("f-min", "Stock mínimo", "number", "", "Cuando baje de aquí, se sugiere comprar.", num);
      enviar = () => api("movimiento", { slug, tipo: Number(val("f-cant")) > 0 ? "compra" : "ajuste", cant: val("f-cant"), costo: val("f-costo"), precio: val("f-precio"), minimo: val("f-min"), nota: "Inventario inicial" });
    } else {
      $("dlg-t").textContent = "Editar pieza";
      const modo0 = i.precio_antes > 0 ? "fijo" : i.precio_antes === 0 ? "no" : "auto";
      $("dlg-campos").innerHTML = `<div class="campo-2">${campo("f-costo", "Costo por unidad", "text", fp(i.costo), "Solo para ti: no se ve en la página.", dinero)}${campo("f-precio", "Precio de venta (lo que cobras)", "text", fp(i.precio), "Es el precio que se ve en la página.", dinero)}</div>` +
        `<fieldset class="dto-caja"><legend>Precio «antes» (tachado, como descuento)</legend>
          <div class="dto-modos" role="radiogroup">
            <label><input type="radio" name="f-modo" value="auto" ${modo0 === "auto" ? "checked" : ""}> Automático (${E.dto}%)</label>
            <label><input type="radio" name="f-modo" value="fijo" ${modo0 === "fijo" ? "checked" : ""}> Personalizado</label>
            <label><input type="radio" name="f-modo" value="no" ${modo0 === "no" ? "checked" : ""}> Sin descuento</label>
          </div>
          <div class="campo-2" id="f-fijo">${campo("f-antes", "Precio antes", "text", i.precio_antes > 0 ? fp(i.precio_antes) : "", "", dinero)}${campo("f-pct", "o el % de descuento", "number", "", "", 'min="1" max="89" inputmode="numeric"')}</div>
          <div class="dto-vista" id="f-vista" aria-live="polite"></div>
        </fieldset>` +
        campo("f-min", "Stock mínimo", "number", i.minimo, "Cuando baje de aquí, se sugiere comprar.", num) +
        `<div class="dlg-extra"><button type="button" class="btn-min peligro" id="f-quitar">Dejar de controlar esta pieza</button><div class="ayuda" style="margin-top:6px;color:var(--suave);font-size:.88rem">Sale del inventario y ya no se marca agotada sola. El historial se conserva.</div></div>`;
      // vista previa de cómo se verá el precio, y % ↔ precio antes enlazados
      const modo = () => (document.querySelector('input[name="f-modo"]:checked') || {}).value || "auto";
      const vista = () => {
        const precio = Number(val("f-precio")) || 0, m = modo();
        $("f-fijo").hidden = m !== "fijo";
        const a = m === "no" ? null : antesDe({ precio, precio_antes: m === "fijo" ? (Number(val("f-antes")) || -1) : null });
        $("f-vista").innerHTML = !precio ? "Sin precio de venta: la página dirá «Consultar precio»."
          : a ? `Así se verá: <s>${pesos(a.antes)}</s> <b>${pesos(precio)}</b> <span class="dto-tag">−${a.pct}%</span>`
          : m === "fijo" ? "El precio antes debe ser mayor que el precio de venta." : `Así se verá: <b>${pesos(precio)}</b>`;
      };
      $("f-pct").addEventListener("input", () => {
        const pct = Number(val("f-pct")), precio = Number(val("f-precio")) || 0;
        if (pct > 0 && pct < 90 && precio) $("f-antes").value = JohaPesos.fmt(redondear(precio / (1 - pct / 100)));
        vista();
      });
      $("f-antes").addEventListener("input", () => { $("f-pct").value = ""; vista(); });
      $("f-precio").addEventListener("input", vista);
      document.querySelectorAll('input[name="f-modo"]').forEach(r => r.addEventListener("change", vista));
      vista();
      enviar = () => {
        if (modo() === "fijo" && !(Number(val("f-antes")) > (Number(val("f-precio")) || 0))) throw new Error("Escribe un precio antes mayor que el precio de venta, o elige «Automático».");
        return api("pieza", { slug, costo: val("f-costo") || 0, precio: val("f-precio") || 0, minimo: val("f-min") || 0,
        precio_antes: modo() === "auto" ? "" : modo() === "no" ? 0 : (val("f-antes") || "") });
      };
      $("f-quitar").addEventListener("click", () => ejecutar(() => api("pieza", { slug, quitar: true })));
    }
    $("dlg").showModal();
    const primero = $("dlg-campos").querySelector("input"); if (primero) primero.select();
  }
  async function ejecutar(fn) {
    const ok = $("dlg-ok"); ok.disabled = true;
    try { await fn(); $("dlg").close(); toast("Guardado"); await cargar(); }
    catch (e) { $("dlg-error").textContent = e.message; $("dlg-error").hidden = false; }
    finally { ok.disabled = false; }
  }
  $("dlg-form").addEventListener("submit", e => {
    e.preventDefault();
    const req = $("dlg-campos").querySelector("input[required]");
    if (req && req.value.trim() === "") { $("dlg-error").textContent = "Escribe la cantidad."; $("dlg-error").hidden = false; req.focus(); return; }
    if (enviar) ejecutar(enviar);
  });
  $("dlg-cancelar").addEventListener("click", () => $("dlg").close());

  /* ---------- eventos ---------- */
  $("tabs").addEventListener("click", e => { const b = e.target.closest("button[data-v]"); if (!b || !E.datos) return;
    if (E.vista === "inventario" && b.dataset.v !== "inventario" && window.JohaInventario && window.JohaInventario.pendientes() && !confirm("Tienes cambios sin publicar en Inventario. Se conservan mientras no cierres la página. ¿Cambiar de pestaña?")) return;
    E.vista = b.dataset.v; pintar(); window.scrollTo(0, 0); });
  $("recargar").addEventListener("click", () => cargar().then(() => E.datos && toast("Actualizado")));

  /* ---------- se actualiza solo, sin gastar el plan gratis ----------
     Cada minuto (solo con el panel a la vista) y al volver a la pestaña se pide una «firma» diminuta
     de cambios. Solo si alguien cambió algo (otra persona del equipo, un pedido o un cliente desde la página)
     se vuelven a cargar los datos, y nunca con un formulario abierto o mientras se escribe. */
  let revisando = false, ultimaRev = Date.now(), pendiente = false;
  const enEdicion = () => {
    if (document.querySelector("dialog[open]")) return true;
    const a = document.activeElement;
    if (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) && a.type !== "search" && $("vista").contains(a)) return true;
    if (E.vista === "carga" && window.JohaCarga && window.JohaCarga.pendientes()) return true;
    if (E.vista === "inventario" && window.JohaInventario && window.JohaInventario.pendientes()) return true;
    return false;
  };
  async function revisarCambios(minimo) {
    if (revisando || document.hidden || !E.datos || !E.datos.firma) return;
    if (minimo && Date.now() - ultimaRev < minimo) return;
    revisando = true; ultimaRev = Date.now();
    try {
      if (!pendiente) {
        const r = await api("firma");
        if (r && r.firma && r.firma !== E.datos.firma) pendiente = r.firma;
      }
      if (pendiente && pendiente === E.datos.firma) pendiente = false;   // ya se cargó por otro lado
      if (pendiente && !enEdicion()) await recargarSolo(pendiente);
    } catch (e) { /* sin conexión: se intenta en la próxima revisión */ }
    finally { revisando = false; }
  }
  async function recargarSolo(nueva) {
    const parte = (f, k) => (String(f || "").split(".").find(x => x[0] === k) || "");
    const antes = E.datos.firma, idsAntes = new Set(E.datos.pedidos.map(p => p.id)), y = scrollY;
    // ¿cambió algo de clientes (cuentas, solicitudes, menciones, beneficios)? entonces también esa parte
    const fid = ["c", "s", "m", "b"].some(k => parte(antes, k) !== parte(nueva, k));
    await cargar();
    pendiente = false;
    scrollTo(0, y);
    if (fid && window.JohaFid && E.fid) {
      await window.JohaFid.cargar().catch(() => {});
      if (E.vista === "clientas") pintar();
    }
    const nuevos = E.datos.pedidos.filter(p => !idsAntes.has(p.id) && p.estado === "nueva").length;
    toast(nuevos ? `${nuevos === 1 ? "Llegó 1 pedido nuevo" : `Llegaron ${nuevos} pedidos nuevos`} 🌷` : "Se actualizó con los últimos cambios.");
  }
  setInterval(() => revisarCambios(), 60000);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) revisarCambios(15000); });
  addEventListener("focus", () => revisarCambios(15000));
  // si quedó un cambio esperando porque había un formulario abierto, se aplica al cerrarlo
  document.addEventListener("close", () => { if (pendiente) setTimeout(() => revisarCambios(), 400); }, true);
  $("vista").addEventListener("change", e => {
    const sel = e.target.closest("[data-porpag]"); if (!sel) return;
    E.porPag = +sel.value || 20; E.pag = {};
    try { localStorage.setItem("joha-gestion-porpag", String(E.porPag)); } catch (x) {}
    pintar();
  });
  $("vista").addEventListener("click", async e => {
    const pb = e.target.closest("[data-pag]");
    if (pb) { const [k, n] = pb.dataset.pag.split(":"); E.pag[k] = +n; pintar(); const c = document.querySelector(".cab"); if (c) c.scrollIntoView({ block: "start" }); return; }
    const f = e.target.closest("[data-filtro]"); if (f) { E.filtro = f.dataset.filtro; E.pag.pedidos = 1; return vPedidos(); }
    const d = e.target.closest("[data-dlg]"); if (d) return abrir(d.dataset.dlg, d.dataset.slug, d.dataset.cant);
    const p = e.target.closest("[data-ped]"), b = e.target.closest("[data-borrar]");
    if (!p && !b) return;
    const btn = p || b; btn.disabled = true;
    try {
      if (p) {
        // al marcar vendida, el vendedor es la tienda (el primero de Ajustes → Vendedores); se cambia en Ventas
        const vend = Array.isArray(E.ajustes && E.ajustes.vendedores) && E.ajustes.vendedores.length ? String(E.ajustes.vendedores[0].nombre || E.ajustes.vendedores[0]) : "JOHA";
        const r = await api("pedido", { id: +p.dataset.ped, estado: p.dataset.est, vendedor: vend });
        if (r && r.aviso) toast(r.aviso, true);
        else toast({ vendida: "Venta registrada. Inventario actualizado.", cancelada: "Pedido cancelado.", nueva: "Pedido reabierto." }[p.dataset.est]);
        if (p.dataset.est === "vendida" && window.JohaFid && E.fid) window.JohaFid.cargar().catch(() => {});
      } else {
        if (!confirm("¿Eliminar este pedido y los datos de contacto? No se puede deshacer.")) { btn.disabled = false; return; }
        await api("pedido-borrar", { id: +b.dataset.borrar });
        toast("Pedido eliminado.");
      }
      await cargar();
    } catch (err) { toast(err.message, true); btn.disabled = false; }
  });

  cargar();
})();
