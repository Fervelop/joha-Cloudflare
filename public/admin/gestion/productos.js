/* Productos (Gestión JOHA): todas las piezas, activas e inactivas, en un solo lugar.
   - Interruptor Activo / Inactivo en cada pieza y edición rápida (nombre, tipo, para quién,
     material, portada, regalo) sin entrar al panel de contenido.
   - Filtros Todos / Activos / Inactivos, por tipo y búsqueda; paginación.
   - Los cambios se acumulan y «Guardar cambios» los publica juntos en UNA sola publicación. */
(function () {
  "use strict";
  const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const norm = s => String(s == null ? "" : s).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
  const PARA = [["mujer", "Mujer"], ["hombre", "Hombre"], ["unisex", "Unisex"]];
  const MAT = [["rodio", "Rodio"], ["plata", "Plata"], ["oro", "Baño en oro"]];
  const inactiva = f => f.inactivo === true || f.borrador === true;

  let C = null;
  const S = { estado: "nada", error: "", lista: [], cambios: new Map(), filtro: "todos", tipo: "", q: "", ocupado: false };
  // cambios: slug -> ficha nueva (copia completa)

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
  async function leer() {
    S.estado = "cargando"; S.error = ""; pintar();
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
    } catch (e) {
      S.estado = "error";
      S.error = e.status === 401 || e.status === 403 ? "Tu sesión venció: vuelve a entrar al panel." : e.message;
    }
    if (C.E.vista === "productos") pintar();
  }

  /* ---------- datos ---------- */
  const actual = x => S.cambios.get(x.slug) || x.ficha;
  function cambiar(slug, parche) {
    const x = S.lista.find(y => y.slug === slug);
    if (!x) return;
    const nueva = Object.assign({}, actual(x), parche);
    if (parche.inactivo === false) delete nueva.borrador;
    // si quedó igual a lo guardado, deja de ser un cambio
    const igual = JSON.stringify(Object.assign({}, nueva, { borrador: undefined })) === JSON.stringify(Object.assign({}, x.ficha, { borrador: undefined })) && inactiva(nueva) === inactiva(x.ficha);
    if (igual) S.cambios.delete(slug); else S.cambios.set(slug, nueva);
  }
  function filtradas() {
    const q = norm(S.q);
    return S.lista.filter(x => {
      const f = actual(x);
      if (S.filtro === "activos" && inactiva(f)) return false;
      if (S.filtro === "inactivos" && !inactiva(f)) return false;
      if (S.filtro === "sinprecio" && precioDe(x.slug)) return false;
      if (S.tipo && f.tipo !== S.tipo) return false;
      return !q || norm([f.nombre, C.E.tipos[f.tipo] || f.tipo].join(" ")).includes(q);
    });
  }

  // agotada por inventario: stock en 0 (lo decide Gestión, no la casilla de la ficha)
  const sinStock = slug => { const i = C.E.inv.get(slug); return !!i && Number(i.stock) <= 0; };
  const precioDe = slug => { const i = C.E.inv.get(slug); return i && i.precio > 0 ? i.precio : 0; };

  /* ---------- vista ---------- */
  const sw = (activo, slug) => `<button type="button" class="sw${activo ? " on" : ""}" role="switch" aria-checked="${activo}" data-act="${esc(slug)}" aria-label="Estado en la página">
      <span class="sw-pista" aria-hidden="true"><span class="sw-bola"></span></span><span class="sw-t">${activo ? "Activo" : "Inactivo"}</span></button>`;
  const opciones = (lista, valor) => lista.map(([v, t]) => `<option value="${esc(v)}"${v === valor ? " selected" : ""}>${esc(t)}</option>`).join("");

  function pintar() {
    const v = C.vista;
    const nAct = S.lista.filter(x => !inactiva(actual(x))).length, nIn = S.lista.length - nAct;
    const nSin = S.lista.filter(x => !precioDe(x.slug)).length;
    const lista = filtradas();
    const pg = C.paginar("prod", lista);
    const tipos = Object.entries(C.E.tipos);
    const cuerpo = S.estado === "error" ? `<p class="vacio">No se pudieron leer los productos: ${esc(S.error)} <button type="button" class="btn-min" id="p-recargar">Reintentar</button></p>`
      : S.estado !== "listo" ? `<p class="vacio">Cargando productos…</p>`
      : !lista.length ? `<p class="vacio">Ningún producto coincide con el filtro.</p>`
      : `<ul class="prod-lista">${pg.items.map(x => {
          const f = actual(x), act = !inactiva(f), cam = S.cambios.has(x.slug);
          const inv = C.E.inv.get(x.slug);
          const fotos = 1 + (Array.isArray(f.galeria) ? f.galeria.length : 0);
          return `<li class="prod${act ? "" : " off"}${cam ? " cambiado" : ""}" data-slug="${esc(x.slug)}">
            ${f.image ? `<img src="${esc(f.image)}" alt="" loading="lazy">` : `<span class="prod-sin"></span>`}
            <div class="prod-info"><b>${esc(f.nombre || x.slug)}</b>
              <small>${esc(C.E.tipos[f.tipo] || f.tipo || "Sin tipo")} · ${esc((PARA.find(p => p[0] === f.para) || ["", "Mujer"])[1])} · ${esc((MAT.find(m => m[0] === (f.material || "rodio")) || ["", "Rodio"])[1])}${fotos > 1 ? ` · ${fotos} fotos` : ""}${inv ? ` · stock ${inv.stock}` : ""}${f.destacado ? " · en portada" : ""}${sinStock(x.slug) ? " · agotado (stock 0)" : f.agotado ? " · agotado" : ""}${f.descontinuada ? " · no se vuelve a traer" : ""}</small>
              ${cam ? `<span class="prod-pend">Sin guardar</span>` : ""}</div>
            <div class="prod-acc"><button type="button" class="prod-precio${inv && inv.precio ? "" : " sin"}" data-precio="${esc(x.slug)}" title="Cambiar precio">${inv && inv.precio ? C.pesos(inv.precio) : "Poner precio"}<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M4 20h4L19 9l-4-4L4 16v4z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg></button>${sw(act, x.slug)}
              <button type="button" class="btn-min" data-editar="${esc(x.slug)}">Editar</button></div>
          </li>`; }).join("")}</ul>${pg.nav}`;
    v.innerHTML = `
      <div class="cab"><div><h1>Productos</h1><p>Todas tus piezas, activas e inactivas. Activa o desactiva con el interruptor y edita lo básico con «Editar»; luego pulsa «Guardar cambios» para publicar todo junto. El precio (botón con el valor) se guarda al instante.</p></div>
        <button type="button" class="btn-sec" id="p-recargar2">Actualizar</button></div>
      <div class="barra prod-barra">
        <div class="filtros" role="group" aria-label="Filtrar por estado">
          <button type="button" class="chip" data-pf="todos" aria-pressed="${S.filtro === "todos"}">Todos <span>${S.lista.length}</span></button>
          <button type="button" class="chip" data-pf="activos" aria-pressed="${S.filtro === "activos"}">Activos <span>${nAct}</span></button>
          <button type="button" class="chip" data-pf="inactivos" aria-pressed="${S.filtro === "inactivos"}">Inactivos <span>${nIn}</span></button>
          <button type="button" class="chip" data-pf="sinprecio" aria-pressed="${S.filtro === "sinprecio"}">Sin precio <span>${nSin}</span></button>
        </div>
        <select id="p-tipo" aria-label="Filtrar por tipo"><option value="">Todos los tipos</option>${opciones(tipos, S.tipo)}</select>
        <input class="buscar" id="p-buscar" type="search" placeholder="Buscar por nombre" value="${esc(S.q)}" aria-label="Buscar producto">
      </div>
      ${S.estado === "listo" && lista.length ? `<div class="prod-masivo"><span>${lista.length} ${lista.length === 1 ? "producto" : "productos"} en este filtro:</span>
        <button type="button" class="btn-min" data-todas="activar">Activar todos</button><button type="button" class="btn-min" data-todas="desactivar">Desactivar todos</button></div>` : ""}
      ${cuerpo}
      ${S.cambios.size ? `<div class="prod-guardar" role="region" aria-label="Cambios sin guardar"><span><b>${S.cambios.size}</b> ${S.cambios.size === 1 ? "cambio sin guardar" : "cambios sin guardar"}</span>
        <button type="button" class="btn-sec" id="p-deshacer">Deshacer</button><button type="button" class="btn-pri" id="p-guardar"${S.ocupado ? " disabled" : ""}>${S.ocupado ? "Publicando…" : "Guardar cambios"}</button></div>` : ""}`;
    enlazar();
  }

  function enlazar() {
    const v = C.vista;
    [v.querySelector("#p-recargar"), v.querySelector("#p-recargar2")].forEach(b => b && b.addEventListener("click", () => {
      if (S.cambios.size && !confirm("Tienes cambios sin guardar. ¿Descartarlos y volver a cargar?")) return;
      S.cambios.clear(); leer();
    }));
    v.querySelectorAll("[data-pf]").forEach(b => b.addEventListener("click", () => { S.filtro = b.dataset.pf; C.E.pag.prod = 1; pintar(); }));
    const t = v.querySelector("#p-tipo"); t.addEventListener("change", () => { S.tipo = t.value; C.E.pag.prod = 1; pintar(); });
    const q = v.querySelector("#p-buscar");
    q.addEventListener("input", () => {
      S.q = q.value; C.E.pag.prod = 1; clearTimeout(pintar.t);
      pintar.t = setTimeout(() => { pintar(); const n = C.vista.querySelector("#p-buscar"); n.focus(); n.setSelectionRange(n.value.length, n.value.length); }, 250);
    });
    v.querySelectorAll("[data-act]").forEach(b => b.addEventListener("click", () => {
      const x = S.lista.find(y => y.slug === b.dataset.act); if (!x) return;
      cambiar(x.slug, { inactivo: !inactiva(actual(x)) });
      pintar();
    }));
    v.querySelectorAll("[data-todas]").forEach(b => b.addEventListener("click", () => {
      const activar = b.dataset.todas === "activar";
      filtradas().forEach(x => { if (inactiva(actual(x)) === activar) cambiar(x.slug, { inactivo: !activar }); });
      pintar();
    }));
    v.querySelectorAll("[data-editar]").forEach(b => b.addEventListener("click", () => editar(b.dataset.editar)));
    // precio: abre el mismo editor de Inventario (precio, precio antes / descuento, costo, mínimo); se guarda al instante
    v.querySelectorAll("[data-precio]").forEach(b => b.addEventListener("click", () => {
      const x = S.lista.find(y => y.slug === b.dataset.precio); if (!x) return;
      C.abrirPrecio(x.slug, actual(x).nombre || x.slug);
    }));
    const d = v.querySelector("#p-deshacer"); if (d) d.addEventListener("click", () => { S.cambios.clear(); pintar(); });
    const g = v.querySelector("#p-guardar"); if (g) g.addEventListener("click", guardar);
  }

  /* ---------- edición rápida ---------- */
  function editar(slug) {
    const x = S.lista.find(y => y.slug === slug); if (!x) return;
    const f = actual(x);
    const dlg = document.createElement("dialog");
    dlg.className = "dlg prod-dlg";
    dlg.innerHTML = `<form method="dialog">
      <h2>Editar producto</h2>
      ${f.image ? `<img class="prod-dlg-foto" src="${esc(f.image)}" alt="">` : ""}
      <div class="campo"><label for="pe-nombre">Nombre</label><input id="pe-nombre" maxlength="60" value="${esc(f.nombre || "")}" required></div>
      <div class="pe-fila">
        <div class="campo"><label for="pe-tipo">Tipo</label><select id="pe-tipo">${opciones(Object.entries(C.E.tipos), f.tipo)}</select></div>
        <div class="campo"><label for="pe-para">Para quién</label><select id="pe-para">${opciones(PARA, f.para || "mujer")}</select></div>
        <div class="campo"><label for="pe-mat">Material</label><select id="pe-mat">${opciones(MAT, f.material || "rodio")}</select></div>
      </div>
      <div class="pe-chk">
        <label class="chk"><input type="checkbox" id="pe-activo"${inactiva(f) ? "" : " checked"}> Activo (se ve en la página)</label>
        <label class="chk"><input type="checkbox" id="pe-portada"${f.destacado ? " checked" : ""}> En la portada</label>
        <label class="chk"><input type="checkbox" id="pe-regalo"${f.regalo ? " checked" : ""}> Regalo de temporada</label>
        ${sinStock(slug)
          ? `<label class="chk chk-fijo"><input type="checkbox" id="pe-agotado" checked disabled> Agotado <small>(el stock está en 0: se quita solo al registrar una compra en Inventario)</small></label>`
          : `<label class="chk"><input type="checkbox" id="pe-agotado"${f.agotado ? " checked" : ""}> Agotado</label>`}
      </div>
      <p class="ayuda">Fotos y descripción: <a href="/admin/#/collections/productos/entries/${encodeURIComponent(slug)}">abrir en el panel de contenido</a>. El precio y el stock se cambian en Inventario.</p>
      <div class="dlg-pie"><button type="button" class="btn-sec" value="cancel" id="pe-cancelar">Cancelar</button><button type="submit" class="btn-pri" value="ok">Aplicar</button></div>
    </form>`;
    document.body.appendChild(dlg);
    dlg.querySelector("#pe-cancelar").addEventListener("click", () => dlg.close("cancel"));
    dlg.addEventListener("close", () => {
      if (dlg.returnValue === "ok") {
        const nombre = dlg.querySelector("#pe-nombre").value.trim();
        if (nombre.length >= 2) {
          cambiar(slug, {
            nombre, tipo: dlg.querySelector("#pe-tipo").value, para: dlg.querySelector("#pe-para").value, material: dlg.querySelector("#pe-mat").value,
            inactivo: !dlg.querySelector("#pe-activo").checked, destacado: dlg.querySelector("#pe-portada").checked,
            regalo: dlg.querySelector("#pe-regalo").checked, agotado: sinStock(slug) ? !!f.agotado : dlg.querySelector("#pe-agotado").checked
          });
          pintar();
          C.toast("Cambio listo. Pulsa «Guardar cambios» para publicarlo.");
        } else C.toast("El nombre es muy corto.", true);
      }
      dlg.remove();
    });
    dlg.showModal();
  }

  /* ---------- guardar: una sola publicación ---------- */
  async function guardar() {
    if (S.ocupado || !S.cambios.size) return;
    const cambios = [...S.cambios.entries()];
    const act = cambios.filter(([s, f]) => !inactiva(f) && inactiva(S.lista.find(x => x.slug === s).ficha)).length;
    const des = cambios.filter(([s, f]) => inactiva(f) && !inactiva(S.lista.find(x => x.slug === s).ficha)).length;
    const resumen = [act ? `activar ${act}` : "", des ? `desactivar ${des}` : "", cambios.length - act - des ? `editar ${cambios.length - act - des}` : ""].filter(Boolean).join(", ");
    if (!confirm(`¿Guardar ${cambios.length} ${cambios.length === 1 ? "cambio" : "cambios"} (${resumen})? Se verán en la página en uno o dos minutos.`)) return;
    S.ocupado = true; pintar();
    try {
      const arbol = cambios.map(([slug, f]) => ({ path: `content/productos/${slug}.json`, mode: "100644", type: "blob", content: JSON.stringify(f, null, 2) + "\n" }));
      await commit(arbol, `Productos: ${resumen}`);
      cambios.forEach(([slug, f]) => { const x = S.lista.find(y => y.slug === slug); if (x) x.ficha = f; });
      S.cambios.clear();
      S.ocupado = false;
      pintar();
      C.toast(`Listo: ${resumen}. Se verá en la página en uno o dos minutos.`);
      C.cargar().catch(() => {});
    } catch (e) {
      S.ocupado = false; pintar();
      C.toast("No se pudo guardar: " + (e.status === 401 || e.status === 403 ? "tu sesión venció, vuelve a entrar al panel." : e.message), true);
    }
  }

  window.JohaProductos = {
    vista(ctx) { C = ctx; pintar(); if (S.estado === "nada" || S.estado === "error") leer(); },
    pendientes: () => S.cambios.size
  };
})();
