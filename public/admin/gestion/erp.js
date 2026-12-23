/* Gestión JOHA tipo ERP: Dinero (gastos, caja por medio de pago y pagos a cada persona),
   Compras a proveedores, Reportes (estado de resultados) y Equipo (quién entra y con qué rol).
   Los datos viven en la base de datos (D1): nada de esto genera publicaciones del sitio. */
(function () {
  "use strict";
  const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const norm = s => String(s == null ? "" : s).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
  let C = null;
  const S = { sub: "gastos", periodo: "", rep: "mes", cEstado: "abiertas", ocupado: false, cargado: false, cargando: null };
  const R = { datos: null };   // respuesta de /api/admin/erp

  /* ---------- utilidades ---------- */
  const P = n => C.pesos(n);
  const lista = (clave, def) => {
    const v = C.E.ajustes && C.E.ajustes[clave];
    const l = Array.isArray(v) ? v.map(x => String(typeof x === "string" ? x : (x && x.nombre) || "").trim()).filter(Boolean) : [];
    return l.length ? l : def;
  };
  const medios = () => lista("medios_pago", ["Efectivo", "Nequi", "Daviplata", "Transferencia"]);
  const categorias = () => lista("categorias_gasto", ["Envíos y domicilios", "Empaques y bolsas", "Publicidad y redes", "Comisiones bancarias", "Transporte", "Servicios (internet y teléfono)", "Otros"]);
  const vendedores = () => lista("vendedores", ["JOHA", "FER"]);
  const opts = (l, sel) => l.map(x => `<option${norm(x) === norm(sel) ? " selected" : ""}>${esc(x)}</option>`).join("");
  const CO = 5 * 3600000;   // hora de Colombia
  const mesDe = iso => { const t = Date.parse(iso); return isNaN(t) ? "" : new Date(t - CO).toISOString().slice(0, 7); };
  const diaDe = iso => { const t = Date.parse(iso); return isNaN(t) ? "" : new Date(t - CO).toISOString().slice(0, 10); };
  const hoy = () => new Date(Date.now() - CO).toISOString().slice(0, 10);
  const mesHoy = () => hoy().slice(0, 7);
  const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
  const nombreMes = m => { const [a, n] = m.split("-"); return `${MESES[+n - 1]} ${a}`; };
  const diaTxt = iso => { const d = diaDe(iso); if (!d) return ""; const [a, m, x] = d.split("-"); return `${+x} ${MESES[+m - 1].slice(0, 3)} ${a}`; };
  const yo = () => (R.datos && R.datos.yo) || (C.E.datos && C.E.datos.yo) || { rol: "admin" };
  const puede = () => yo().rol === "admin";
  const nombreDe = slug => (C.E.productos.get(slug) || {}).nombre || slug.replace(/-/g, " ");
  const fechaVenta = p => p.vendido || p.actualizado || p.creado || "";
  const ventas = () => (C.E.datos ? C.E.datos.pedidos.filter(p => p.estado === "vendida") : []);

  async function traer(forzar) {
    if (R.datos && !forzar) return R.datos;
    if (!S.cargando) S.cargando = C.api("erp").then(d => { R.datos = d; return d; }).finally(() => { S.cargando = null; });
    return S.cargando;
  }
  async function hacer(cuerpo, ok) {
    if (S.ocupado) return false;
    S.ocupado = true;
    try { const r = await C.api("erp", cuerpo); C.toast(ok); await traer(true); pintar(); return r || true; }
    catch (e) { C.toast(e.message, true); return false; }
    finally { S.ocupado = false; }
  }

  /* diálogo genérico: campos HTML + lectura de valores; devuelve lo que entregue leer() o null */
  function dialogo(titulo, sub, campos, leer, alAbrir, textoOk) {
    return new Promise(res => {
      const d = document.createElement("dialog");
      d.className = "dlg ven-dlg erp-dlg";
      d.innerHTML = `<form method="dialog" novalidate><h2>${esc(titulo)}</h2>${sub ? `<p class="sub">${esc(sub)}</p>` : ""}${campos}
        <p class="vn-error" hidden></p>
        <div class="dlg-pie"><button type="button" class="btn-sec" data-no>Cancelar</button><button type="submit" class="btn-pri" value="ok">${esc(textoOk || "Guardar")}</button></div></form>`;
      document.body.appendChild(d);
      let valor = null;
      d.querySelector("[data-no]").addEventListener("click", () => d.close("no"));
      d.querySelector("form").addEventListener("submit", e => {
        e.preventDefault();
        try { valor = leer(d); d.close("ok"); }
        catch (x) { const er = d.querySelector(".vn-error"); er.textContent = x.message; er.hidden = false; }
      });
      d.addEventListener("close", () => { d.remove(); res(d.returnValue === "ok" ? valor : null); });
      if (alAbrir) alAbrir(d);
      d.showModal();
      const f = d.querySelector("input:not([type=date]),select"); if (f) f.focus();
    });
  }
  const pesoDe = (d, sel) => JohaPesos.leer(d.querySelector(sel).value);
  const requerido = (v, txt) => { if (v == null || v === "" || v === 0) throw new Error(txt); return v; };

  /* exportar a Excel (CSV con ; y BOM, así abre bien en Excel en español) */
  function exportar(nombre, filas) {
    const celda = v => { const s = v == null ? "" : String(v); return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
    const csv = "\ufeff" + filas.map(f => f.map(celda).join(";")).join("\r\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    a.download = `JOHA-${nombre}-${hoy()}.csv`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }

  /* ---------- cálculos ---------- */
  function calcVenta(p) {
    const bruto = p.items.reduce((s, i) => s + i.cant * (i.precio || 0), 0);
    const costo = p.items.reduce((s, i) => s + i.cant * (i.costo || 0), 0);
    const desc = Math.min(bruto, p.descuento || 0);
    return { bruto, desc, neto: bruto - desc, costo, unidades: p.items.reduce((s, i) => s + i.cant, 0) };
  }
  const totalCompra = c => c.items.reduce((s, i) => s + i.cant * i.costo, 0) + (c.envio || 0) + (c.impuestos || 0) + (c.otros || 0);
  // reparte envío, impuestos y otros según el valor de cada línea (igual que el servidor)
  function costosFinales(items, extra) {
    const base = items.reduce((s, i) => s + i.cant * i.costo, 0), tc = items.reduce((s, i) => s + i.cant, 0) || 1;
    return items.map(i => Math.round(i.costo + (base ? extra * (i.cant * i.costo) / base : extra * i.cant / tc) / i.cant));
  }
  /* saldo de cada medio de pago, desde siempre */
  function saldos() {
    const m = new Map(), suma = (k, v) => { const key = k || "Sin medio"; m.set(key, (m.get(key) || 0) + v); };
    medios().forEach(x => m.set(x, 0));
    (R.datos.caja || []).forEach(c => {
      if (c.tipo === "retiro") suma(c.medio, -c.valor);
      else if (c.tipo === "traslado") { suma(c.medio, -c.valor); suma(c.destino, c.valor); }
      else suma(c.medio, c.valor);
    });
    ventas().forEach(p => (p.abonos || []).forEach(a => { if (a.tipo === "cobro") suma(a.medio, a.valor); }));
    (R.datos.gastos || []).forEach(g => suma(g.medio, -g.valor));
    (R.datos.compras || []).forEach(c => { if (c.estado !== "cancelado" && c.pagado) suma(c.medio, -c.pagado); });
    (R.datos.pagos || []).forEach(x => suma(x.medio, -x.valor));
    if (!m.get("Sin medio")) m.delete("Sin medio");
    else { const v = m.get("Sin medio"); m.delete("Sin medio"); m.set("Sin medio registrado", v); }
    return m;
  }
  const enPeriodo = (iso, per) => per === "todo" || mesDe(iso) === per;
  function mesesConDatos() {
    const s = new Set([mesHoy()]);
    ventas().forEach(p => s.add(mesDe(fechaVenta(p))));
    ["gastos", "pagos", "caja"].forEach(k => (R.datos[k] || []).forEach(x => s.add(mesDe(x.fecha))));
    return [...s].filter(Boolean).sort().reverse();
  }
  const selPeriodo = (id, val) => `<select id="${id}" aria-label="Periodo">${mesesConDatos().map(m => `<option value="${m}"${m === val ? " selected" : ""}>${m === mesHoy() ? "Este mes" : nombreMes(m)}</option>`).join("")}<option value="todo"${val === "todo" ? " selected" : ""}>Todo</option></select>`;

  /* ---------- vista común ---------- */
  async function vista(ctx, cual) {
    C = ctx;
    S.vistaActual = cual;
    if (!R.datos) C.vista.innerHTML = '<p class="cargando">Cargando…</p>';
    try { await traer(!S.cargado); S.cargado = true; }
    catch (e) { C.vista.innerHTML = `<div class="acceso"><h1>No se pudo cargar</h1><p>${esc(e.message)}</p></div>`; return; }
    if (C.E.vista !== cual) return;
    pintar();
  }
  function pintar() {
    if (!S.periodo) S.periodo = mesHoy();
    ({ dinero: vDinero, compras: vCompras, reportes: vReportes, equipo: vEquipo }[S.vistaActual] || vDinero)();
    if (C.etiquetas) C.etiquetas();
  }
  // al actualizar el panel, se vuelven a pedir estos datos la próxima vez
  document.addEventListener("joha:datos", () => {
    S.cargado = false;
    if (C && ["dinero", "compras", "reportes", "equipo"].includes(C.E.vista)) traer(true).then(() => { S.cargado = true; if (["dinero", "compras", "reportes", "equipo"].includes(C.E.vista)) pintar(); }).catch(() => {});
  });

  /* =====================================================================
     DINERO: saldos por medio de pago, gastos, caja y pagos a cada persona
     ===================================================================== */
  function vDinero() {
    const per = S.periodo, sal = saldos();
    const g = R.datos.gastos.filter(x => enPeriodo(x.fecha, per));
    const pg = R.datos.pagos.filter(x => enPeriodo(x.fecha, per));
    const cj = R.datos.caja.filter(x => enPeriodo(x.fecha, per));
    let entradas = 0;
    ventas().forEach(p => (p.abonos || []).forEach(a => { if (a.tipo === "cobro" && enPeriodo(a.fecha, per)) entradas += a.valor; }));
    const tGastos = g.reduce((s, x) => s + x.valor, 0), tPagos = pg.reduce((s, x) => s + x.valor, 0);
    const tCompras = R.datos.compras.filter(c => c.estado !== "cancelado" && enPeriodo(c.fecha, per)).reduce((s, c) => s + (c.pagado || 0), 0);
    const total = [...sal.values()].reduce((s, v) => s + v, 0);
    const subs = [["gastos", `Gastos (${g.length})`], ["caja", `Caja (${cj.length})`], ["pagos", `Pago a cada quien (${pg.length})`]];
    const admin = puede();

    let cuerpo = "";
    if (S.sub === "gastos") {
      const porCat = new Map(); g.forEach(x => porCat.set(x.categoria, (porCat.get(x.categoria) || 0) + x.valor));
      const pag = C.paginar("gastos", g);
      cuerpo = `<div class="erp-acc">${admin ? '<button type="button" class="btn-pri" id="e-gasto">+ Registrar gasto</button>' : ""}
          ${g.length ? '<button type="button" class="btn-sec" data-exp="gastos">Descargar Excel</button>' : ""}</div>
        ${porCat.size ? `<div class="erp-cats">${[...porCat].sort((a, b) => b[1] - a[1]).map(([c, v]) => `<span class="erp-cat"><b>${esc(c)}</b> ${P(v)}</span>`).join("")}</div>` : ""}
        ${g.length ? `<div class="tabla-caja"><table><thead><tr><th>Fecha</th><th>Categoría</th><th>Descripción</th><th>Medio</th><th class="num">Valor</th><th></th></tr></thead><tbody>
          ${pag.items.map(x => `<tr><td>${diaTxt(x.fecha)}</td><td>${esc(x.categoria)}</td><td>${esc(x.descripcion)}</td><td>${esc(x.medio || "—")}</td><td class="num">${P(x.valor)}</td>
            <td>${admin ? `<div class="acc-fila"><button type="button" class="btn-min" data-gasto="${x.id}">Editar</button><button type="button" class="btn-min peligro" data-borrar="gasto-borrar:${x.id}">Borrar</button></div>` : ""}</td></tr>`).join("")}
          </tbody></table></div>${pag.nav}` : '<p class="vacio">No hay gastos en este periodo.</p>'}`;
    } else if (S.sub === "caja") {
      const T = { inicial: "Saldo inicial", aporte: "Aporte (entra plata)", retiro: "Retiro (sale plata)", traslado: "Traslado entre medios" };
      const pag = C.paginar("caja", cj);
      cuerpo = `<p class="erp-ayuda">Para que los saldos cuadren con la realidad: pon el <b>saldo inicial</b> de cada medio una sola vez, y registra aquí la plata que alguien mete o saca del negocio y los <b>traslados</b> (por ejemplo, de Nequi a efectivo).</p>
        <div class="erp-acc">${admin ? '<button type="button" class="btn-pri" id="e-caja">+ Movimiento de caja</button>' : ""}</div>
        ${cj.length ? `<div class="tabla-caja"><table><thead><tr><th>Fecha</th><th>Tipo</th><th>Medio</th><th class="num">Valor</th><th>Nota</th><th></th></tr></thead><tbody>
          ${pag.items.map(x => `<tr><td>${diaTxt(x.fecha)}</td><td>${T[x.tipo] || esc(x.tipo)}</td><td>${esc(x.medio)}${x.destino ? " → " + esc(x.destino) : ""}</td><td class="num">${x.tipo === "retiro" ? "−" : ""}${P(x.valor)}</td><td>${esc(x.nota)}</td>
            <td>${admin ? `<button type="button" class="btn-min peligro" data-borrar="caja-borrar:${x.id}">Borrar</button>` : ""}</td></tr>`).join("")}
          </tbody></table></div>${pag.nav}` : '<p class="vacio">No hay movimientos de caja en este periodo.</p>'}`;
    } else {
      const porP = new Map(); pg.forEach(x => porP.set(x.persona, (porP.get(x.persona) || 0) + x.valor));
      const pag = C.paginar("pagosp", pg);
      cuerpo = `<p class="erp-ayuda">Lo que se le paga a cada persona del equipo: comisiones, utilidades, sueldo o lo que se acuerde. Se registra aparte para ver cuánto recibió cada quien, y en Reportes se resta después de la utilidad del negocio.</p>
        <div class="erp-acc">${admin ? '<button type="button" class="btn-pri" id="e-pago">+ Registrar pago</button>' : ""}
          ${pg.length ? '<button type="button" class="btn-sec" data-exp="pagos">Descargar Excel</button>' : ""}</div>
        ${porP.size ? `<div class="erp-cats">${[...porP].map(([n, v]) => `<span class="erp-cat"><b>${esc(n)}</b> ${P(v)}</span>`).join("")}</div>` : ""}
        ${pg.length ? `<div class="tabla-caja"><table><thead><tr><th>Fecha</th><th>Persona</th><th>Concepto</th><th>Medio</th><th class="num">Valor</th><th>Nota</th><th></th></tr></thead><tbody>
          ${pag.items.map(x => `<tr><td>${diaTxt(x.fecha)}</td><td><b>${esc(x.persona)}</b></td><td>${esc(x.concepto)}</td><td>${esc(x.medio || "—")}</td><td class="num">${P(x.valor)}</td><td>${esc(x.nota)}</td>
            <td>${admin ? `<button type="button" class="btn-min peligro" data-borrar="pago-borrar:${x.id}">Borrar</button>` : ""}</td></tr>`).join("")}
          </tbody></table></div>${pag.nav}` : '<p class="vacio">No hay pagos en este periodo.</p>'}`;
    }

    C.vista.innerHTML = `
      <div class="cab"><div><h1>Dinero</h1><p>Cuánta plata hay en cada medio de pago, en qué se gasta y qué se le paga a cada persona.</p></div>${selPeriodo("e-per", per)}</div>
      <div class="erp-saldos">
        <div class="kpi erp-total"><span class="et">Saldo total</span><span class="val">${P(total)}</span><small>Suma de todos los medios</small></div>
        ${[...sal].map(([m, v]) => `<div class="kpi${v < 0 ? " alerta" : ""}"><span class="et">${esc(m)}</span><span class="val">${P(v)}</span>${m === "Sin medio registrado" ? "<small>Pagos anteriores a esta versión</small>" : ""}</div>`).join("")}
      </div>
      <p class="erp-nota">Saldo = saldo inicial + pagos de clientes + aportes − gastos − compras pagadas − pagos a personas − retiros. Incluye lo cobrado por cada vendedor aunque aún no lo entregue.</p>
      <div class="ven-kpis erp-kpis">
        <div class="kpi"><span class="et">Entró de clientes</span><span class="val">${P(entradas)}</span><small>${per === "todo" ? "Todo" : per === mesHoy() ? "Este mes" : nombreMes(per)}</small></div>
        <div class="kpi"><span class="et">Gastos</span><span class="val">${P(tGastos)}</span></div>
        <div class="kpi"><span class="et">Pagado a proveedores</span><span class="val">${P(tCompras)}</span></div>
        <div class="kpi"><span class="et">Pagos a personas</span><span class="val">${P(tPagos)}</span></div>
      </div>
      <div class="barra" role="group" aria-label="Apartado">${subs.map(([k, t]) => `<button type="button" class="chip" data-sub="${k}" aria-pressed="${S.sub === k}">${t}</button>`).join("")}</div>
      ${cuerpo}`;

    const v = C.vista;
    v.querySelector("#e-per").addEventListener("change", e => { S.periodo = e.target.value; C.E.pag.gastos = C.E.pag.caja = C.E.pag.pagosp = 1; pintar(); });
    v.querySelectorAll("[data-sub]").forEach(b => b.addEventListener("click", () => { S.sub = b.dataset.sub; pintar(); }));
    const on = (id, fn) => { const b = v.querySelector(id); if (b) b.addEventListener("click", fn); };
    on("#e-gasto", () => dlgGasto());
    on("#e-caja", dlgCaja);
    on("#e-pago", dlgPago);
    v.querySelectorAll("[data-gasto]").forEach(b => b.addEventListener("click", () => dlgGasto(R.datos.gastos.find(x => x.id === +b.dataset.gasto))));
    v.querySelectorAll("[data-borrar]").forEach(b => b.addEventListener("click", () => {
      const [accion, id] = b.dataset.borrar.split(":");
      if (confirm("¿Borrar este registro? No se puede deshacer.")) hacer({ accion, id: +id }, "Borrado.");
    }));
    v.querySelectorAll("[data-exp]").forEach(b => b.addEventListener("click", () => {
      if (b.dataset.exp === "gastos") exportar("gastos", [["Fecha", "Categoría", "Descripción", "Medio", "Valor", "Registró"], ...g.map(x => [diaDe(x.fecha), x.categoria, x.descripcion, x.medio, x.valor, x.autor])]);
      else exportar("pagos-personas", [["Fecha", "Persona", "Concepto", "Medio", "Valor", "Nota"], ...pg.map(x => [diaDe(x.fecha), x.persona, x.concepto, x.medio, x.valor, x.nota])]);
    }));
  }

  const campoFecha = (id, val) => `<div class="campo"><label for="${id}">Fecha</label><input id="${id}" type="date" value="${esc(val || hoy())}" max="${hoy()}"></div>`;
  const campoValor = (id, label, val) => `<div class="campo"><label for="${id}">${label}</label><input id="${id}" type="text" ${JohaPesos.ATTR} placeholder="$" value="${val ? JohaPesos.fmt(val) : ""}"></div>`;
  const campoMedio = (id, val, label) => `<div class="campo"><label for="${id}">${label || "Medio de pago"}</label><select id="${id}">${opts(medios(), val)}</select></div>`;

  async function dlgGasto(x) {
    const r = await dialogo(x ? "Editar gasto" : "Registrar gasto", "Lo que se paga para que el negocio funcione (no las compras de mercancía: esas van en Compras).",
      `<div class="vn-fila">${campoValor("g-val", "Valor", x && x.valor)}${campoFecha("g-fecha", x && diaDe(x.fecha))}</div>
       <div class="campo"><label for="g-cat">Categoría</label><select id="g-cat">${opts(categorias(), x && x.categoria)}</select></div>
       <div class="campo"><label for="g-desc">Descripción</label><input id="g-desc" maxlength="200" value="${esc(x ? x.descripcion : "")}" placeholder="Ej.: 100 bolsas de regalo"></div>
       ${campoMedio("g-medio", x && x.medio, "Se pagó con")}`,
      d => ({ valor: requerido(pesoDe(d, "#g-val"), "Escribe el valor del gasto."), fecha: d.querySelector("#g-fecha").value, categoria: d.querySelector("#g-cat").value, descripcion: d.querySelector("#g-desc").value.trim(), medio: d.querySelector("#g-medio").value }));
    if (r) hacer({ accion: "gasto", id: x ? x.id : undefined, ...r }, x ? "Gasto actualizado." : "Gasto registrado.");
  }
  async function dlgCaja() {
    const r = await dialogo("Movimiento de caja", "",
      `<div class="campo"><label for="c-tipo">Tipo</label><select id="c-tipo"><option value="inicial">Saldo inicial (con cuánto empieza un medio)</option><option value="aporte">Aporte: alguien mete plata al negocio</option><option value="retiro">Retiro: alguien saca plata del negocio</option><option value="traslado">Traslado entre medios de pago</option></select></div>
       <div class="vn-fila">${campoValor("c-val", "Valor")}${campoFecha("c-fecha")}</div>
       <div class="vn-fila">${campoMedio("c-medio", "", "Medio")}<div class="campo" id="c-dest-c" hidden><label for="c-dest">Hacia</label><select id="c-dest">${opts(medios(), medios()[1])}</select></div></div>
       <div class="campo"><label for="c-nota">Nota (opcional)</label><input id="c-nota" maxlength="200"></div>`,
      d => {
        const tipo = d.querySelector("#c-tipo").value, medio = d.querySelector("#c-medio").value, destino = d.querySelector("#c-dest").value;
        if (tipo === "traslado" && medio === destino) throw new Error("Elige dos medios de pago distintos.");
        return { tipo, valor: requerido(pesoDe(d, "#c-val"), "Escribe el valor."), fecha: d.querySelector("#c-fecha").value, medio, destino, nota: d.querySelector("#c-nota").value.trim() };
      },
      d => d.querySelector("#c-tipo").addEventListener("change", e => { d.querySelector("#c-dest-c").hidden = e.target.value !== "traslado"; }));
    if (r) hacer({ accion: "caja", ...r }, "Movimiento registrado.");
  }
  async function dlgPago() {
    const r = await dialogo("Pago a una persona", "Comisión, utilidad, sueldo o lo que se acuerde.",
      `<div class="vn-fila"><div class="campo"><label for="p-per">Persona</label><input id="p-per" list="p-pers" maxlength="40" value="${esc(vendedores()[1] || "")}"><datalist id="p-pers">${vendedores().map(n => `<option value="${esc(n)}">`).join("")}</datalist></div>
       <div class="campo"><label for="p-con">Concepto</label><input id="p-con" list="p-cons" maxlength="60" value="Comisión"><datalist id="p-cons"><option value="Comisión"><option value="Utilidades"><option value="Sueldo"><option value="Bonificación"></datalist></div></div>
       <div class="vn-fila">${campoValor("p-val", "Valor")}${campoFecha("p-fecha")}</div>
       ${campoMedio("p-medio", "", "Se pagó con")}
       <div class="campo"><label for="p-nota">Nota (opcional)</label><input id="p-nota" maxlength="200" placeholder="Ej.: ventas de noviembre"></div>`,
      d => ({ persona: requerido(d.querySelector("#p-per").value.trim(), "Escribe a quién se le pagó."), concepto: d.querySelector("#p-con").value.trim(), valor: requerido(pesoDe(d, "#p-val"), "Escribe el valor."), fecha: d.querySelector("#p-fecha").value, medio: d.querySelector("#p-medio").value, nota: d.querySelector("#p-nota").value.trim() }));
    if (r) hacer({ accion: "pago", ...r }, "Pago registrado.");
  }

  /* =====================================================================
     COMPRAS A PROVEEDORES
     ===================================================================== */
  const EST = { pedido: "Pedida", en_camino: "En camino", recibido: "Recibida", cancelado: "Cancelada" };
  function vCompras() {
    const todas = R.datos.compras;
    const filtro = { abiertas: c => c.estado === "pedido" || c.estado === "en_camino", recibido: c => c.estado === "recibido", cancelado: c => c.estado === "cancelado", todas: () => true };
    const l = todas.filter(filtro[S.cEstado] || filtro.todas);
    const pag = C.paginar("compras", l);
    const abiertas = todas.filter(filtro.abiertas);
    const porPagar = todas.filter(c => c.estado !== "cancelado").reduce((s, c) => s + Math.max(0, totalCompra(c) - (c.pagado || 0)), 0);
    const enCamino = abiertas.reduce((s, c) => s + totalCompra(c), 0);
    const mes = todas.filter(c => c.estado !== "cancelado" && mesDe(c.fecha) === mesHoy()).reduce((s, c) => s + totalCompra(c), 0);
    const editar = yo().rol === "admin" || yo().rol === "inventario";
    const chips = [["abiertas", `Por recibir (${abiertas.length})`], ["recibido", "Recibidas"], ["cancelado", "Canceladas"], ["todas", "Todas"]];

    C.vista.innerHTML = `
      <div class="cab"><div><h1>Compras a proveedores</h1><p>Registra lo que le pides a cada proveedor. Al marcarla <b>recibida</b>, las piezas suman al inventario y su costo queda en <b>costo promedio</b>, repartiendo el envío y los impuestos entre las piezas.</p></div>
        ${editar ? '<button type="button" class="btn-pri" id="co-nueva">+ Nueva compra</button>' : ""}</div>
      <div class="ven-kpis erp-kpis">
        <div class="kpi"><span class="et">Por recibir</span><span class="val">${abiertas.length}</span><small>${P(enCamino)} en mercancía</small></div>
        <div class="kpi${porPagar ? " aviso" : ""}"><span class="et">Por pagar a proveedores</span><span class="val">${P(porPagar)}</span></div>
        <div class="kpi"><span class="et">Comprado este mes</span><span class="val">${P(mes)}</span></div>
      </div>
      <div class="barra">${chips.map(([k, t]) => `<button type="button" class="chip" data-ce="${k}" aria-pressed="${S.cEstado === k}">${t}</button>`).join("")}
        ${todas.length ? '<button type="button" class="btn-sec" id="co-exp">Descargar Excel</button>' : ""}</div>
      <div class="ventas erp-compras">${l.length ? pag.items.map(c => tarjetaCompra(c, editar)).join("") : '<p class="vacio">No hay compras en esta lista.</p>'}</div>${pag.nav}`;

    const v = C.vista;
    v.querySelectorAll("[data-ce]").forEach(b => b.addEventListener("click", () => { S.cEstado = b.dataset.ce; C.E.pag.compras = 1; pintar(); }));
    const n = v.querySelector("#co-nueva"); if (n) n.addEventListener("click", () => dlgCompra());
    const ex = v.querySelector("#co-exp"); if (ex) ex.addEventListener("click", () => exportar("compras", [["Compra", "Fecha", "Proveedor", "Referencia", "Estado", "Pieza", "Cantidad", "Costo unitario", "Costo final unitario", "Envío", "Impuestos", "Otros", "Total compra", "Pagado"],
      ...todas.flatMap(c => c.items.map((i, k) => [c.id, diaDe(c.fecha), c.proveedor, c.ref, EST[c.estado], i.nombre, i.cant, i.costo, i.costo_final || "", k ? "" : c.envio, k ? "" : c.impuestos, k ? "" : c.otros, k ? "" : totalCompra(c), k ? "" : c.pagado]))]));
    const compra = id => R.datos.compras.find(c => c.id === id);
    v.querySelectorAll("[data-co-ed]").forEach(b => b.addEventListener("click", () => dlgCompra(compra(+b.dataset.coEd))));
    v.querySelectorAll("[data-co-est]").forEach(s => s.addEventListener("change", () => hacer({ accion: "compra-estado", id: +s.dataset.coEst, estado: s.value }, "Estado actualizado.")));
    v.querySelectorAll("[data-co-rec]").forEach(b => b.addEventListener("click", () => dlgRecibir(compra(+b.dataset.coRec))));
    v.querySelectorAll("[data-co-pag]").forEach(b => b.addEventListener("click", () => dlgPagoCompra(compra(+b.dataset.coPag))));
    v.querySelectorAll("[data-co-bor]").forEach(b => b.addEventListener("click", () => { if (confirm("¿Borrar esta compra? No se puede deshacer.")) hacer({ accion: "compra-borrar", id: +b.dataset.coBor }, "Compra borrada."); }));
  }
  function tarjetaCompra(c, editar) {
    const total = totalCompra(c), saldo = Math.max(0, total - (c.pagado || 0)), abierta = c.estado === "pedido" || c.estado === "en_camino";
    const extras = [["Envío", c.envio], ["Impuestos", c.impuestos], ["Otros", c.otros]].filter(x => x[1]);
    return `<article class="venta erp-compra">
      <header><span class="ref">Compra #${c.id}${c.ref ? " · " + esc(c.ref) : ""}</span><span class="estado e-${c.estado}">${EST[c.estado] || c.estado}</span>
        <span class="fecha">${diaTxt(c.fecha)}${c.recibido ? " · recibida " + diaTxt(c.recibido) : ""}</span><span class="cli">${esc(c.proveedor)}</span></header>
      <ul class="ven-items">${c.items.map(i => `<li><span class="n">${i.cant} × ${esc(i.nombre || nombreDe(i.slug))}</span><span class="st">${P(i.costo)} c/u${i.costo_final && i.costo_final !== i.costo ? ` <small>→ ${P(i.costo_final)} con envío</small>` : ""}</span></li>`).join("")}</ul>
      <div class="ven-tot">${extras.map(([t, v]) => `<span>${t} ${P(v)}</span>`).join("")}<span>Total <b>${P(total)}</b></span>
        <span>${saldo ? `<span class="badge pend">Debe ${P(saldo)}</span>` : '<span class="badge ok">Pagada</span>'} <small>Pagado ${P(c.pagado)}${c.medio && c.pagado ? " · " + esc(c.medio) : ""}</small></span></div>
      ${c.nota ? `<p class="nota">${esc(c.nota)}</p>` : ""}
      ${editar ? `<div class="acc-fila">
        ${abierta ? `<button type="button" class="btn-min pri" data-co-rec="${c.id}">Recibida: sumar al inventario</button>
          <select data-co-est="${c.id}" aria-label="Estado"><option value="pedido"${c.estado === "pedido" ? " selected" : ""}>Pedida</option><option value="en_camino"${c.estado === "en_camino" ? " selected" : ""}>En camino</option><option value="cancelado">Cancelar</option></select>
          <button type="button" class="btn-min" data-co-ed="${c.id}">Editar</button>` : ""}
        ${c.estado !== "cancelado" && saldo ? `<button type="button" class="btn-min" data-co-pag="${c.id}">Registrar pago</button>` : ""}
        ${c.estado === "cancelado" ? `<select data-co-est="${c.id}" aria-label="Estado"><option value="cancelado" selected>Cancelada</option><option value="pedido">Reabrir</option></select>` : ""}
        ${c.estado !== "recibido" ? `<button type="button" class="btn-min peligro" data-co-bor="${c.id}">Borrar</button>` : ""}</div>` : ""}
    </article>`;
  }

  async function dlgCompra(c) {
    const E = C.E;
    const piezas = new Map();
    E.productos.forEach((p, slug) => piezas.set(slug, p.nombre));
    E.inv.forEach((i, slug) => { if (!piezas.has(slug)) piezas.set(slug, slug.replace(/-/g, " ")); });
    const porNombre = new Map([...piezas].map(([s, n]) => [norm(n), s]));
    const proveedores = [...new Set(R.datos.compras.map(x => x.proveedor))];
    const r = await dialogo(c ? `Editar compra #${c.id}` : "Nueva compra", "Las piezas deben existir en el catálogo (créalas antes con Carga rápida si son nuevas).",
      `<datalist id="co-piezas">${[...piezas].sort((a, b) => a[1].localeCompare(b[1], "es")).map(([, n]) => `<option value="${esc(n)}">`).join("")}</datalist>
       <div class="vn-fila"><div class="campo"><label for="co-prov">Proveedor</label><input id="co-prov" list="co-provs" maxlength="60" value="${esc(c ? c.proveedor : proveedores[0] || "SHEIN")}"><datalist id="co-provs">${proveedores.map(p => `<option value="${esc(p)}">`).join("")}</datalist></div>
         <div class="campo"><label for="co-ref">Referencia (opcional)</label><input id="co-ref" maxlength="40" value="${esc(c ? c.ref : "")}" placeholder="Ej.: PEDIDO JOHA 003"></div></div>
       ${campoFecha("co-fecha", c && diaDe(c.fecha))}
       <div class="vn-items" id="co-items"></div>
       <button type="button" class="btn-min" id="co-mas">+ Otra pieza</button>
       <div class="vn-fila erp-3">${campoValor("co-env", "Envío", c && c.envio)}${campoValor("co-imp", "Impuestos", c && c.impuestos)}${campoValor("co-otr", "Otros", c && c.otros)}</div>
       <p class="vn-total">Total: <b id="co-total">$0</b></p>
       <div class="vn-fila">${campoValor("co-pag", "Ya pagado", c && c.pagado)}${campoMedio("co-medio", c && c.medio, "Se pagó con")}</div>
       <div class="campo"><label for="co-nota">Nota (opcional)</label><input id="co-nota" maxlength="300" value="${esc(c ? c.nota : "")}"></div>`,
      d => {
        const it = [...d.querySelectorAll(".vn-item")].map(f => ({ nombre: f.querySelector(".vn-p").value.trim(), slug: porNombre.get(norm(f.querySelector(".vn-p").value)) || "", cant: Math.max(1, +f.querySelector(".vn-c").value || 1), costo: JohaPesos.leer(f.querySelector(".vn-v").value) || 0 })).filter(i => i.nombre);
        if (!it.length) throw new Error("Agrega al menos una pieza.");
        const mala = it.find(i => !i.slug); if (mala) throw new Error(`No encuentro «${mala.nombre}» en el catálogo: elígela de la lista que aparece al escribir.`);
        return { proveedor: requerido(d.querySelector("#co-prov").value.trim(), "Escribe el proveedor."), ref: d.querySelector("#co-ref").value.trim(), fecha: d.querySelector("#co-fecha").value,
          items: it.map(i => ({ slug: i.slug, nombre: piezas.get(i.slug) || i.nombre, cant: i.cant, costo: i.costo })),
          envio: pesoDe(d, "#co-env") || 0, impuestos: pesoDe(d, "#co-imp") || 0, otros: pesoDe(d, "#co-otr") || 0, pagado: pesoDe(d, "#co-pag") || 0, medio: d.querySelector("#co-medio").value, nota: d.querySelector("#co-nota").value.trim() };
      },
      d => {
        const cont = d.querySelector("#co-items");
        const total = () => {
          const it = [...cont.children].map(f => ({ cant: Math.max(1, +f.querySelector(".vn-c").value || 1), costo: JohaPesos.leer(f.querySelector(".vn-v").value) || 0 }));
          const extra = ["#co-env", "#co-imp", "#co-otr"].reduce((s, k) => s + (pesoDe(d, k) || 0), 0);
          const fin = costosFinales(it, extra);
          [...cont.children].forEach((f, k) => { const a = f.querySelector(".vn-aviso"); const txt = extra && it[k].costo ? `Costo final con envío e impuestos: ${P(fin[k])} c/u` : ""; a.textContent = txt; a.hidden = !txt; });
          d.querySelector("#co-total").textContent = P(it.reduce((s, i) => s + i.cant * i.costo, 0) + extra);
        };
        const fila = i => {
          const f = document.createElement("div");
          f.className = "vn-item";
          f.innerHTML = `<input class="vn-p" list="co-piezas" placeholder="Pieza" aria-label="Pieza" value="${esc(i ? i.nombre || nombreDe(i.slug) : "")}">
            <input class="vn-c" type="number" min="1" value="${i ? i.cant : 1}" inputmode="numeric" aria-label="Cantidad">
            <input class="vn-v" type="text" ${JohaPesos.ATTR} placeholder="Costo c/u" aria-label="Costo por unidad" value="${i && i.costo ? JohaPesos.fmt(i.costo) : ""}">
            <button type="button" class="x" aria-label="Quitar pieza">×</button><p class="vn-aviso" hidden></p>`;
          f.querySelector(".vn-p").addEventListener("change", e => {
            const slug = porNombre.get(norm(e.target.value)), inv = slug && E.inv.get(slug), cv = f.querySelector(".vn-v");
            e.target.classList.toggle("mal", !slug && !!e.target.value);
            if (inv && inv.costo && !cv.value) { cv.value = JohaPesos.fmt(inv.costo); total(); }
          });
          f.querySelectorAll("input").forEach(x => x.addEventListener("input", total));
          f.querySelector(".x").addEventListener("click", () => { if (cont.children.length > 1) { f.remove(); total(); } });
          cont.appendChild(f);
        };
        (c && c.items.length ? c.items : [null]).forEach(fila);
        d.querySelector("#co-mas").addEventListener("click", () => fila());
        ["#co-env", "#co-imp", "#co-otr"].forEach(k => d.querySelector(k).addEventListener("input", total));
        total();
      });
    if (r) hacer({ accion: "compra", id: c ? c.id : undefined, ...r }, c ? "Compra actualizada." : "Compra registrada. Márcala recibida cuando llegue.");
  }
  async function dlgRecibir(c) {
    const fin = costosFinales(c.items, (c.envio || 0) + (c.impuestos || 0) + (c.otros || 0));
    const r = await dialogo(`Recibir compra #${c.id}`, `${c.proveedor}${c.ref ? " · " + c.ref : ""}. Revisa que llegó todo: si algo no llegó, primero edita la compra.`,
      `<ul class="erp-rec">${c.items.map((i, k) => { const inv = C.E.inv.get(i.slug), st = inv ? Math.max(0, inv.stock) : 0, co = inv ? inv.costo : 0;
        const prom = st > 0 && co > 0 ? Math.round((st * co + i.cant * fin[k]) / (st + i.cant)) : fin[k];
        return `<li><b>+${i.cant}</b> ${esc(i.nombre || nombreDe(i.slug))}<small>Quedan ${st + i.cant} · costo ${co && st ? `${P(co)} → ` : ""}<b>${P(prom)}</b></small></li>`; }).join("")}</ul>
       ${campoFecha("r-fecha")}`,
      d => ({ fecha: d.querySelector("#r-fecha").value }), null, "Sumar al inventario");
    if (r && await hacer({ accion: "compra-recibir", id: c.id, ...r }, "Compra recibida: inventario y costos actualizados.")) C.cargar();
  }
  async function dlgPagoCompra(c) {
    const total = totalCompra(c);
    const r = await dialogo(`Pago a ${c.proveedor}`, `Total ${P(total)} · ya pagado ${P(c.pagado)}`,
      `<div class="vn-fila">${campoValor("cp-val", "Total pagado hasta hoy", total)}${campoMedio("cp-medio", c.medio, "Medio")}</div>`,
      d => ({ pagado: pesoDe(d, "#cp-val") || 0, medio: d.querySelector("#cp-medio").value }));
    if (r) hacer({ accion: "compra-pago", id: c.id, ...r }, "Pago actualizado.");
  }

  /* =====================================================================
     REPORTES: estado de resultados y análisis
     ===================================================================== */
  function rangoRep() {
    const m = mesHoy(), [a, n] = m.split("-").map(Number);
    const atras = k => { const d = new Date(Date.UTC(a, n - 1 - k, 1)); return d.toISOString().slice(0, 7); };
    if (S.rep === "mes") return { desde: m, hasta: m, txt: "Este mes" };
    if (S.rep === "anterior") return { desde: atras(1), hasta: atras(1), txt: nombreMes(atras(1)) };
    if (S.rep === "3m") return { desde: atras(2), hasta: m, txt: "Últimos 3 meses" };
    if (S.rep === "anio") return { desde: `${a}-01`, hasta: m, txt: `Año ${a}` };
    return { desde: "0000-00", hasta: "9999-99", txt: "Todo" };
  }
  function resultados(desde, hasta) {
    const dentro = iso => { const k = mesDe(iso); return k >= desde && k <= hasta; };
    const vs = ventas().filter(p => dentro(fechaVenta(p)));
    const r = { bruto: 0, desc: 0, neto: 0, costo: 0, n: vs.length, unidades: 0, gastos: new Map(), tGastos: 0, pagos: 0, sinCosto: 0 };
    vs.forEach(p => { const k = calcVenta(p); r.bruto += k.bruto; r.desc += k.desc; r.neto += k.neto; r.costo += k.costo; r.unidades += k.unidades; p.items.forEach(i => { if (!i.costo) r.sinCosto += i.cant; }); });
    R.datos.gastos.filter(g => dentro(g.fecha)).forEach(g => { r.gastos.set(g.categoria, (r.gastos.get(g.categoria) || 0) + g.valor); r.tGastos += g.valor; });
    R.datos.pagos.filter(x => dentro(x.fecha)).forEach(x => { r.pagos += x.valor; });
    r.utilBruta = r.neto - r.costo; r.utilOper = r.utilBruta - r.tGastos; r.final = r.utilOper - r.pagos;
    r.ventas = vs;
    return r;
  }
  const pct = (a, b) => (b ? Math.round(a / b * 100) + "%" : "—");
  function vReportes() {
    const rg = rangoRep(), r = resultados(rg.desde, rg.hasta);
    // por pieza, vendedor, canal y medio
    const porPieza = new Map(), porVend = new Map(), porCanal = new Map(), porMedio = new Map();
    const sumar = (m, k, neto, util, n) => { const x = m.get(k) || { neto: 0, util: 0, n: 0 }; x.neto += neto; x.util += util; x.n += n; m.set(k, x); };
    r.ventas.forEach(p => {
      const k = calcVenta(p), f = k.bruto ? k.neto / k.bruto : 1;
      p.items.forEach(i => sumar(porPieza, i.nombre || nombreDe(i.slug), i.cant * i.precio * f, i.cant * (i.precio * f - (i.costo || 0)), i.cant));
      sumar(porVend, p.vendedor || "Sin vendedor", k.neto, k.neto - k.costo, 1);
      sumar(porCanal, p.origen === "manual" ? "Directa (WhatsApp, en persona, Instagram)" : "Cotización desde la página", k.neto, k.neto - k.costo, 1);
      (p.abonos || []).forEach(a => { if (a.tipo === "cobro") sumar(porMedio, a.medio || "Sin medio registrado", a.valor, 0, 1); });
    });
    // últimos 12 meses
    const [a, n] = mesHoy().split("-").map(Number);
    const meses = Array.from({ length: 12 }, (_, k) => new Date(Date.UTC(a, n - 12 + k, 1)).toISOString().slice(0, 7));
    const serie = meses.map(m => ({ m, ...resultados(m, m) }));
    const maxS = Math.max(1, ...serie.map(s => Math.max(s.neto, Math.abs(s.final))));
    const top = [...porPieza].sort((x, y) => y[1].neto - x[1].neto).slice(0, 10);
    const tabla = (m, t1) => [...m].sort((x, y) => y[1].neto - x[1].neto).map(([k, x]) => `<li><span>${esc(k)}<br><span class="razon">${x.n} ${x.n === 1 ? t1.replace(/s$/, "").replace(/de$/, "d") : t1}${x.util ? ` · ganancia ${P(x.util)}` : ""}</span></span><span class="n">${P(x.neto)}</span></li>`).join("");
    const fila = (t, v, cls, nota) => `<tr class="${cls || ""}"><td>${t}${nota ? `<small>${nota}</small>` : ""}</td><td class="num">${P(v)}${/sub|total/.test(cls || "") && r.neto ? `<small>${pct(v, r.neto)} de las ventas</small>` : ""}</td></tr>`;

    C.vista.innerHTML = `
      <div class="cab"><div><h1>Reportes</h1><p>Estado de resultados: lo que se vendió, lo que costó, los gastos y lo que queda. Las cifras salen de Ventas, Compras y Dinero.</p></div>
        <div class="erp-acc"><select id="r-per" aria-label="Periodo">${[["mes", "Este mes"], ["anterior", "Mes anterior"], ["3m", "Últimos 3 meses"], ["anio", "Este año"], ["todo", "Todo"]].map(([k, t]) => `<option value="${k}"${S.rep === k ? " selected" : ""}>${t}</option>`).join("")}</select>
          <button type="button" class="btn-sec" id="r-exp">Descargar Excel</button></div></div>
      <div class="dos-col erp-rep">
        <div class="bloque"><h2>Estado de resultados · ${esc(rg.txt)}</h2>
          <div class="tabla-caja"><table class="erp-er"><thead><tr><th>Concepto</th><th class="num">Valor</th></tr></thead><tbody>
            ${fila("Ventas brutas", r.bruto, "", `${r.n} ${r.n === 1 ? "venta" : "ventas"} · ${r.unidades} piezas`)}
            ${r.desc ? fila("− Descuentos por beneficios", -r.desc) : ""}
            ${fila("Ventas netas", r.neto, "sub")}
            ${fila("− Costo de lo vendido", -r.costo, "", r.sinCosto ? `${r.sinCosto} piezas sin costo registrado: la utilidad sale más alta` : "")}
            ${fila("Utilidad bruta", r.utilBruta, "sub")}
            ${[...r.gastos].sort((x, y) => y[1] - x[1]).map(([c, v]) => fila("− " + esc(c), -v, "det")).join("")}
            ${fila("Utilidad operacional", r.utilOper, "sub", r.tGastos ? `Gastos: ${P(r.tGastos)}` : "Sin gastos registrados en el periodo")}
            ${r.pagos ? fila("− Pagos a personas", -r.pagos, "det", "Comisiones, utilidades, sueldos") : ""}
            ${fila("Resultado del periodo", r.final, "total " + (r.final < 0 ? "neg" : "pos"))}
          </tbody></table></div>
          <h2 style="margin-top:26px">Últimos 12 meses</h2>
          <div class="erp-barras" role="img" aria-label="Ventas netas y resultado de los últimos 12 meses">
            ${serie.map(s => `<div class="erp-mes" title="${nombreMes(s.m)}: ventas ${P(s.neto)} · resultado ${P(s.final)}"><div class="erp-b"><i class="v" style="height:${Math.round(s.neto / maxS * 100)}%"></i><i class="r${s.final < 0 ? " neg" : ""}" style="height:${Math.round(Math.abs(s.final) / maxS * 100)}%"></i></div><span>${MESES[+s.m.slice(5) - 1].slice(0, 3)}</span></div>`).join("")}
          </div>
          <p class="erp-ley"><i class="v"></i> Ventas netas <i class="r"></i> Resultado</p>
        </div>
        <div class="bloque">
          <h2>Lo más vendido</h2>${top.length ? `<ul class="lista-simple">${tabla(new Map(top), "unidades")}</ul>` : '<p class="vacio">Sin ventas en el periodo.</p>'}
          <h2 style="margin-top:26px">Por vendedor</h2>${porVend.size ? `<ul class="lista-simple">${tabla(porVend, "ventas")}</ul>` : '<p class="vacio">—</p>'}
          <h2 style="margin-top:26px">Por canal</h2>${porCanal.size ? `<ul class="lista-simple">${tabla(porCanal, "ventas")}</ul>` : '<p class="vacio">—</p>'}
          <h2 style="margin-top:26px">Pagos recibidos por medio</h2>${porMedio.size ? `<ul class="lista-simple">${tabla(porMedio, "pagos")}</ul>` : '<p class="vacio">—</p>'}
        </div>
      </div>`;
    const v = C.vista;
    v.querySelector("#r-per").addEventListener("change", e => { S.rep = e.target.value; pintar(); });
    v.querySelector("#r-exp").addEventListener("click", () => {
      const filas = [["ESTADO DE RESULTADOS", rg.txt], [], ["Concepto", "Valor"], ["Ventas brutas", r.bruto], ["Descuentos por beneficios", -r.desc], ["Ventas netas", r.neto], ["Costo de lo vendido", -r.costo], ["Utilidad bruta", r.utilBruta],
        ...[...r.gastos].map(([c, x]) => ["Gasto: " + c, -x]), ["Utilidad operacional", r.utilOper], ["Pagos a personas", -r.pagos], ["Resultado del periodo", r.final],
        [], ["DETALLE DE VENTAS"], ["Fecha", "Código", "Cliente", "Vendedor", "Canal", "Pieza", "Cantidad", "Precio", "Costo", "Subtotal", "Descuento venta", "Pagado por el cliente"],
        ...r.ventas.flatMap(p => { const pagado = (p.abonos || []).filter(a => a.tipo === "cobro").reduce((s, a) => s + a.valor, 0);
          return p.items.map((i, k) => [diaDe(fechaVenta(p)), p.ref, p.nombre, p.vendedor, p.origen === "manual" ? "Directa" : "Página", i.nombre, i.cant, i.precio, i.costo, i.cant * i.precio, k ? "" : p.descuento || 0, k ? "" : pagado]); }),
        [], ["ÚLTIMOS 12 MESES"], ["Mes", "Ventas netas", "Costo", "Gastos", "Pagos a personas", "Resultado"], ...serie.map(s => [s.m, s.neto, s.costo, s.tGastos, s.pagos, s.final])];
      exportar("reporte-" + S.rep, filas);
    });
  }

  /* =====================================================================
     EQUIPO: quién entra a Gestión, con qué rol, y registro de cambios
     ===================================================================== */
  const ROL_TXT = {
    admin: "Todo: dinero, reportes, equipo y configuración.",
    vendedor: "Pedidos, sus propias ventas (sin ver costos) y beneficios de clientes.",
    inventario: "Inventario, compras a proveedores, carga rápida y movimientos.",
    lectura: "Ve todo pero no puede cambiar nada (por ejemplo, un contador)."
  };
  function vEquipo() {
    const us = R.datos.usuarios || [], roles = R.datos.roles || {}, au = R.datos.auditoria || [];
    const pag = C.paginar("audit", au);
    C.vista.innerHTML = `
      <div class="cab"><div><h1>Equipo</h1><p>Cada persona entra con su propia cuenta de GitHub (debe tener acceso al repositorio). Aquí decides qué puede hacer cada una en Gestión.</p></div>
        <button type="button" class="btn-pri" id="eq-nuevo">+ Agregar persona</button></div>
      ${yo().inicial ? `<div class="erp-aviso"><b>Aún no hay equipo configurado</b>: por ahora todas las personas con acceso al repositorio entran como administradoras. Agrégate primero <b>tú</b> (usuario <b>${esc(yo().login)}</b>) como Administrador y luego a los demás: desde ese momento, quien no esté en la lista no podrá entrar a Gestión.</div>` : ""}
      <div class="erp-roles">${Object.entries(roles).map(([k, t]) => `<div class="kpi"><span class="et">${esc(t)}</span><small>${ROL_TXT[k] || ""}</small></div>`).join("")}</div>
      ${us.length ? `<div class="tabla-caja"><table><thead><tr><th>Persona</th><th>Usuario de GitHub</th><th>Rol</th><th>Vendedor en Ventas</th><th>Estado</th><th></th></tr></thead><tbody>
        ${us.map(u => `<tr><td><b>${esc(u.nombre)}</b>${norm(u.login) === norm(yo().login) ? ' <span class="badge ok">Tú</span>' : ""}</td><td>@${esc(u.login)}</td><td>${esc(roles[u.rol] || u.rol)}</td><td>${esc(u.vendedor || "—")}</td>
          <td>${u.activo ? '<span class="badge ok">Activo</span>' : '<span class="badge">Sin acceso</span>'}</td>
          <td><div class="acc-fila"><button type="button" class="btn-min" data-eq="${esc(u.login)}">Editar</button>${norm(u.login) === norm(yo().login) ? "" : `<button type="button" class="btn-min peligro" data-eq-bor="${esc(u.login)}">Quitar</button>`}</div></td></tr>`).join("")}
        </tbody></table></div>` : ""}
      <h2 class="erp-h2">Registro de cambios</h2>
      <p class="erp-ayuda">Quién hizo qué en Gestión (los 400 más recientes).</p>
      ${au.length ? `<div class="tabla-caja"><table><thead><tr><th>Fecha</th><th>Quién</th><th>Qué</th><th>Detalle</th></tr></thead><tbody>
        ${pag.items.map(x => `<tr><td>${esc(C.fecha ? C.fecha(x.fecha) : diaTxt(x.fecha))}</td><td>@${esc(x.usuario)}</td><td>${esc(x.accion)}</td><td class="erp-det">${esc(x.detalle)}</td></tr>`).join("")}
        </tbody></table></div>${pag.nav}` : '<p class="vacio">Todavía no hay cambios registrados.</p>'}`;
    const v = C.vista;
    v.querySelector("#eq-nuevo").addEventListener("click", () => dlgUsuario(yo().inicial ? { login: yo().login, nombre: "", rol: "admin", activo: 1 } : null));
    v.querySelectorAll("[data-eq]").forEach(b => b.addEventListener("click", () => dlgUsuario(us.find(u => u.login === b.dataset.eq), true)));
    v.querySelectorAll("[data-eq-bor]").forEach(b => b.addEventListener("click", () => { if (confirm(`¿Quitar a @${b.dataset.eqBor} del equipo? Ya no podrá entrar a Gestión.`)) hacer({ accion: "usuario-borrar", login: b.dataset.eqBor }, "Persona quitada del equipo."); }));
  }
  async function dlgUsuario(u, editando) {
    const roles = R.datos.roles || {};
    const r = await dialogo(editando ? "Editar persona" : "Agregar persona", "",
      `<div class="vn-fila"><div class="campo"><label for="u-nom">Nombre</label><input id="u-nom" maxlength="60" value="${esc(u ? u.nombre : "")}"></div>
        <div class="campo"><label for="u-login">Usuario de GitHub</label><input id="u-login" maxlength="40" value="${esc(u ? u.login : "")}" ${editando ? "readonly" : ""} placeholder="sin @" autocapitalize="off" spellcheck="false"></div></div>
       <div class="campo"><label for="u-rol">Rol</label><select id="u-rol">${Object.entries(roles).map(([k, t]) => `<option value="${k}"${u && u.rol === k ? " selected" : ""}>${esc(t)}</option>`).join("")}</select><div class="ayuda" id="u-ay"></div></div>
       <div class="campo" id="u-vend-c"><label for="u-vend">Vendedor en Ventas</label><select id="u-vend"><option value="">—</option>${opts(vendedores(), u && u.vendedor)}</select><div class="ayuda">Sus ventas quedan a este nombre y solo ve las suyas.</div></div>
       <label class="chk"><input type="checkbox" id="u-act" ${!u || u.activo ? "checked" : ""}> Puede entrar a Gestión</label>`,
      d => {
        const rol = d.querySelector("#u-rol").value, vend = d.querySelector("#u-vend").value;
        if (rol === "vendedor" && !vend) throw new Error("Elige con qué nombre de vendedor quedan sus ventas.");
        return { login: requerido(d.querySelector("#u-login").value.trim().replace(/^@/, ""), "Escribe el usuario de GitHub."), nombre: d.querySelector("#u-nom").value.trim(), rol, vendedor: vend, activo: d.querySelector("#u-act").checked };
      },
      d => {
        const sel = d.querySelector("#u-rol");
        const ver = () => { d.querySelector("#u-ay").textContent = ROL_TXT[sel.value] || ""; d.querySelector("#u-vend-c").hidden = sel.value !== "vendedor"; };
        sel.addEventListener("change", ver); ver();
      });
    if (r && await hacer({ accion: "usuario", ...r }, editando ? "Cambios guardados." : "Persona agregada al equipo.")) C.cargar();
  }

  window.JohaERP = { vista, recargar: ctx => { if (!C && ctx) C = ctx; return traer(true); } };
})();
