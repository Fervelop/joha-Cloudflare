/* Ventas (Gestión JOHA): cada venta con sus piezas, quién la vendió, lo que pagó la clienta (abonos)
   y lo que el vendedor ya entregó a la tienda. Resúmenes del periodo y registro de ventas hechas
   fuera de la página (WhatsApp, en persona, Instagram).
   Los datos viven en la base de datos (D1): nada de esto genera una publicación del sitio. */
(function () {
  "use strict";
  const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const norm = s => String(s == null ? "" : s).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
  let C = null;
  const S = { periodo: "", vendedor: "", estado: "todas", q: "", ocupado: false };

  const vendedores = () => {
    const l = Array.isArray(C.E.ajustes && C.E.ajustes.vendedores) ? C.E.ajustes.vendedores.map(v => String(typeof v === "string" ? v : (v && v.nombre) || "").trim()).filter(Boolean) : [];
    return l.length ? l : ["JOHA", "FER"];
  };
  const tienda = () => vendedores()[0];
  // medios de pago (Ajustes → Medios de pago); Dinero muestra el saldo de cada uno
  const medios = () => {
    const l = Array.isArray(C.E.ajustes && C.E.ajustes.medios_pago) ? C.E.ajustes.medios_pago.map(v => String(typeof v === "string" ? v : (v && v.nombre) || "").trim()).filter(Boolean) : [];
    return l.length ? l : ["Efectivo", "Nequi", "Daviplata", "Transferencia"];
  };
  const opMedios = (sel) => medios().map(m => `<option${m === sel ? " selected" : ""}>${esc(m)}</option>`).join("");
  // rol de quien usa Gestión (Equipo): el vendedor solo ve y registra lo suyo, sin costos
  const yo = () => (C.E.datos && C.E.datos.yo) || { rol: "admin" };
  const esVend = () => yo().rol === "vendedor";
  const transportadoras = () => {
    const l = Array.isArray(C.E.ajustes && C.E.ajustes.transportadoras) ? C.E.ajustes.transportadoras.map(v => String(typeof v === "string" ? v : (v && v.nombre) || "").trim()).filter(Boolean) : [];
    return l.length ? l : ["Interrapidísimo", "Servientrega", "Coordinadora", "Envía", "Domicilio"];
  };
  /* entrega de cada pieza a la clienta */
  const ENT = { pendiente: "Pendiente", lista: "Lista para entregar", enviado: "Enviado", entregado: "Entregado" };
  const DIAS_AVISO = 3;
  const estEnt = i => (ENT[i.entrega] ? i.entrega : "pendiente");
  const diasDesde = f => { const t = Date.parse(f); return isNaN(t) ? 0 : Math.floor((Date.now() - t) / 86400000); };
  const hoyLocal = () => new Date(Date.now() - 5 * 3600000).toISOString().slice(0, 10);
  // celular colombiano para wa.me: 3001234567 → 573001234567
  const waNum = c => { const d = String(c || "").replace(/\D/g, ""); return d.length === 10 && d[0] === "3" ? "57" + d : d; };   // el primero de la lista es la tienda: no «entrega» dinero
  const fechaDe = p => p.vendido || p.actualizado || p.creado || "";
  const mesDe = f => String(f).slice(0, 7);
  const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
  const nombreMes = m => { const [a, n] = m.split("-"); return `${MESES[+n - 1]} ${a}`; };
  const dia = f => { const d = new Date(f); return isNaN(d) ? "" : d.toLocaleDateString("es-CO", { day: "numeric", month: "short", year: "numeric" }); };

  function calc(p) {
    // total = piezas menos el beneficio de la clienta (si usó uno)
    const bruto = p.items.reduce((s, i) => s + i.cant * (i.precio || 0), 0), descuento = Math.min(bruto, p.descuento || 0);
    const total = bruto - descuento;
    const costo = p.items.reduce((s, i) => s + i.cant * (i.costo || 0), 0);
    const cobrado = (p.abonos || []).filter(a => a.tipo === "cobro").reduce((s, a) => s + a.valor, 0);
    const entregado = (p.abonos || []).filter(a => a.tipo === "entrega").reduce((s, a) => s + a.valor, 0);
    const vend = p.vendedor || tienda();
    const esTienda = norm(vend) === norm(tienda());
    return {
      bruto, descuento, total, costo, ganancia: total - costo, sinCosto: p.items.some(i => !i.costo),
      cobrado, saldo: Math.max(0, total - cobrado), entregado, vend, esTienda,
      porEntregar: esTienda ? 0 : Math.max(0, cobrado - entregado),
      ent: entregaDe(p)
    };
  }

  // resumen de la entrega de una venta: cuántas piezas en cada estado y hace cuánto espera la más vieja
  function entregaDe(p) {
    const n = { pendiente: 0, lista: 0, enviado: 0, entregado: 0 };
    let dias = 0;
    p.items.forEach(i => {
      const e = estEnt(i); n[e] += i.cant;
      // pendiente o lista: desde la venta; enviada: desde el envío
      if (e !== "entregado") dias = Math.max(dias, diasDesde(e === "enviado" && i.entrega_fecha ? i.entrega_fecha : fechaDe(p)));
    });
    const piezas = p.items.reduce((s, i) => s + i.cant, 0), faltan = piezas - n.entregado;
    return { n, piezas, faltan, dias: faltan ? dias : 0, vieja: faltan > 0 && dias > DIAS_AVISO };
  }

  function ventas() { return (C.E.datos.pedidos || []).filter(p => p.estado === "vendida"); }

  function pintar() {
    const v = C.vista, P = C.pesos;
    const todas = ventas().map(p => ({ p, k: calc(p) })).sort((a, b) => fechaDe(b.p).localeCompare(fechaDe(a.p)));
    const meses = [...new Set(todas.map(x => mesDe(fechaDe(x.p))).filter(Boolean))].sort().reverse();
    const hoy = new Date().toISOString().slice(0, 7);
    if (!S.periodo) S.periodo = hoy;
    if (S.periodo !== "todo" && !meses.includes(S.periodo)) meses.unshift(S.periodo);
    const enPeriodo = todas.filter(x => S.periodo === "todo" || mesDe(fechaDe(x.p)) === S.periodo);

    // resúmenes del periodo
    const vendido = enPeriodo.reduce((s, x) => s + x.k.total, 0);
    const ganancia = enPeriodo.reduce((s, x) => s + x.k.ganancia, 0);
    const sinCosto = enPeriodo.some(x => x.k.sinCosto);
    const porVend = new Map();
    enPeriodo.forEach(x => { const r = porVend.get(x.k.vend) || { n: 0, total: 0 }; r.n++; r.total += x.k.total; porVend.set(x.k.vend, r); });
    // pendientes: de todas las ventas (las deudas no dependen del mes)
    const sinEntregar = todas.filter(x => x.k.ent.faltan > 0);
    const piezasFaltan = sinEntregar.reduce((s, x) => s + x.k.ent.faltan, 0);
    const nViejas = sinEntregar.filter(x => x.k.ent.vieja).length;
    const porEstado = ["pendiente", "lista", "enviado"].map(e => [e, todas.reduce((s, x) => s + x.k.ent.n[e], 0)]).filter(([, c]) => c);

    // tablero: qué falta en cada venta. Lo pendiente se cuenta en TODAS las fechas (una deuda no depende del mes);
    // «Completadas» y «Todas» son del periodo elegido. Respeta el vendedor elegido.
    const delVend = x => !S.vendedor || norm(x.k.vend) === norm(S.vendedor);
    const FILTRO = {
      pend: x => x.k.saldo > 0 || x.k.ent.faltan > 0 || x.k.porEntregar > 0,
      piezas: x => x.k.ent.faltan > 0,
      saldo: x => x.k.saldo > 0,
      entregar: x => x.k.porEntregar > 0,
      completas: x => !x.k.saldo && !x.k.ent.faltan && !x.k.porEntregar,
      todas: () => true
    };
    const PEND = ["pend", "piezas", "saldo", "entregar"];
    if (!FILTRO[S.estado]) S.estado = "todas";
    const baseT = todas.filter(delVend), baseP = enPeriodo.filter(delVend);
    const cuenta = k => (PEND.includes(k) ? baseT : baseP).filter(FILTRO[k]);
    const T = Object.fromEntries(Object.keys(FILTRO).map(k => [k, cuenta(k)]));
    const q = norm(S.q);
    const lista = T[S.estado].filter(x => !q || norm([x.p.ref, x.p.nombre, x.p.celular, ...x.p.items.map(i => i.nombre)].join(" ")).includes(q));
    // lo pendiente: primero lo más antiguo
    if (PEND.includes(S.estado)) lista.sort((a, b) => fechaDe(a.p).localeCompare(fechaDe(b.p)));
    const etPer = S.periodo === "todo" ? "Todas las fechas" : S.periodo === hoy ? "Este mes" : nombreMes(S.periodo);
    const nV = n => `${n} ${n === 1 ? "venta" : "ventas"}`;
    const piezasT = T.piezas.reduce((s, x) => s + x.k.ent.faltan, 0), viejasT = T.piezas.filter(x => x.k.ent.vieja).length;
    const recibir = new Map(); T.entregar.forEach(x => recibir.set(x.k.vend, (recibir.get(x.k.vend) || 0) + x.k.porEntregar));
    const ICO = {
      pend: '<path d="M12 7v5l3 2"/><circle cx="12" cy="12" r="9"/>',
      piezas: '<path d="M3 7l9-4 9 4-9 4-9-4z"/><path d="M3 7v10l9 4 9-4V7"/><path d="M12 11v10"/>',
      saldo: '<rect x="3" y="6" width="18" height="12" rx="2"/><circle cx="12" cy="12" r="2.5"/>',
      entregar: '<path d="M4 12h12"/><path d="M12 6l6 6-6 6"/><path d="M20 5v14"/>',
      completas: '<circle cx="12" cy="12" r="9"/><path d="M8 12.5l2.7 2.7L16.5 9.5"/>',
      todas: '<path d="M4 6h16M4 12h16M4 18h16"/>'
    };
    const tile = (k, titulo, num, det, tono) => `<button type="button" class="vt${tono ? " " + tono : ""}" data-vf="${k}" aria-pressed="${S.estado === k}">
        <svg class="vt-i" aria-hidden="true" viewBox="0 0 24 24">${ICO[k]}</svg><span class="vt-t">${titulo}</span><span class="vt-n">${num}</span><small>${det}</small></button>`;
    const tablero = `<div class="ven-tablero" role="group" aria-label="Estado de las ventas">
      ${tile("pend", "Pendientes", T.pend.length, T.pend.length ? "Falta entregar, cobrar o recibir algo" : "Nada pendiente", T.pend.length ? "aviso" : "ok")}
      ${tile("piezas", "Por entregar al cliente", T.piezas.length, piezasT ? `${piezasT} ${piezasT === 1 ? "pieza" : "piezas"}${viejasT ? ` · <b class="rojo">${viejasT} con más de ${DIAS_AVISO} días</b>` : ""}` : "Todo entregado", viejasT ? "alerta" : T.piezas.length ? "aviso" : "ok")}
      ${tile("saldo", "Por cobrar al cliente", T.saldo.length, T.saldo.length ? P(T.saldo.reduce((s, x) => s + x.k.saldo, 0)) + " en total" : "Todo pagado", T.saldo.length ? "aviso" : "ok")}
      ${tile("entregar", esVend() ? `Por entregar a ${esc(tienda())}` : "Por recibir de vendedores", T.entregar.length, recibir.size ? [...recibir].map(([n, val]) => `${esVend() ? "" : esc(n) + " "}${P(val)}`).join(" · ") : "Nada por recibir", T.entregar.length ? "aviso" : "ok")}
      ${tile("completas", "Completadas 100 %", T.completas.length, `Pagadas, entregadas y con el dinero recibido · ${etPer.toLowerCase()}`, "")}
      ${tile("todas", "Todas", T.todas.length, etPer, "")}
    </div>`;
    const pg = C.paginar("ventas", lista);
    const lv = vendedores();

    v.innerHTML = `
      <div class="cab"><div><h1>Ventas</h1><p>Cada venta con sus piezas, quién la vendió, lo que ya se pagó y lo que el vendedor ya entregó. Cambiar aquí no genera publicaciones del sitio.</p></div>
        ${yo().rol === "lectura" ? "" : '<button type="button" class="btn-pri" id="v-nueva">+ Registrar venta</button>'}</div>
      <div class="barra ven-barra">
        <select id="v-periodo" aria-label="Periodo">${meses.map(m => `<option value="${m}"${m === S.periodo ? " selected" : ""}>${m === hoy ? "Este mes" : nombreMes(m)}</option>`).join("")}<option value="todo"${S.periodo === "todo" ? " selected" : ""}>Todo</option></select>
        <select id="v-vend" aria-label="Vendedor"><option value="">Todos los vendedores</option>${lv.map(n => `<option${norm(n) === norm(S.vendedor) ? " selected" : ""}>${esc(n)}</option>`).join("")}</select>
        <input class="buscar" id="v-buscar" type="search" placeholder="Buscar cliente, pieza o código" value="${esc(S.q)}" aria-label="Buscar venta">
      </div>
      ${tablero}
      <div class="ven-kpis">
        <div class="kpi"><span class="et">Vendido · ${S.periodo === "todo" ? "todo" : S.periodo === hoy ? "este mes" : nombreMes(S.periodo)}</span><span class="val">${P(vendido)}</span><small>${enPeriodo.length} ${enPeriodo.length === 1 ? "venta" : "ventas"}</small></div>
        <div class="kpi"${esVend() ? " hidden" : ""}><span class="et">Ganancia</span><span class="val">${P(ganancia)}</span><small>${sinCosto ? "Algunas piezas no tienen costo registrado" : "Precio vendido menos costo"}</small></div>
      </div>
      ${porVend.size ? `<div class="ven-porvend"><span class="et">Ventas por vendedor</span>${[...porVend].sort((a, b) => b[1].total - a[1].total).map(([n, r]) => `<span class="pv"><b>${esc(n)}</b> ${P(r.total)} <small>(${r.n})</small></span>`).join("")}</div>` : ""}
      ${PEND.includes(S.estado) ? `<p class="ven-nota">Mostrando lo pendiente de <b>todas las fechas</b>, primero lo más antiguo.${S.periodo !== "todo" ? " El mes elegido arriba solo cambia «Vendido», «Completadas» y «Todas»." : ""}</p>` : ""}
      ${lista.length ? `<div class="ventas">${pg.items.map(x => tarjeta(x.p, x.k, lv)).join("")}</div>${pg.nav}`
        : `<p class="vacio">${todas.length ? (S.estado === "pend" ? "¡Todo al día! No hay nada pendiente." : "No hay ventas con este filtro.") : "Aún no hay ventas. Se crean al marcar un pedido como «Vendida» o con «Registrar venta»."}</p>`}`;
    enlazar();
  }

  // resumen de qué falta en la venta (o que está completa)
  function estadoVenta(k) {
    const f = [];
    if (k.ent.faltan) f.push(`<span class="ve-f${k.ent.vieja ? " mal" : ""}">Entregar ${k.ent.faltan} ${k.ent.faltan === 1 ? "pieza" : "piezas"}</span>`);
    if (k.saldo) f.push(`<span class="ve-f">Cobrar ${C.pesos(k.saldo)}</span>`);
    if (k.porEntregar) f.push(`<span class="ve-f">Recibir ${C.pesos(k.porEntregar)} de ${esc(k.vend)}</span>`);
    return f.length ? `<div class="ven-estado"><span class="ve-t">Falta:</span>${f.join("")}</div>`
      : `<div class="ven-estado completa"><svg aria-hidden="true" viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>Completada al 100 %</div>`;
  }
  function chipEnt(i) {
    const e = estEnt(i);
    const extra = e === "enviado" ? [i.transportadora, i.guia ? "guía " + i.guia : ""].filter(Boolean).join(" · ")
      : e === "entregado" ? [i.entrega_fecha ? dia(i.entrega_fecha) : "", i.entrega_por].filter(Boolean).join(" · ") : "";
    return `<span class="pt" aria-hidden="true"></span>${ENT[e]}${extra ? ` <small>${esc(extra)}</small>` : ""}${i.entrega_nota && e !== "pendiente" ? ` <small class="nt">«${esc(i.entrega_nota)}»</small>` : ""}`;
  }
  function bloqueEntrega(p, k) {
    const e = k.ent, enviados = p.items.filter(i => estEnt(i) === "enviado" && i.transportadora);
    const badge = !e.faltan ? `<span class="badge ok">Entregado</span>`
      : `<span class="badge ${e.vieja ? "mal" : "pend"}">${e.n.entregado ? `Faltan ${e.faltan} de ${e.piezas}` : e.piezas === 1 ? ENT[estEnt(p.items[0])] : `${e.faltan} por entregar`}</span>`;
    const wa = enviados.length && p.celular ? `<a class="btn-min wa" target="_blank" rel="noopener" href="https://wa.me/${waNum(p.celular)}?text=${encodeURIComponent(msgGuia(p, enviados))}">Enviar guía por WhatsApp</a>` : "";
    return `<div class="pago entrega${e.vieja ? " vieja" : ""}"><span class="et">Entrega de las piezas</span>${badge}
      ${e.faltan && e.dias ? `<small class="${e.vieja ? "rojo" : ""}">Hace ${e.dias} ${e.dias === 1 ? "día" : "días"} sin entregar</small>` : ""}
      ${p.items.length > 1 ? `<button type="button" class="btn-min" data-ent-todas="${p.id}">Marcar todas como…</button>` : ""}${wa}</div>`;
  }
  function msgGuia(p, enviados) {
    const grupos = new Map();
    enviados.forEach(i => { const c = i.transportadora + "|" + i.guia; if (!grupos.has(c)) grupos.set(c, { t: i.transportadora, g: i.guia, piezas: [] }); grupos.get(c).piezas.push(`${i.cant} × ${i.nombre}`); });
    const nom = String(p.nombre || "").trim().split(/\s+/)[0];
    return `Hola${nom && nom !== "Venta" ? " " + nom : ""} 🌷 Tu pedido de *JOHA* (${p.ref}) ya va en camino 💕\n\n` +
      [...grupos.values()].map(g => `📦 Transportadora: *${g.t}*${g.g ? `\n🔢 Número de guía: *${g.g}*` : ""}\n${g.piezas.map(x => "• " + x).join("\n")}`).join("\n\n") +
      `\n\nCualquier duda, escríbenos por aquí.\n\n🌹 *JOHA – Brilla con tu esencia.*`;
  }

  /* diálogo de entrega: una pieza o todas las de la venta */
  function dialogoEntrega(p, items) {
    const lv = vendedores(), base = items[0], est0 = items.length === 1 ? estEnt(base) : "";
    const d = document.createElement("dialog");
    d.className = "dlg ven-dlg";
    d.innerHTML = `<form method="dialog" novalidate><h2>${items.length === 1 ? "Entrega de la pieza" : "Entrega de todas las piezas"}</h2>
      <p class="sub">${items.length === 1 ? `${base.cant} × ${esc(base.nombre)}` : `${items.length} piezas de ${esc(p.ref)}`} · ${esc(p.nombre || "Sin nombre")}</p>
      <fieldset class="ent-est"><legend>Estado</legend>${Object.entries(ENT).map(([k, t]) => `<label class="chk"><input type="radio" name="ee" value="${k}"${k === (est0 || "entregado") ? " checked" : ""}> <span class="pt e-${k}"></span>${t}</label>`).join("")}</fieldset>
      <div class="ent-env">
        <div class="vn-fila">
          <div class="campo"><label for="ee-tr">Transportadora</label><input id="ee-tr" list="ee-trs" maxlength="40" value="${esc(items.length === 1 ? base.transportadora || "" : "")}" placeholder="Elige o escribe"><datalist id="ee-trs">${transportadoras().map(t => `<option value="${esc(t)}">`).join("")}</datalist></div>
          <div class="campo"><label for="ee-guia">Número de guía</label><input id="ee-guia" maxlength="40" value="${esc(items.length === 1 ? base.guia || "" : "")}" placeholder="Opcional"></div>
        </div>
      </div>
      <div class="ent-mas">
        <div class="vn-fila">
          <div class="campo"><label for="ee-fecha">Fecha</label><input id="ee-fecha" type="date" value="${esc(items.length === 1 && base.entrega_fecha ? String(base.entrega_fecha).slice(0, 10) : hoyLocal())}"></div>
          <div class="campo"><label for="ee-por">¿Quién?</label><select id="ee-por">${[...new Set([...lv, p.vendedor || ""])].filter(Boolean).map(n => `<option${norm(n) === norm((items.length === 1 && base.entrega_por) || p.vendedor || lv[0]) ? " selected" : ""}>${esc(n)}</option>`).join("")}</select></div>
        </div>
        <div class="campo"><label for="ee-nota">Nota (opcional)</label><input id="ee-nota" maxlength="140" value="${esc(items.length === 1 ? base.entrega_nota || "" : "")}" placeholder="Ej.: en el centro comercial, la recibió la hermana…"></div>
      </div>
      <p class="vn-error" id="ee-error" hidden></p>
      <div class="dlg-pie"><button type="button" class="btn-sec" id="ee-no">Cancelar</button><button type="submit" class="btn-pri" id="ee-ok">Guardar</button></div></form>`;
    document.body.appendChild(d);
    const sel = () => (d.querySelector('[name="ee"]:checked') || {}).value;
    const ver = () => { const e = sel(); d.querySelector(".ent-env").hidden = e !== "enviado"; d.querySelector(".ent-mas").hidden = e === "pendiente"; };
    d.querySelectorAll('[name="ee"]').forEach(r => r.addEventListener("change", ver)); ver();
    d.querySelector("#ee-no").addEventListener("click", () => d.close());
    d.addEventListener("close", () => d.remove());
    d.querySelector("#ee-ok").addEventListener("click", async ev => {
      ev.preventDefault();
      const e = sel(), tr = d.querySelector("#ee-tr").value.trim(), err = d.querySelector("#ee-error");
      if (e === "enviado" && !tr) { err.textContent = "Escribe la transportadora."; err.hidden = false; d.querySelector("#ee-tr").focus(); return; }
      d.close();
      await hacer({ accion: "entrega-pieza", id: p.id, items: items.map(i => i.iid), estado: e, transportadora: tr, guia: d.querySelector("#ee-guia").value.trim(),
        fecha: d.querySelector("#ee-fecha").value, por: d.querySelector("#ee-por").value, nota: d.querySelector("#ee-nota").value.trim() },
        items.length === 1 ? `Pieza: ${ENT[e].toLowerCase()}.` : `Todas las piezas: ${ENT[e].toLowerCase()}.`);
    });
    d.showModal();
  }

  /* beneficio de la clienta (programa «Soy cliente»): uno por compra */
  const Fid = () => window.JohaFid;
  function bloqueBeneficio(p, k) {
    if (!Fid() || !C.E.fid) return "";
    const f = C.E.fid, cl = Fid().clientaDe(p.celular);
    if (p.beneficio_id) {
      const b = f.beneficios.find(x => x.id === p.beneficio_id);
      return `<div class="ven-ben usado">✨ <span><b>${esc(b ? b.titulo : "Beneficio")}</b>${b ? " · " + esc(b.que) : ""}</span><b class="menos">− ${C.pesos(k.descuento)}</b>
        <button type="button" class="link" data-ben-quitar="${p.id}">Quitar</button></div>`;
    }
    if (!cl) return "";
    const bs = Fid().beneficiosDe(p.celular);
    const pide = p.beneficio_pedido && bs.find(b => b.id === p.beneficio_pedido);
    const wa = /^3\d{9}$/.test(cl.celular) ? `<a class="btn-min wa" href="${esc(Fid().waEstado(cl))}" target="_blank" rel="noopener">Enviar sellos por WhatsApp</a>` : "";
    if (!bs.length) return `<div class="ven-ben"><span class="fid-mini">✦ ${cl.sellos}/${f.reglas.sellosTarjeta} sellos${cl.estado === "activa" ? " · tiene cuenta" : ""}</span>${wa}</div>`;
    return `<div class="ven-ben${pide ? " pide" : ""}">✨ <span>${pide ? "<b>Pidió usar un beneficio en su cotización</b>" : `<b>${bs.length} ${bs.length === 1 ? "beneficio disponible" : "beneficios disponibles"}</b>`}</span>
      <select data-ben-sel="${p.id}" aria-label="Beneficio a usar">${bs.map(b => `<option value="${b.id}"${pide && pide.id === b.id ? " selected" : ""}>${esc(b.titulo)} · −${C.pesos(Fid().valor(b, k.bruto))}</option>`).join("")}</select>
      <button type="button" class="btn-min pri" data-ben-usar="${p.id}">Aplicar</button>${wa}</div>`;
  }

  function tarjeta(p, k, lv) {
    const P = C.pesos;
    const opts = [...new Set([...lv, k.vend])].map(n => `<option${norm(n) === norm(k.vend) ? " selected" : ""}>${esc(n)}</option>`).join("");
    const pct = k.total ? Math.min(100, Math.round(k.cobrado / k.total * 100)) : 100;
    return `<article class="venta${k.ent.vieja ? " vieja" : ""}" data-v="${p.id}">
      <header><div><b class="ref">${esc(p.ref)}</b> <span class="org">${p.origen === "manual" ? "Venta directa" : "Pedido de la página"}</span>
        <div class="dato">${esc(dia(fechaDe(p)))} · ${esc(p.nombre || "Sin nombre")}${p.celular ? ` · ${esc(p.celular)}` : ""}</div></div>
        ${esVend() || yo().rol === "lectura" ? `<span class="vend">Vendió <b>${esc(k.vend)}</b></span>` : `<label class="vend">Vendió <select data-vendedor="${p.id}">${opts}</select></label>`}</header>
      ${estadoVenta(k)}
      <ul class="ven-items">${p.items.map(i => `<li><span class="n">${i.cant} × ${esc(i.nombre)}</span>
        <button type="button" class="ven-precio" data-vp="${p.id}" data-slug="${esc(i.slug)}" data-nom="${esc(i.nombre)}" data-val="${i.precio || 0}" title="Cambiar el valor vendido">${P(i.precio || 0)} c/u<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M4 20h4L19 9l-4-4L4 16v4z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg></button>
        <span class="st">${P((i.precio || 0) * i.cant)}</span>
        <button type="button" class="ent-chip e-${estEnt(i)}" data-ent="${p.id}" data-iid="${i.iid}" title="Cambiar la entrega de esta pieza">${chipEnt(i)}</button></li>`).join("")}</ul>
      ${bloqueBeneficio(p, k)}
      <div class="ven-tot">${k.descuento ? `<span>Subtotal ${P(k.bruto)}</span>` : ""}<span>Total <b>${P(k.total)}</b></span>${esVend() ? "" : `<span>Ganancia <b>${P(k.ganancia)}</b>${k.sinCosto ? ' <small title="Hay piezas sin costo registrado">*</small>' : ""}</span>`}</div>
      <div class="ven-pagos">
        ${bloqueEntrega(p, k)}
        <div class="pago"><span class="et">Pago del cliente</span>
          ${k.saldo ? `<span class="badge pend">Saldo ${P(k.saldo)}</span>` : `<span class="badge ok">Pagado</span>`}
          <span class="barra-pago" aria-hidden="true"><i style="width:${pct}%"></i></span><small>Pagó ${P(k.cobrado)} de ${P(k.total)}</small>
          ${k.saldo ? `<button type="button" class="btn-min" data-abono="${p.id}" data-tipo="cobro" data-sug="${k.saldo}">+ Abono</button>` : ""}</div>
        ${k.esTienda ? "" : `<div class="pago"><span class="et">${esc(k.vend)} → ${esc(tienda())}</span>
          ${k.porEntregar ? `<span class="badge pend">Por entregar ${P(k.porEntregar)}</span>` : k.cobrado ? `<span class="badge ok">Entregado</span>` : `<span class="badge">Nada cobrado aún</span>`}
          <small>Entregó ${P(k.entregado)} de ${P(k.cobrado)} cobrado</small>
          ${k.porEntregar ? `<button type="button" class="btn-min" data-abono="${p.id}" data-tipo="entrega" data-sug="${k.porEntregar}">+ Entrega</button>` : ""}</div>`}
      </div>
      ${(p.abonos || []).length ? `<details class="ven-hist"><summary>Historial de pagos (${p.abonos.length})</summary><ul>${p.abonos.map(a => `<li><span>${esc(dia(a.fecha))}</span><span>${a.tipo === "cobro" ? "Pago de la clienta" : `Entrega de ${esc(k.vend)}`}</span><b>${P(a.valor)}</b><span class="nota">${esc([a.medio, a.nota].filter(Boolean).join(" · "))}</span>
        ${yo().rol === "lectura" ? "<span></span>" : `<button type="button" class="x" data-borrar-abono="${a.id}" data-v="${p.id}" aria-label="Borrar este pago">×</button>`}</li>`).join("")}</ul></details>` : ""}
    </article>`;
  }

  /* ---------- acciones ---------- */
  async function hacer(cuerpo, ok) {
    if (S.ocupado) return;
    S.ocupado = true;
    try { await C.api("venta", cuerpo); C.toast(ok); await C.cargar(); }
    catch (e) { C.toast(e.message, true); if (e.red) C.cargar().catch(() => {}); }
    finally { S.ocupado = false; }
  }
  function pedirValor(titulo, sub, valor, nota) {
    return new Promise(res => {
      const d = document.createElement("dialog");
      d.className = "dlg ven-dlg";
      d.innerHTML = `<form method="dialog"><h2>${esc(titulo)}</h2><p class="sub">${esc(sub)}</p>
        <div class="campo"><label for="vv-val">Valor</label><input id="vv-val" type="text" ${JohaPesos.ATTR} value="${JohaPesos.fmt(valor || "")}" placeholder="0" required></div>
        ${nota ? `<div class="campo"><label for="vv-medio">Medio de pago</label><select id="vv-medio">${opMedios()}</select></div>
        <div class="campo"><label for="vv-nota">Nota (opcional)</label><input id="vv-nota" maxlength="140" placeholder="Ej.: comprobante 1234"></div>` : ""}
        <div class="dlg-pie"><button type="button" class="btn-sec" id="vv-no">Cancelar</button><button type="submit" class="btn-pri" value="ok">Guardar</button></div></form>`;
      document.body.appendChild(d);
      d.querySelector("#vv-no").addEventListener("click", () => d.close("no"));
      d.addEventListener("close", () => {
        const val = JohaPesos.leer(d.querySelector("#vv-val").value), n = nota ? d.querySelector("#vv-nota").value.trim() : "", m = nota ? d.querySelector("#vv-medio").value : "";
        d.remove();
        res(d.returnValue === "ok" && val != null ? { valor: Math.round(val), nota: n, medio: m } : null);
      });
      d.showModal();
      d.querySelector("#vv-val").select();
    });
  }

  function enlazar() {
    const v = C.vista;
    v.querySelector("#v-periodo").addEventListener("change", e => { S.periodo = e.target.value; C.E.pag.ventas = 1; pintar(); });
    v.querySelector("#v-vend").addEventListener("change", e => { S.vendedor = e.target.value; C.E.pag.ventas = 1; pintar(); });
    v.querySelectorAll("[data-vf]").forEach(b => b.addEventListener("click", () => { S.estado = b.dataset.vf; C.E.pag.ventas = 1; pintar(); }));
    const q = v.querySelector("#v-buscar");
    q.addEventListener("input", () => {
      S.q = q.value; C.E.pag.ventas = 1; clearTimeout(pintar.t);
      pintar.t = setTimeout(() => { pintar(); const n = C.vista.querySelector("#v-buscar"); n.focus(); n.setSelectionRange(n.value.length, n.value.length); }, 250);
    });
    const bn = v.querySelector("#v-nueva"); if (bn) bn.addEventListener("click", nueva);
    v.querySelectorAll("[data-vendedor]").forEach(s => s.addEventListener("change", () => hacer({ accion: "vendedor", id: +s.dataset.vendedor, vendedor: s.value }, `Vendedor cambiado a ${s.value}.`)));
    v.querySelectorAll("[data-vp]").forEach(b => b.addEventListener("click", async () => {
      const r = await pedirValor("Valor vendido", `${b.dataset.nom} · precio por unidad`, +b.dataset.val);
      if (r && r.valor !== +b.dataset.val) hacer({ accion: "precio", id: +b.dataset.vp, slug: b.dataset.slug, precio: r.valor }, "Valor de la venta actualizado.");
    }));
    v.querySelectorAll("[data-abono]").forEach(b => b.addEventListener("click", async () => {
      const cobro = b.dataset.tipo === "cobro";
      const r = await pedirValor(cobro ? "Abono recibido" : "Entrega del vendedor", cobro ? `Falta por pagar ${C.pesos(+b.dataset.sug)}` : `Falta por entregar ${C.pesos(+b.dataset.sug)}`, +b.dataset.sug, true);
      if (r && r.valor > 0) hacer({ accion: "abono", id: +b.dataset.abono, tipo: b.dataset.tipo, valor: r.valor, nota: r.nota, medio: r.medio }, cobro ? "Abono registrado." : "Entrega registrada.");
    }));
    const venta = id => ventas().find(x => x.id === id);
    v.querySelectorAll("[data-ben-usar]").forEach(b => b.addEventListener("click", async () => {
      const id = +b.dataset.benUsar, sel = v.querySelector(`[data-ben-sel="${id}"]`);
      const p = ventas().find(x => x.id === id), k = p && calc(p);
      if (k && k.cobrado > 0 && !confirm("Esta venta ya tiene pagos registrados. Al aplicar el beneficio baja el total; revisa después los abonos. ¿Aplicarlo?")) return;
      b.disabled = true;
      try { const r = await Fid().usar(id, +sel.value); C.toast(`Beneficio aplicado: −${C.pesos(r.descuento)}.`); await Fid().cargar(); await C.cargar(); }
      catch (x) { C.toast(x.message, true); b.disabled = false; }
    }));
    v.querySelectorAll("[data-ben-quitar]").forEach(b => b.addEventListener("click", async () => {
      if (!confirm("¿Quitar el beneficio de esta venta? Vuelve a quedar disponible en su cuenta.")) return;
      try { await Fid().quitar(+b.dataset.benQuitar); C.toast("Beneficio quitado."); await Fid().cargar(); await C.cargar(); }
      catch (x) { C.toast(x.message, true); }
    }));
    v.querySelectorAll("[data-ent]").forEach(b => b.addEventListener("click", () => {
      const p = venta(+b.dataset.ent), i = p && p.items.find(x => x.iid === +b.dataset.iid);
      if (i) dialogoEntrega(p, [i]);
    }));
    v.querySelectorAll("[data-ent-todas]").forEach(b => b.addEventListener("click", () => {
      const p = venta(+b.dataset.entTodas);
      if (p) dialogoEntrega(p, p.items);
    }));
    v.querySelectorAll("[data-borrar-abono]").forEach(b => b.addEventListener("click", () => {
      if (confirm("¿Borrar este pago del historial?")) hacer({ accion: "abono-borrar", id: +b.dataset.v, abono: +b.dataset.borrarAbono }, "Pago borrado.");
    }));
  }

  /* ---------- registrar una venta hecha fuera de la página ---------- */
  function nueva(pref) {
    const E = C.E, lv = vendedores();
    // piezas: las publicadas y las que están en el inventario (también las inactivas, si hay existencias)
    const piezas = new Map();
    E.productos.forEach((p, slug) => piezas.set(slug, p.nombre));
    // piezas inactivas con existencias: el nombre con que se vendieron antes, o el código legible
    const vendidaComo = new Map(); E.datos.pedidos.forEach(x => x.items.forEach(i => { const ya = vendidaComo.get(i.slug); if (i.nombre && (!ya || (!/[A-ZÁÉÍÓÚÑ]/.test(ya) && /[A-ZÁÉÍÓÚÑ]/.test(i.nombre)))) vendidaComo.set(i.slug, i.nombre); }));
    const legible = slug => { const t = slug.replace(/-/g, " "); return t.charAt(0).toUpperCase() + t.slice(1); };
    E.inv.forEach((i, slug) => { if (!piezas.has(slug)) piezas.set(slug, vendidaComo.get(slug) || legible(slug)); });
    const porNombre = new Map([...piezas].map(([s, n]) => [norm(n), s]));
    /* disponible: con existencias en el inventario, o sin controlar y no marcada agotada;
       las retiradas del catálogo y las agotadas solo salen si se pide «Mostrar agotadas» */
    const retirada = slug => { const p = E.productos.get(slug); return !!(p && p.descontinuada) || ((E.datos && E.datos.retiradas) || []).includes(slug); };
    const stockDe = slug => { const i = E.inv.get(slug); return i ? i.stock : null; };
    const disponible = slug => { const st = stockDe(slug); if (st != null) return st > 0; const p = E.productos.get(slug); return !!p && !p.agotado && !retirada(slug); };
    const etiqueta = slug => { const st = stockDe(slug); return st == null ? (disponible(slug) ? "" : "Agotada") : st > 0 ? `Quedan ${st}` : "Agotada"; };
    const opciones = todas => [...piezas].filter(([slug]) => todas || disponible(slug))
      .sort((a, b) => a[1].localeCompare(b[1], "es"))
      .map(([slug, n]) => `<option value="${esc(n)}" label="${esc(etiqueta(slug))}">`).join("");
    const nDisp = [...piezas.keys()].filter(disponible).length, nAgot = piezas.size - nDisp;
    const d = document.createElement("dialog");
    d.className = "dlg ven-dlg ven-nueva";
    d.innerHTML = `<form method="dialog" novalidate><h2>Registrar venta</h2>
      <p class="sub">Para ventas por WhatsApp, en persona o por Instagram. Descuenta las existencias del inventario.</p>
      <datalist id="vn-piezas">${opciones(false)}</datalist>
      <div class="vn-fila vn-cli">
        <div class="campo"><label for="vn-nombre">Cliente <small>(opcional)</small></label><input id="vn-nombre" maxlength="80" autocomplete="off" placeholder="Escribe el nombre…" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="vn-sug"></div>
        <div class="campo"><label for="vn-cel">Celular <small>(opcional)</small></label><input id="vn-cel" inputmode="tel" maxlength="20" autocomplete="off" placeholder="…o el celular" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="vn-sug"></div>
        <ul class="vn-sug" id="vn-sug" role="listbox" aria-label="Clientes que coinciden" hidden></ul>
      </div>
      <div class="vn-ficha" id="vn-ficha" aria-live="polite" hidden></div>
      <div class="campo vn-ben" id="vn-ben-box" hidden><label for="vn-ben">Beneficio a usar (uno por compra)</label><select id="vn-ben"></select></div>
      <div class="vn-items" id="vn-items"></div>
      <p class="vn-lista">${nDisp} ${nDisp === 1 ? "pieza disponible" : "piezas disponibles"}${nAgot ? `<label class="chk"><input type="checkbox" id="vn-agotadas"> Mostrar también las ${nAgot} agotadas</label>` : ""}</p>
      <button type="button" class="btn-min" id="vn-mas">+ Otra pieza</button>
      <p class="vn-total">Total: <b id="vn-total">$0</b></p>
      <fieldset class="vn-pago"><legend>¿Cuánto se pagó?</legend>
        <label class="chk"><input type="radio" name="vn-pago" value="todo" checked> Todo</label>
        <label class="chk"><input type="radio" name="vn-pago" value="parcial"> Un abono de <input id="vn-abono" type="text" ${JohaPesos.ATTR} placeholder="0" class="corto"></label>
        <label class="chk"><input type="radio" name="vn-pago" value="nada"> Nada todavía</label>
        <div class="campo" id="vn-medio-c"><label for="vn-medio">Medio de pago</label><select id="vn-medio">${opMedios()}</select></div>
      </fieldset>
      <div class="campo"><label for="vn-ent">Entrega de las piezas</label><select id="vn-ent"><option value="pendiente">Pendiente</option><option value="lista">Lista para entregar</option><option value="entregado">Entregadas en el momento</option></select></div>
      <div class="vn-fila">
        <div class="campo"><label for="vn-vend">Vendió</label><select id="vn-vend"${esVend() ? " disabled" : ""}>${(esVend() ? [yo().vendedor] : lv).map(n => `<option>${esc(n)}</option>`).join("")}</select></div>
        <div class="campo"><label for="vn-fecha">Fecha</label><input id="vn-fecha" type="date" value="${new Date(Date.now() - 5 * 3600000).toISOString().slice(0, 10)}"></div>
      </div>
      <label class="chk" id="vn-entrego-l" hidden><input type="checkbox" id="vn-entrego"> El vendedor ya entregó el dinero a ${esc(lv[0])}</label>
      <p class="vn-error" id="vn-error" hidden></p>
      <div class="dlg-pie"><button type="button" class="btn-sec" id="vn-no">Cancelar</button><button type="submit" class="btn-pri" value="ok" id="vn-ok">Registrar venta</button></div></form>`;
    document.body.appendChild(d);
    const cont = d.querySelector("#vn-items");
    const fila = () => {
      const f = document.createElement("div");
      f.className = "vn-item";
      f.innerHTML = `<input class="vn-p" list="vn-piezas" placeholder="Escribe el nombre de la pieza" aria-label="Pieza">
        <input class="vn-c" type="number" min="1" value="1" inputmode="numeric" aria-label="Cantidad">
        <input class="vn-v" type="text" ${JohaPesos.ATTR} placeholder="Precio c/u" aria-label="Precio por unidad">
        <button type="button" class="x" aria-label="Quitar pieza">×</button>
        <p class="vn-aviso" hidden></p>`;
      const p = f.querySelector(".vn-p"), val = f.querySelector(".vn-v"), cant = f.querySelector(".vn-c"), aviso = f.querySelector(".vn-aviso");
      // aviso (no bloquea): la pieza está agotada o se venden más de las que hay
      const revisar = () => {
        const slug = f.dataset.slug, st = slug ? stockDe(slug) : null, c = Math.max(1, +cant.value || 1);
        const txt = !slug ? "" : st != null && st < c ? (st <= 0 ? "Esta pieza está en 0 en el inventario. Si llegaron más, registra primero la compra en Inventario."
          : `Solo hay ${st} en el inventario: quedará en 0.`) : st == null && !disponible(slug) ? "Esta pieza está marcada como agotada." : "";
        aviso.textContent = txt; aviso.hidden = !txt;
      };
      cant.addEventListener("input", revisar);
      p.addEventListener("change", () => {
        const slug = porNombre.get(norm(p.value));
        f.dataset.slug = slug || "";
        p.classList.toggle("mal", !slug && !!p.value);
        const inv = slug && E.inv.get(slug);
        if (inv && inv.precio && !val.value) val.value = JohaPesos.fmt(inv.precio);
        revisar();
        total();
      });
      f.querySelectorAll("input").forEach(i => i.addEventListener("input", total));
      f.querySelector(".x").addEventListener("click", () => { if (cont.children.length > 1) { f.remove(); total(); } });
      cont.appendChild(f);
    };
    const items = () => [...cont.children].map(f => ({ slug: f.dataset.slug || "", nombre: f.querySelector(".vn-p").value.trim(), cant: Math.max(1, +f.querySelector(".vn-c").value || 1), precio: JohaPesos.leer(f.querySelector(".vn-v").value) || 0 }));
    // beneficios disponibles del celular escrito
    let bensCel = [];
    const benSel = () => bensCel.find(b => String(b.id) === d.querySelector("#vn-ben").value);
    const total = () => {
      const bruto = items().reduce((s, i) => s + i.cant * i.precio, 0), b = benSel(), menos = b && Fid() ? Fid().valor(b, bruto) : 0;
      d.querySelector("#vn-total").innerHTML = menos ? `${C.pesos(bruto - menos)} <small>(${C.pesos(bruto)} − beneficio ${C.pesos(menos)})</small>` : C.pesos(bruto);
      return bruto - menos;
    };
    const verBens = () => {
      bensCel = Fid() && C.E.fid ? Fid().beneficiosDe(d.querySelector("#vn-cel").value) : [];
      const cl = Fid() && C.E.fid ? Fid().clientaDe(d.querySelector("#vn-cel").value) : null;
      d.querySelector("#vn-ben").innerHTML = `<option value="">No usar ahora</option>` + bensCel.map(b => `<option value="${b.id}">${esc(b.titulo)} · ${esc(b.que)}</option>`).join("");
      d.querySelector("#vn-ben-box").hidden = !bensCel.length;
      if (cl && !d.querySelector("#vn-nombre").value) d.querySelector("#vn-nombre").value = [cl.nombre, cl.apellidos].filter(Boolean).join(" ");
      total();
      if (typeof verFicha === "function") verFicha();
    };
    /* ---------- clientes: sugerencias por nombre o celular y ficha rápida ---------- */
    const cel10 = v => { let x = String(v || "").replace(/\D/g, ""); if (x.length > 10 && x.startsWith("57")) x = x.slice(2); return x.slice(-10); };
    const fmtCel = c => c.length === 10 ? `${c.slice(0, 3)} ${c.slice(3, 6)} ${c.slice(6)}` : c;
    const dir = (() => {
      const m = new Map();
      const add = (cel, nombre, ciudad, cl) => {
        cel = cel10(cel); if (cel.length < 7) return;
        const x = m.get(cel) || { cel, nombre: "", ciudad: "", n: 0 };
        if (nombre && (!x.nombre || cl)) x.nombre = String(nombre).trim();
        if (ciudad && !x.ciudad) x.ciudad = ciudad;
        if (cl) x.cl = cl; else x.n++;
        m.set(cel, x);
      };
      ((C.E.fid && C.E.fid.clientas) || []).forEach(c => add(c.celular, [c.nombre, c.apellidos].filter(Boolean).join(" "), c.ciudad, c));
      C.E.datos.pedidos.forEach(p => add(p.celular, p.nombre, p.ciudad));
      return [...m.values()].filter(x => x.nombre || x.cl);
    })();
    const ventasDe = cel => ventas().filter(p => cel10(p.celular) === cel).map(p => ({ p, k: calc(p) })).sort((a, b) => fechaDe(b.p).localeCompare(fechaDe(a.p)));
    const inNom = d.querySelector("#vn-nombre"), inCel = d.querySelector("#vn-cel"), sug = d.querySelector("#vn-sug"), ficha = d.querySelector("#vn-ficha");
    let opcionesCli = [], activa = -1, campoAc = null;
    const buscarCli = (q, porCel) => {
      const dig = q.replace(/\D/g, ""), t = norm(q).split(" ").filter(Boolean);
      if (porCel ? dig.length < 3 : !t.length || q.trim().length < 2) return [];
      return dir.map(x => {
        let pts = 0;
        if (porCel) { const i = x.cel.indexOf(dig); if (i < 0) return null; pts = i === 0 ? 3 : 1; }
        else { const nn = norm(x.nombre), pal = nn.split(" "); if (!t.every(w => nn.includes(w))) return null; pts = t.every(w => pal.some(p => p.startsWith(w))) ? 3 : 1; if (nn.startsWith(t[0])) pts++; }
        return { x, pts: pts + (x.cl ? 1 : 0) + Math.min(2, x.n / 3) };
      }).filter(Boolean).sort((a, b) => b.pts - a.pts || a.x.nombre.localeCompare(b.x.nombre, "es")).slice(0, 6).map(y => y.x);
    };
    const cerrarSug = () => { sug.hidden = true; activa = -1; [inNom, inCel].forEach(i => { i.setAttribute("aria-expanded", "false"); i.removeAttribute("aria-activedescendant"); }); };
    const pintarSug = () => {
      if (!opcionesCli.length) return cerrarSug();
      sug.innerHTML = opcionesCli.map((x, i) => {
        const deuda = ventasDe(x.cel).reduce((s, v) => s + v.k.saldo, 0);
        return `<li role="option" id="vn-op-${i}" data-i="${i}" aria-selected="${i === activa}"><b>${esc(x.nombre || "Sin nombre")}</b><span>${esc(fmtCel(x.cel))}${x.ciudad ? " · " + esc(x.ciudad) : ""}</span>${x.cl ? `<small>${x.cl.sellos || 0}/${(C.E.fid && C.E.fid.reglas && C.E.fid.reglas.sellosTarjeta) || 5} sellos</small>` : ""}${deuda ? `<small class="debe">debe ${C.pesos(deuda)}</small>` : ""}</li>`;
      }).join("");
      sug.classList.toggle("bajo-cel", campoAc === inCel);
      sug.hidden = false;
      campoAc.setAttribute("aria-expanded", "true");
      if (activa >= 0) campoAc.setAttribute("aria-activedescendant", "vn-op-" + activa); else campoAc.removeAttribute("aria-activedescendant");
    };
    const elegirCli = x => {
      inNom.value = x.nombre; inCel.value = x.cel;
      cerrarSug(); verBens(); verFicha();
      const p = cont.querySelector(".vn-p"); if (p && !p.value) p.focus();
    };
    const alEscribir = (input, porCel) => () => { campoAc = input; opcionesCli = buscarCli(input.value, porCel); activa = -1; pintarSug(); };
    const teclas = e => {
      if (sug.hidden) return;
      if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); const n = opcionesCli.length; activa = e.key === "ArrowDown" ? (activa + 1) % n : (activa - 1 + n) % n; pintarSug(); }
      else if (e.key === "Enter" && activa >= 0) { e.preventDefault(); elegirCli(opcionesCli[activa]); }
      else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); cerrarSug(); }
    };
    inNom.addEventListener("input", alEscribir(inNom, false));
    inCel.addEventListener("input", alEscribir(inCel, true));
    [inNom, inCel].forEach(i => { i.addEventListener("keydown", teclas); i.addEventListener("blur", () => setTimeout(cerrarSug, 120)); });
    sug.addEventListener("mousedown", e => { const li = e.target.closest("li[data-i]"); if (li) { e.preventDefault(); elegirCli(opcionesCli[+li.dataset.i]); } });
    // si se escribe el nombre exacto de un único cliente, o su celular completo, se completa el otro dato
    inNom.addEventListener("change", () => { const n = norm(inNom.value); const hits = dir.filter(x => norm(x.nombre) === n); if (hits.length === 1 && !cel10(inCel.value)) { inCel.value = hits[0].cel; verBens(); } verFicha(); });
    inCel.addEventListener("input", () => { const c = cel10(inCel.value); if (c.length === 10) { const x = dir.find(y => y.cel === c); if (x && !inNom.value.trim()) inNom.value = x.nombre; } verFicha(); });
    function verFicha() {
      const cel = cel10(inCel.value);
      if (cel.length !== 10) { ficha.hidden = true; return; }
      const x = dir.find(y => y.cel === cel), vs = ventasDe(cel);
      if (!x && !vs.length) { ficha.hidden = !inNom.value.trim(); ficha.innerHTML = `<p class="vf-nuevo">Cliente nuevo: queda guardado en <b>Clientes</b> y empieza a sumar sellos.</p>`; return; }
      const R = (C.E.fid && C.E.fid.reglas) || { sellosTarjeta: 5, selloMinimo: 40000 }, cl = x && x.cl;
      const saldo = vs.reduce((s, v) => s + v.k.saldo, 0), sinEnt = vs.reduce((s, v) => s + v.k.ent.faltan, 0);
      const sellos = cl ? Math.min(cl.sellos || 0, R.sellosTarjeta) : 0;
      ficha.innerHTML = `
        <div class="vf-fila">
          ${cl ? `<span class="vf-sellos" title="${sellos} de ${R.sellosTarjeta} sellos">${Array.from({ length: R.sellosTarjeta }, (_, i) => `<i class="${i < sellos ? "si" : ""}"></i>`).join("")}<b>${sellos}/${R.sellosTarjeta}</b> sellos</span>` : `<span class="vf-gris">Aún sin sellos</span>`}
          ${bensCel.length ? `<span class="vf-ben">${bensCel.length === 1 ? "1 beneficio disponible" : `${bensCel.length} beneficios disponibles`} ↓</span>` : ""}
          ${saldo ? `<span class="vf-debe">Debe ${C.pesos(saldo)}</span>` : ""}${sinEnt ? `<span class="vf-debe">${sinEnt} ${sinEnt === 1 ? "pieza" : "piezas"} sin entregar</span>` : ""}
          ${!saldo && !sinEnt && vs.length ? `<span class="vf-ok">Al día</span>` : ""}
        </div>
        ${vs.length ? `<ul class="vf-compras">${vs.slice(0, 3).map(v => `<li><span>${esc(dia(fechaDe(v.p)))}</span><span class="vf-pz">${esc(v.p.items.map(i => (i.cant > 1 ? i.cant + "× " : "") + i.nombre).join(", "))}</span><b>${C.pesos(v.k.total)}</b></li>`).join("")}</ul>
          ${vs.length > 3 ? `<small class="vf-mas">${vs.length} compras en total</small>` : ""}` : `<p class="vf-gris">Sin compras registradas todavía.</p>`}`;
      ficha.hidden = false;
    }
    inCel.addEventListener("input", verBens);
    d.querySelector("#vn-ben").addEventListener("change", total);
    fila();
    d.querySelector("#vn-mas").addEventListener("click", fila);
    const chkAg = d.querySelector("#vn-agotadas");
    if (chkAg) chkAg.addEventListener("change", () => { d.querySelector("#vn-piezas").innerHTML = opciones(chkAg.checked); });
    const medioC = d.querySelector("#vn-medio-c");
    d.querySelectorAll('[name="vn-pago"]').forEach(r => r.addEventListener("change", () => { medioC.hidden = r.value === "nada" && r.checked; }));
    const vend = d.querySelector("#vn-vend");
    const entregoL = d.querySelector("#vn-entrego-l");
    vend.addEventListener("change", () => { entregoL.hidden = norm(vend.value) === norm(lv[0]); });
    d.querySelector("#vn-no").addEventListener("click", () => d.close("no"));
    d.querySelector("#vn-ok").addEventListener("click", async e => {
      e.preventDefault();
      const it = items().filter(i => i.nombre);
      const err = d.querySelector("#vn-error");
      const malas = it.filter(i => !i.slug);
      if (!it.length || malas.length) { err.textContent = !it.length ? "Agrega al menos una pieza." : `No encuentro «${malas[0].nombre}»: elígela de la lista que aparece al escribir.`; err.hidden = false; return; }
      const t = total(), modo = (d.querySelector('[name="vn-pago"]:checked') || {}).value;
      const cobro = modo === "todo" ? t : modo === "parcial" ? Math.min(t, JohaPesos.leer(d.querySelector("#vn-abono").value) || 0) : 0;
      const entrega = !entregoL.hidden && d.querySelector("#vn-entrego").checked ? cobro : 0;
      const btn = d.querySelector("#vn-ok"); btn.disabled = true; btn.textContent = "Registrando…";
      try {
        const r = await C.api("venta", { accion: "nueva", vendedor: vend.value, fecha: d.querySelector("#vn-fecha").value, nombre: d.querySelector("#vn-nombre").value, celular: d.querySelector("#vn-cel").value, items: it, cobro, entrega, medio: d.querySelector("#vn-medio").value, estadoEntrega: d.querySelector("#vn-ent").value, beneficio: benSel() ? benSel().id : null });
        d.close("ok"); d.remove();
        C.toast(r.aviso ? r.aviso : `Venta ${r.ref || ""} registrada. Inventario actualizado.`, !!r.aviso);
        if (Fid()) Fid().cargar();
        S.periodo = d.querySelector("#vn-fecha").value.slice(0, 7) || S.periodo;
        await C.cargar();
      } catch (x) { err.textContent = x.message; err.hidden = false; btn.disabled = false; btn.textContent = "Registrar venta"; }
    });
    d.addEventListener("close", () => { if (d.isConnected) d.remove(); });
    d.showModal();
    // abierta desde la ficha de un cliente: nombre y celular ya puestos
    if (pref && (pref.nombre || pref.celular)) {
      inNom.value = pref.nombre || ""; inCel.value = pref.celular || "";
      verBens(); verFicha();
      const pz = cont.querySelector(".vn-p"); if (pz) pz.focus();
    }
  }

  window.JohaVentas = {
    // «Registrar venta» desde otra pestaña (por ejemplo, la ficha de un cliente)
    nuevaPara(pref) {
      const tab = document.querySelector('#tabs [data-v="ventas"]');
      if (tab) tab.click();
      setTimeout(() => { if (C) nueva(pref); }, 60);
    },
    vista(ctx) {
      C = ctx; pintar();
      // sellos y beneficios de las clientas (se cargan una vez y se refrescan al usarlos)
      if (window.JohaFid && !C.E.fid) window.JohaFid.cargar(ctx).then(() => { if (C.E.vista === "ventas") pintar(); }).catch(() => {});
    }
  };
})();
