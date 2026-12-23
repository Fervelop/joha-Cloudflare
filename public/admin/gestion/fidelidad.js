/* Clientas y beneficios (Gestión JOHA): cuentas de «Soy cliente» por activar, contraseñas por recuperar,
   menciones en redes por revisar, sellos y beneficios de cada clienta.
   También expone ayudas para Ventas (beneficios de un celular, valor del descuento, mensaje de estado). */
(function () {
  "use strict";
  const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const norm = s => String(s == null ? "" : s).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
  const cel10 = v => { let d = String(v || "").replace(/\D/g, ""); if (d.length === 12 && d.startsWith("57")) d = d.slice(2); return /^\d{7,10}$/.test(d) ? d : ""; };
  const waNum = c => { const d = cel10(c); return d.length === 10 && d[0] === "3" ? "57" + d : d; };
  const dia = f => { const d = new Date(f); return isNaN(d) ? "" : d.toLocaleDateString("es-CO", { day: "numeric", month: "short", year: "numeric" }); };
  const nomCompleto = c => [c && c.nombre, c && c.apellidos].filter(Boolean).join(" ").trim();
  const diasPara = f => Math.ceil((Date.parse(f) - Date.now()) / 86400000);
  let C = null;
  const S = { q: "", filtro: "todas", cargando: false, error: "" };

  /* ---------- datos ---------- */
  async function cargar(ctx) {
    C = ctx || C;
    S.cargando = true;
    try { C.E.fid = await C.api("fidelidad"); S.error = ""; }
    catch (e) { S.error = e.message; }
    S.cargando = false;
    const n = C.E.fid ? C.E.fid.solicitudes.length + C.E.fid.menciones.filter(m => m.estado === "revisar").length : 0;
    const b = document.getElementById("n-fid");
    if (b) { b.textContent = n; b.hidden = !n; }
    return C.E.fid;
  }
  const F = () => (C && C.E.fid) || null;
  const clientaDe = celular => { const f = F(), c = cel10(celular); return f && c ? f.clientas.find(x => x.celular === c) : null; };
  const beneficiosDe = celular => { const c = clientaDe(celular), f = F(); return c ? f.beneficios.filter(b => b.clienta_id === c.id && b.estado === "disponible" && diasPara(b.vence) > 0) : []; };
  function valor(b, total) {
    const R = (F() && F().reglas) || {};
    total = Math.max(0, Math.round(total || 0));
    if (!b || !total) return 0;
    if (b.tipo === "sellos") { const s = R.sellos, g = total > s.grande; return Math.min(Math.round(total * (g ? s.pctGrande : s.pct) / 100), g ? s.topeGrande : s.tope, total); }
    if (b.valor > 0) return Math.min(b.valor, total);
    return Math.min(Math.round(total * (b.pct || 0) / 100), total);
  }
  // mensaje para la clienta: sellos, beneficios y código (lo envía JOHA desde su WhatsApp)
  function mensajeEstado(c) {
    const f = F(), R = f.reglas, bs = f.beneficios.filter(b => b.clienta_id === c.id && b.estado === "disponible");
    const sellos = "✦".repeat(c.sellos) + "○".repeat(Math.max(0, R.sellosTarjeta - c.sellos));
    const nombre = String(c.nombre || "").split(/\s+/)[0];
    return `Hola${nombre ? " " + nombre : ""} ✨ Gracias por ser parte de *JOHA* 💕\n\n` +
      `🌟 *Tu tarjeta de sellos:* ${sellos} (${c.sellos} de ${R.sellosTarjeta})\n` +
      (bs.length ? `🎁 *Tus beneficios:*\n${bs.map(b => `• ${b.titulo}: ${b.que} (vence el ${dia(b.vence)})`).join("\n")}\n` : "") +
      `💌 *Tu código para recomendar:* ${c.codigo} (quien lo use tiene ${R.referidaNueva} % y tú ${R.referidora} % cuando compre)\n\n` +
      `Mira todo en «Soy cliente»: ${location.origin}/cliente/\n\n🌹 *JOHA – Brilla con tu esencia.*`;
  }
  const waEstado = c => `https://wa.me/${waNum(c.celular)}?text=${encodeURIComponent(mensajeEstado(c))}`;

  /* ---------- acciones ---------- */
  async function accion(cuerpo, ok) {
    try {
      const r = await C.api("fidelidad", cuerpo);
      if (ok) C.toast(ok);
      await cargar(); if (C.E.vista === "clientas") pintar();
      return r;
    } catch (e) { C.toast(e.message, true); return null; }
  }
  async function enviarEnlace(id) {
    // la ventana se abre antes de esperar al servidor (los navegadores bloquean las ventanas abiertas después)
    const w = window.open("about:blank", "_blank");
    try {
      const r = await C.api("fidelidad", { accion: "enlace", id });
      const nombre = String(r.nombre || "").split(/\s+/)[0];
      const msg = r.tipo === "activar"
        ? `Hola${nombre ? " " + nombre : ""} 🌷 Soy JOHA. Para activar tu cuenta en «Soy cliente» y ver tus sellos y beneficios, crea tu contraseña aquí:\n${r.url}\n\nEl enlace sirve una sola vez y vence en 48 horas. No lo compartas con nadie 💕`
        : `Hola${nombre ? " " + nombre : ""} 🌷 Soy JOHA. Para crear una contraseña nueva en «Soy cliente» entra aquí:\n${r.url}\n\nEl enlace sirve una sola vez y vence en 48 horas. Si no pediste este cambio, avísanos 💕`;
      const url = `https://wa.me/${waNum(r.celular)}?text=${encodeURIComponent(msg)}`;
      if (w) w.location.href = url; else location.href = url;
      C.toast("Enlace creado. Envíalo en el WhatsApp que se abrió.");
      await cargar(); if (C.E.vista === "clientas") pintar();
    } catch (e) { if (w) w.close(); C.toast(e.message, true); }
  }
  async function verCaptura(id) {
    const r = await accion({ accion: "captura", id });
    if (!r || !r.captura || !/^data:image\/(webp|jpeg|png);base64,/.test(r.captura)) return C.toast("Esta mención no tiene captura.", true);
    const d = document.createElement("dialog");
    d.className = "dlg fid-cap";
    d.innerHTML = `<img alt="Captura enviada por el cliente"><form method="dialog"><button class="btn-pri">Cerrar</button></form>`;
    d.querySelector("img").src = r.captura;
    document.body.appendChild(d);
    d.addEventListener("close", () => d.remove());
    d.showModal();
  }
  function revisar(m, aprobar) {
    const nota = aprobar ? "" : prompt("¿Por qué no se aprueba? (lo verá en su cuenta)", "La publicación no muestra la pieza de JOHA.");
    if (nota === null) return;
    accion({ accion: "mencion", id: m.id, aprobar, nota }, aprobar ? "Aprobada: el beneficio ya está en su cuenta." : "Mención rechazada.");
  }
  function editar(c) {
    const d = document.createElement("dialog");
    d.className = "dlg ven-dlg";
    d.innerHTML = `<form method="dialog" novalidate><h2>Datos de cliente</h2><p class="sub">${esc(c.celular)} · código ${esc(c.codigo)}</p>
      <div class="vn-fila"><div class="campo"><label for="fc-n">Nombres</label><input id="fc-n" maxlength="60" value="${esc(c.nombre)}"></div>
        <div class="campo"><label for="fc-a">Apellidos</label><input id="fc-a" maxlength="60" value="${esc(c.apellidos || "")}"></div></div>
      <div class="campo"><label for="fc-c">Ciudad</label><input id="fc-c" maxlength="60" value="${esc(c.ciudad)}"></div>
      <div class="campo"><label for="fc-i">Instagram</label><input id="fc-i" maxlength="40" value="${esc(c.instagram)}"></div>
      <div class="campo"><label for="fc-e">Cuenta</label><select id="fc-e">${[["sin_cuenta", "Sin cuenta"], ["pendiente", "Por activar"], ["activa", "Activa"], ["bloqueada", "Bloqueada (no puede entrar)"]].map(([v, t]) => `<option value="${v}"${v === c.estado ? " selected" : ""}>${t}</option>`).join("")}</select></div>
      <div class="dlg-pie"><button type="button" class="btn-sec" id="fc-no">Cancelar</button><button type="submit" class="btn-pri" id="fc-ok">Guardar</button></div></form>`;
    document.body.appendChild(d);
    d.querySelector("#fc-no").addEventListener("click", () => d.close());
    d.addEventListener("close", () => d.remove());
    d.querySelector("#fc-ok").addEventListener("click", e => {
      e.preventDefault();
      accion({ accion: "clienta", id: c.id, nombre: d.querySelector("#fc-n").value, apellidos: d.querySelector("#fc-a").value, ciudad: d.querySelector("#fc-c").value, instagram: d.querySelector("#fc-i").value, estado: d.querySelector("#fc-e").value }, "Datos guardados.");
      d.close();
    });
    d.showModal();
  }

  /* ---------- vista ---------- */
  const EST = { sin_cuenta: ["Sin cuenta", ""], pendiente: ["Por activar", "pend"], activa: ["Cuenta activa", "ok"], bloqueada: ["Bloqueada", "mal"] };
  function pintar() {
    const v = C.vista, f = F();
    const cab = `<div class="cab"><div><h1>Clientes y beneficios</h1><p>Cuentas de «Soy cliente», sellos, beneficios y menciones en redes. Los sellos y las recomendaciones se calculan solos con las ventas pagadas.</p></div>
      <button type="button" class="btn-sec" id="f-recargar">Actualizar</button></div>`;
    if (!f) { v.innerHTML = cab + `<p class="vacio">${S.error ? "No se pudo cargar: " + esc(S.error) : "Cargando…"}</p>`; return enlazar(); }
    const R = f.reglas, sol = f.solicitudes, men = f.menciones.filter(m => m.estado === "revisar");
    const porId = new Map(f.clientas.map(c => [c.id, c]));
    const disp = f.beneficios.filter(b => b.estado === "disponible");
    const pronto = disp.filter(b => diasPara(b.vence) <= 7);
    const usados = f.beneficios.filter(b => b.estado === "usado");
    const conCuenta = f.clientas.filter(c => c.estado === "activa").length;
    const q = norm(S.q);
    let lista = f.clientas.filter(c => (c.compras || c.estado !== "sin_cuenta") && (!q || norm([c.nombre, c.apellidos, c.celular, c.codigo, c.instagram, c.ciudad].join(" ")).includes(q)));
    if (S.filtro === "cuenta") lista = lista.filter(c => c.estado === "activa");
    if (S.filtro === "beneficios") lista = lista.filter(c => disp.some(b => b.clienta_id === c.id));
    if (S.filtro === "casi") lista = lista.filter(c => c.sellos >= R.sellosTarjeta - 1);
    if (S.filtro === "referidas") lista = lista.filter(c => c.referidas);
    lista.sort((a, b) => (b.compras - a.compras) || String(a.nombre).localeCompare(String(b.nombre), "es"));
    const pg = C.paginar("fid", lista);
    v.innerHTML = cab + `
      <div class="kpis ven-kpis">
        <div class="kpi"><span class="et">Clientes con cuenta</span><span class="val">${conCuenta}</span><small>${f.clientas.filter(c => c.compras).length} han comprado</small></div>
        <div class="kpi${pronto.length ? " aviso" : ""}"><span class="et">Beneficios vigentes</span><span class="val">${disp.length}</span><small>${pronto.length ? `${pronto.length} vencen en 7 días o menos` : "Ninguno por vencer esta semana"}</small></div>
        <div class="kpi"><span class="et">Beneficios usados</span><span class="val">${usados.length}</span><small>en ventas</small></div>
        <div class="kpi"><span class="et">Recomendaciones</span><span class="val">${f.clientas.filter(c => c.referida_por).length}</span><small>${f.beneficios.filter(b => b.tipo === "referidora").length} ya compraron</small></div>
      </div>
      ${sol.length ? `<section class="bloque fid-bloque"><h2>Cuentas por atender <span class="cuenta">${sol.length}</span></h2>
        <p class="ayuda">Envía el enlace por WhatsApp <b>al número registrado</b>: así solo quien tiene ese celular puede crear la contraseña.</p>
        <ul class="fid-lista">${sol.map(s => { const c = porId.get(s.clienta_id) || {}; return `<li><div><b>${esc(nomCompleto(c) || "—")}</b> · ${esc(c.celular || "")}${c.ciudad ? " · " + esc(c.ciudad) : ""}<br><small>${s.tipo === "activar" ? "Quiere activar su cuenta" : "Olvidó su contraseña"} · ${dia(s.creado)}${c.instagram ? " · @" + esc(c.instagram) : ""}</small></div>
          <div class="acc-fila"><button type="button" class="btn-min pri" data-enlace="${c.id}">Enviar enlace por WhatsApp</button><button type="button" class="btn-min" data-cerrar="${s.id}">Descartar</button></div></li>`; }).join("")}</ul></section>` : ""}
      ${men.length ? `<section class="bloque fid-bloque"><h2>Menciones por revisar <span class="cuenta">${men.length}</span></h2>
        <p class="ayuda">Compara con las notificaciones de Instagram. Publicación aprobada: ${C.pesos(R.post)} de saldo. Historia: ${R.historia} %. La captura se borra al revisar.</p>
        <ul class="fid-lista">${men.map(m => { const c = porId.get(m.clienta_id) || {}; return `<li><div><b>${m.tipo === "post" ? "Publicación" : "Historia"}</b> de <b>@${esc(m.usuario)}</b> · ${esc(nomCompleto(c))} (${esc(c.celular || "")})<br><small>${dia(m.creado)}${m.enlace ? ` · <a href="${esc(m.enlace)}" target="_blank" rel="noopener noreferrer">Abrir enlace</a>` : ""}</small></div>
          <div class="acc-fila">${m.con_captura ? `<button type="button" class="btn-min" data-captura="${m.id}">Ver captura</button>` : ""}<button type="button" class="btn-min pri" data-aprobar="${m.id}">Aprobar</button><button type="button" class="btn-min" data-rechazar="${m.id}">Rechazar</button></div></li>`; }).join("")}</ul></section>` : ""}
      <div class="barra">
        <div class="filtros" role="group" aria-label="Filtro">${[["todas", "Todos"], ["cuenta", "Con cuenta"], ["beneficios", "Con beneficios"], ["casi", `A 1 sello o menos`], ["referidas", "Recomendaron"]].map(([k, t]) => `<button type="button" class="chip" data-ff="${k}" aria-pressed="${S.filtro === k}">${t}</button>`).join("")}</div>
        <input class="buscar" id="f-q" type="search" placeholder="Buscar nombre, celular o código" value="${esc(S.q)}">
      </div>
      ${lista.length ? `<ul class="fid-clientas">${pg.items.map(c => {
        const bs = disp.filter(b => b.clienta_id === c.id), e = EST[c.estado] || EST.sin_cuenta;
        return `<li class="fid-c">
          <div class="fid-cab"><div><b>${esc(nomCompleto(c) || "Sin nombre")}</b> <span class="badge ${e[1]}">${e[0]}</span><br><small>${esc(c.celular)}${c.ciudad ? " · " + esc(c.ciudad) : ""}${c.instagram ? " · @" + esc(c.instagram) : ""}</small></div>
            <div class="fid-sellos" title="${c.sellos} de ${R.sellosTarjeta} sellos">${Array.from({ length: R.sellosTarjeta }, (_, i) => `<svg class="${i < c.sellos ? "on" : ""}" viewBox="2 -4 106 89" aria-hidden="true"><use href="#rosa"/></svg>`).join("")}<small>${c.sellos}/${R.sellosTarjeta}</small></div></div>
          <div class="fid-info"><span>${c.compras} ${c.compras === 1 ? "compra pagada" : "compras pagadas"}</span><span>Código <b>${esc(c.codigo)}</b></span>${c.referidas ? `<span>Recomendó a ${c.referidas}</span>` : ""}${c.referida_por && porId.get(c.referida_por) ? `<span>Recomendado por ${esc(nomCompleto(porId.get(c.referida_por)))}</span>` : ""}</div>
          ${bs.length ? `<ul class="fid-bens">${bs.map(b => `<li><b>${esc(b.titulo)}</b><span>${esc(b.que)}</span><small class="${diasPara(b.vence) <= 7 ? "rojo" : ""}">vence el ${dia(b.vence)}</small><button type="button" class="link" data-anular="${b.id}">Anular</button></li>`).join("")}</ul>` : ""}
          <div class="acc-fila">${/^3\d{9}$/.test(c.celular) ? `<a class="btn-min wa" href="${esc(waEstado(c))}" target="_blank" rel="noopener">Enviar estado por WhatsApp</a>` : ""}
            ${["pendiente", "activa"].includes(c.estado) ? `<button type="button" class="btn-min" data-enlace="${c.id}">${c.estado === "activa" ? "Enlace de nueva contraseña" : "Enviar enlace de activación"}</button>` : ""}
            <button type="button" class="btn-min" data-editar="${c.id}">Editar</button>
            ${((C.E.datos && C.E.datos.yo) || { rol: "admin" }).rol !== "lectura" ? `<button type="button" class="btn-min pri" data-vender="${c.id}">Registrar venta</button>` : ""}</div></li>`;
      }).join("")}</ul>${pg.nav}` : `<p class="vacio">${f.clientas.length ? "Ningún cliente coincide." : "Aún no hay clientas: aparecen solas con las ventas y con las cuentas de «Soy cliente»."}</p>`}
      <section class="bloque fid-reglas"><h2>Reglas del programa</h2><ul>
        <li>Sello: cada compra pagada desde ${C.pesos(R.selloMinimo)} (ya con descuento). Con ${R.sellosTarjeta}: ${R.sellos.pct} % (máx. ${C.pesos(R.sellos.tope)}); si la compra pasa de ${C.pesos(R.sellos.grande)}: ${R.sellos.pctGrande} % (máx. ${C.pesos(R.sellos.topeGrande)}).</li>
        <li>Recomendación: quien llega con un código tiene ${R.referidaNueva} %; quien lo recomendó, ${R.referidora} % cuando esa primera compra queda pagada.</li>
        <li>Redes: publicación ${C.pesos(R.post)} de saldo, historia ${R.historia} %. Un beneficio por compra; vencen a los ${R.diasVence} días.</li></ul></section>`;
    enlazar();
  }
  function enlazar() {
    const v = C.vista, f = F();
    const r = v.querySelector("#f-recargar"); if (r) r.addEventListener("click", async () => { await cargar(); pintar(); });
    if (!f) return;
    v.querySelectorAll("[data-enlace]").forEach(b => b.addEventListener("click", () => enviarEnlace(+b.dataset.enlace)));
    v.querySelectorAll("[data-cerrar]").forEach(b => b.addEventListener("click", () => { if (confirm("¿Descartar esta solicitud? No se enviará ningún enlace.")) accion({ accion: "solicitud-cerrar", id: +b.dataset.cerrar }); }));
    v.querySelectorAll("[data-captura]").forEach(b => b.addEventListener("click", () => verCaptura(+b.dataset.captura)));
    v.querySelectorAll("[data-aprobar]").forEach(b => b.addEventListener("click", () => revisar(f.menciones.find(m => m.id === +b.dataset.aprobar), true)));
    v.querySelectorAll("[data-rechazar]").forEach(b => b.addEventListener("click", () => revisar(f.menciones.find(m => m.id === +b.dataset.rechazar), false)));
    v.querySelectorAll("[data-anular]").forEach(b => b.addEventListener("click", () => { if (confirm("¿Anular este beneficio? Ya no se podrá usar.")) accion({ accion: "beneficio-anular", id: +b.dataset.anular }, "Beneficio anulado."); }));
    v.querySelectorAll("[data-vender]").forEach(b => b.addEventListener("click", () => {
      const c = f.clientas.find(x => x.id === +b.dataset.vender);
      if (c && window.JohaVentas) window.JohaVentas.nuevaPara({ nombre: nomCompleto(c), celular: c.celular });
    }));
    v.querySelectorAll("[data-editar]").forEach(b => b.addEventListener("click", () => editar(f.clientas.find(c => c.id === +b.dataset.editar))));
    v.querySelectorAll("[data-ff]").forEach(b => b.addEventListener("click", () => { S.filtro = b.dataset.ff; C.E.pag.fid = 1; pintar(); }));
    const q = v.querySelector("#f-q");
    q.addEventListener("input", () => { S.q = q.value; C.E.pag.fid = 1; clearTimeout(pintar.t); pintar.t = setTimeout(() => { pintar(); const n = C.vista.querySelector("#f-q"); n.focus(); n.setSelectionRange(n.value.length, n.value.length); }, 250); });
  }

  window.JohaFid = {
    async vista(ctx) { C = ctx; pintar(); await cargar(ctx); if (C.E.vista === "clientas") pintar(); },
    cargar, clientaDe, beneficiosDe, valor, waEstado, mensajeEstado,
    usar: (pedido, beneficio) => C.api("fidelidad", { accion: "usar", pedido, beneficio }),
    quitar: pedido => C.api("fidelidad", { accion: "quitar", pedido }),
    contexto: ctx => { C = C || ctx; }
  };
})();
