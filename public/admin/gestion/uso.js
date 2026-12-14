/* Uso del plan gratis de Cloudflare y limpieza de fotos (Gestión JOHA → Resumen).
   - Publicaciones del mes: cada cambio guardado en GitHub compila el sitio (límite: 500 al mes).
     Los commits que empiezan con [CF-Pages-Skip] o [skip ci] no cuentan.
   - Archivos del sitio (límite: 20.000) y tamaño del repositorio.
   - Fotos sin uso: fotos de public/images/productos que ya no usa ningún producto ni sección;
     se pueden borrar todas juntas en una sola publicación. */
(function () {
  "use strict";
  const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const LIM_PUB = 500, LIM_ARCH = 20000, AVISO = 0.8;
  const SALTAR = /^\s*\[(ci skip|ci-skip|skip ci|skip-ci|cf-pages-skip)\]/i;
  let C = null, caja = null;
  const S = { estado: "nada", error: "", pub: 0, archivos: 0, repoMB: 0, huerfanas: [], sel: new Set(), ocupado: false, cuando: 0 };

  async function gh(ruta, opciones) {
    const r = await fetch("https://api.github.com/repos/" + C.E.datos.repo + ruta, Object.assign({}, opciones, {
      headers: Object.assign({ Authorization: "Bearer " + C.token(), Accept: "application/vnd.github+json" }, opciones && opciones.body ? { "Content-Type": "application/json" } : {})
    }));
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(d.message || ("GitHub respondió " + r.status)), { status: r.status });
    return d;
  }
  async function graphql(query, variables) {
    const r = await fetch("https://api.github.com/graphql", { method: "POST", headers: { Authorization: "Bearer " + C.token(), "Content-Type": "application/json" }, body: JSON.stringify({ query, variables }) });
    const d = await r.json();
    if (!r.ok || d.errors) throw new Error((d.errors && d.errors[0] && d.errors[0].message) || "GitHub respondió " + r.status);
    return d.data;
  }

  async function medir() {
    S.estado = "cargando"; S.error = ""; pintar();
    try {
      const [o, n] = C.E.datos.repo.split("/");
      // 1) publicaciones de este mes (commits en main desde el día 1, hora de Colombia)
      const hoy = new Date(Date.now() - 5 * 3600000);
      const desde = new Date(Date.UTC(hoy.getUTCFullYear(), hoy.getUTCMonth(), 1, 5)).toISOString();
      let pub = 0;
      for (let pag = 1; pag <= 10; pag++) {
        const l = await gh(`/commits?sha=main&since=${encodeURIComponent(desde)}&per_page=100&page=${pag}`);
        pub += l.filter(c => !SALTAR.test((c.commit && c.commit.message) || "")).length;
        if (l.length < 100) break;
      }
      // 2) archivos y tamaño
      const [repo, ref] = await Promise.all([gh(""), gh("/git/ref/heads/main")]);
      const arbol = await gh(`/git/trees/${ref.object.sha}?recursive=1`);
      const publicos = arbol.tree.filter(t => t.type === "blob" && t.path.startsWith("public/"));
      // el sitio publicado = archivos de public/ + una página por pieza activa + catálogo, sitemap, etc.
      S.archivos = publicos.length + (C.E.productos ? C.E.productos.size : 0) + 6;
      S.repoMB = Math.round((repo.size || 0) / 102.4) / 10;
      S.pub = pub;
      // 3) fotos sin uso: ninguna ficha, sección ni página las menciona
      const fotos = publicos.filter(t => /^public\/images\/productos\/[^/]+\.(webp|jpe?g|png|gif|avif)$/i.test(t.path));
      const d = await graphql(`query($o:String!,$n:String!){repository(owner:$o,name:$n){
        p:object(expression:"main:content/productos"){... on Tree{entries{object{... on Blob{text}}}}}
        t:object(expression:"main:content/tipos"){... on Tree{entries{object{... on Blob{text}}}}}
        d:object(expression:"main:public/data"){... on Tree{entries{object{... on Blob{text}}}}}
        i:object(expression:"main:public/index.html"){... on Blob{text}}
        a:object(expression:"main:public/admin/config.yml"){... on Blob{text}}}}`, { o, n });
      const r = d.repository || {};
      const textos = [r.p, r.t, r.d].flatMap(x => ((x || {}).entries || []).map(e => (e.object && e.object.text) || ""))
        .concat([(r.i || {}).text || "", (r.a || {}).text || ""]).join("\n");
      let todo = textos;
      try { todo += "\n" + decodeURIComponent(textos); } catch (e) {}
      S.huerfanas = fotos.filter(f => {
        const nombre = f.path.slice("public/images/productos/".length);
        return !todo.includes(nombre) && !todo.includes(encodeURI(nombre));
      }).map(f => ({ path: f.path, url: f.path.slice("public".length), kb: Math.round((f.size || 0) / 1024) }));
      S.sel = new Set(S.huerfanas.map(h => h.path));
      S.estado = "listo"; S.cuando = Date.now();
    } catch (e) {
      S.estado = "error";
      S.error = e.status === 401 || e.status === 403 ? "Tu sesión venció: vuelve a entrar al panel." : e.message;
    }
    pintar();
  }

  const medidor = (et, valor, limite, detalle) => {
    const p = Math.min(100, Math.round(valor / limite * 100));
    const nivel = valor >= limite ? "lleno" : valor >= limite * AVISO ? "alto" : "";
    return `<div class="uso-m ${nivel}"><div class="uso-et"><span>${et}</span><b>${valor.toLocaleString("es-CO")} de ${limite.toLocaleString("es-CO")}</b></div>
      <span class="uso-barra" role="meter" aria-valuemin="0" aria-valuemax="${limite}" aria-valuenow="${valor}" aria-label="${esc(et)}"><i style="width:${Math.max(p, 1)}%"></i></span>
      <small>${nivel === "lleno" ? "Llegaste al límite." : nivel === "alto" ? `Vas en ${p} %: agrupa cambios para no pasarte.` : detalle}</small></div>`;
  };

  function pintar() {
    if (!caja || !caja.isConnected) return;
    if (S.estado === "nada" || S.estado === "cargando") { caja.innerHTML = `<h2>Uso del plan gratis</h2><p class="vacio">Midiendo…</p>`; return; }
    if (S.estado === "error") { caja.innerHTML = `<h2>Uso del plan gratis</h2><p class="vacio">No se pudo medir: ${esc(S.error)} <button type="button" class="btn-min" id="uso-otra">Reintentar</button></p>`; caja.querySelector("#uso-otra").addEventListener("click", medir); return; }
    const kb = S.huerfanas.filter(h => S.sel.has(h.path)).reduce((s, h) => s + h.kb, 0);
    caja.innerHTML = `<div class="uso-cab"><h2>Uso del plan gratis</h2><button type="button" class="btn-min" id="uso-otra">Volver a medir</button></div>
      <div class="uso-grid">
        ${medidor("Publicaciones este mes", S.pub, LIM_PUB, "Cada cambio guardado publica el sitio. Cambiar precios, stock o ventas aquí no cuenta.")}
        ${medidor("Archivos del sitio", S.archivos, LIM_ARCH, `Unas ${Math.floor((LIM_ARCH - S.archivos) / 3).toLocaleString("es-CO")} piezas más caben (≈ 3 archivos por pieza).`)}
        <div class="uso-m"><div class="uso-et"><span>Tamaño del repositorio</span><b>${S.repoMB.toLocaleString("es-CO")} MB</b></div><small>GitHub recomienda mantenerlo pequeño; las fotos nuevas ya se suben a 1200 px.</small></div>
      </div>
      <div class="uso-huerf"><h3>Fotos sin uso</h3>
        ${S.huerfanas.length ? `<p>${S.huerfanas.length} ${S.huerfanas.length === 1 ? "foto ya no la usa" : "fotos ya no las usa"} ninguna pieza ni sección (por ejemplo, de piezas borradas). Borrarlas libera archivos del sitio; el historial de GitHub las conserva por si acaso.</p>
          <ul class="huerf-lista">${S.huerfanas.map(h => `<li><label><input type="checkbox" data-h="${esc(h.path)}"${S.sel.has(h.path) ? " checked" : ""}><img src="${esc(h.url)}" alt="" loading="lazy"><span>${esc(h.url.split("/").pop())}<small>${h.kb} KB</small></span></label></li>`).join("")}</ul>
          <button type="button" class="btn-pri" id="uso-borrar"${S.sel.size && !S.ocupado ? "" : " disabled"}>${S.ocupado ? "Borrando…" : `Borrar ${S.sel.size} ${S.sel.size === 1 ? "foto" : "fotos"} (${kb.toLocaleString("es-CO")} KB)`}</button>`
          : `<p class="vacio">No hay fotos sin uso. 👌</p>`}
      </div>`;
    caja.querySelector("#uso-otra").addEventListener("click", medir);
    caja.querySelectorAll("[data-h]").forEach(ch => ch.addEventListener("change", () => { if (ch.checked) S.sel.add(ch.dataset.h); else S.sel.delete(ch.dataset.h); pintar(); }));
    const b = caja.querySelector("#uso-borrar"); if (b) b.addEventListener("click", borrar);
  }

  async function borrar() {
    if (S.ocupado || !S.sel.size) return;
    const lista = [...S.sel];
    if (!confirm(`¿Borrar ${lista.length} ${lista.length === 1 ? "foto sin uso" : "fotos sin uso"}? Es una sola publicación.`)) return;
    S.ocupado = true; pintar();
    try {
      for (let intento = 0; intento < 2; intento++) {
        const ref = await gh("/git/ref/heads/main");
        const base = await gh("/git/commits/" + ref.object.sha);
        const tree = await gh("/git/trees", { method: "POST", body: JSON.stringify({ base_tree: base.tree.sha, tree: lista.map(path => ({ path, mode: "100644", type: "blob", sha: null })) }) });
        const c = await gh("/git/commits", { method: "POST", body: JSON.stringify({ message: `Limpiar ${lista.length} ${lista.length === 1 ? "foto sin uso" : "fotos sin uso"}`, tree: tree.sha, parents: [ref.object.sha] }) });
        try { await gh("/git/refs/heads/main", { method: "PATCH", body: JSON.stringify({ sha: c.sha, force: false }) }); break; }
        catch (e) { if (intento || e.status !== 422) throw e; }
      }
      S.ocupado = false;
      C.toast(`Listo: ${lista.length} ${lista.length === 1 ? "foto borrada" : "fotos borradas"}.`);
      medir();
    } catch (e) {
      S.ocupado = false; pintar();
      C.toast("No se pudieron borrar: " + (e.status === 401 || e.status === 403 ? "tu sesión venció, vuelve a entrar al panel." : e.message), true);
    }
  }

  window.JohaUso = {
    // se dibuja dentro del Resumen; mide una vez cada 10 minutos (o al pulsar «Volver a medir»)
    pintar(ctx, el) {
      C = ctx; caja = el;
      if (S.estado === "nada" || (S.estado !== "cargando" && Date.now() - S.cuando > 600000)) medir(); else pintar();
    }
  };
})();
