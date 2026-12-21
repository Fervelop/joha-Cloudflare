/* JOHA · catálogo
   Los productos y ajustes se editan desde el panel /admin
   (archivos data/productos.json y data/ajustes.json). */
"use strict";

// Tipos de producto: se cargan de data/tipos.json (editables en el panel).
// Estos valores solo se usan si ese archivo no se puede leer.
let CAT = { aretes: "Aretes", sets: "Set de collar y aretes", collares: "Collares y pulseras" };
const MATERIAL = { rodio: "Rodio", plata: "Plata", oro: "Baño en oro" };
let TIPOS = [
  { slug: "aretes", nombre: "Aretes" }, { slug: "sets", nombre: "Sets" }, { slug: "collares", nombre: "Collares y pulseras" }
];
/* emoji para cada pieza en los mensajes de WhatsApp, según su nombre */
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
const MSG = "Hola JOHA, me interesa saber más sobre tus accesorios 🌷";
let WHATSAPP = "573183623168";

/* ---------- utilidades ---------- */
const $ = id => document.getElementById(id);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
/* api.whatsapp.com/send en vez de wa.me: el redireccionamiento de wa.me daña los emojis (salen como �) en WhatsApp Web y de escritorio */
const waLink = msg => `https://api.whatsapp.com/send?phone=${WHATSAPP}&text=` + encodeURIComponent(msg);
const norm = s => String(s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
let DIAS_NUEVO = 21;
/* «Nuevo»: piezas cuya fecha de llegada está dentro de los últimos DIAS_NUEVO días */
function esNuevo(p) {
  if (!p.fecha || !DIAS_NUEVO) return false;
  const t = Date.parse(p.fecha + "T00:00:00");
  if (isNaN(t)) return false;
  const dias = (Date.now() - t) / 864e5;
  return dias >= -1 && dias < DIAS_NUEVO;
}
/* cada pieza tiene su página: /catalogo/<id>/ */
const PIEZA_PAGINA = document.documentElement.dataset.pieza || "";
function enlacePieza(p) { return `${location.origin}/catalogo/${encodeURIComponent(p.id)}/`; }
// mientras la vista ampliada está abierta, la dirección es la de la pieza; al cerrar vuelve la de antes
let urlAntesDePieza = null;
function marcarUrlPieza(p) {
  try {
    if (p) {
      if (urlAntesDePieza == null) urlAntesDePieza = location.href;
      if (/^[a-z0-9-]+$/.test(p.id)) history.replaceState(null, "", `/catalogo/${p.id}/`);
    } else if (urlAntesDePieza != null) {
      const u = new URL(urlAntesDePieza); u.searchParams.delete("pieza");
      history.replaceState(null, "", u); urlAntesDePieza = null;
    }
  } catch (e) {}
}
/* «Avísame cuando vuelva»: mensaje de WhatsApp y registro del interés para Gestión */
const msgAviso = p => `Hola JOHA 🌷 Me interesa «${p.nombre}» y vi que está agotada. ¿Me avisas cuando vuelva?\n${enlacePieza(p)}`;
function registrarAviso(p) {
  let vistos = [];
  try { vistos = JSON.parse(localStorage.getItem("joha-avisos") || "[]"); } catch (e) {}
  if (!Array.isArray(vistos)) vistos = [];
  if (vistos.includes(p.id)) return;
  try { localStorage.setItem("joha-avisos", JSON.stringify(vistos.concat(p.id).slice(-60))); } catch (e) {}
  try {
    fetch("/api/aviso", { method: "POST", keepalive: true, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: p.id }) }).catch(() => {});
  } catch (e) {}
}

/* Rutas de imagen: solo se aceptan archivos propios del sitio (carpeta images/).
   Las fotos llegan ya optimizadas: el panel las reduce y convierte a WebP al subirlas. */
function imgUrl(src, w) {
  src = String(src || "");
  if (!/^\/?images\/[^"'<>?#\\]+\.(png|jpe?g|webp|avif|gif)$/i.test(src) || src.includes("..")) return "";
  let path = src.startsWith("/") ? src : "/" + src;
  try { path = encodeURI(decodeURI(path)); } catch (e) { return ""; }
  return path;
}
const ph = (src, alt, w, lazy) => {
  const u = esc(imgUrl(src, w)), l = lazy ? ' loading="lazy" decoding="async"' : "";
  return `<div class="ph"><img class="fill" src="${u}" alt="" aria-hidden="true"${l}><img class="main" src="${u}" alt="${esc(alt)}"${l}></div>`;
};

async function cargar(ruta, porDefecto) {
  try {
    const r = await fetch(ruta, { cache: "no-cache" });
    if (!r.ok) throw new Error(r.status);
    return await r.json();
  } catch (e) {
    console.warn("No se pudo cargar", ruta, e);
    return porDefecto;
  }
}

/* ---------- Loader con la rosa de JOHA: al abrir el sitio y al cambiar de página ---------- */
const reduceMov = matchMedia("(prefers-reduced-motion: reduce)");
const Cargador = (() => {
  const el = document.getElementById("cargador"), root = document.documentElement;
  const t0 = performance.now();
  // al abrir el sitio la rosa se dibuja completa; en un cambio de página ya viene dibujada
  const minimo = root.classList.contains("cg-ya") ? 200 : 1100;
  const esperas = [], cbs = [];
  let oculto = !el, saliendo = false;
  if (el) el.classList.add("activo");
  function ocultar() {
    if (oculto) return;
    oculto = true;
    el.classList.remove("sin-trans");
    el.classList.add("fuera");
    cbs.splice(0).forEach(f => { try { f(); } catch (e) {} });
  }
  setTimeout(ocultar, 4500);   // seguro, por si algo no carga
  // al volver con «atrás» desde la memoria del navegador, nunca queda tapada la página
  addEventListener("pageshow", e => {
    if (!e.persisted || !el) return;
    el.getAnimations().forEach(a => a.cancel());
    el.style.clipPath = ""; el.classList.add("fuera"); saliendo = false;
    document.querySelectorAll(".cta-pill.revelando").forEach(b => {
      b.classList.remove("revelando");
      b.getAnimations({ subtree: true }).forEach(a => a.cancel());
      b.querySelectorAll(".cta-rosa").forEach(x => x.remove());
    });
  });
  function ir(url, boton) {
    if (saliendo) return;
    saliendo = true;
    try { sessionStorage.setItem("joha-trans", "1"); } catch (e) {}
    const salir = () => location.assign(url);
    if (!el) return salir();
    root.classList.remove("cg-ya");
    el.classList.remove("dibuja"); void el.offsetWidth; el.classList.add("dibuja");   // la rosa se vuelve a dibujar
    if (boton && !reduceMov.matches && el.animate) {
      /* el botón se convierte en el logo:
         1) el texto se desliza y se apaga  2) la píldora se recoge hacia su centro y el círculo dorado viaja al centro
         3) la flecha gira y se vuelve la rosa de JOHA  4) desde ahí crece hasta cubrir la pantalla: el loader */
      const f = boton.querySelector(".cta-flecha") || boton, texto = boton.querySelector("span:first-child");
      const P = boton.getBoundingClientRect(), F = f.getBoundingClientRect();
      const cx = P.left + P.width / 2, cy = P.top + P.height / 2;
      const dx = cx - (F.left + F.width / 2);
      const curva = "cubic-bezier(.65,0,.25,1)";
      boton.classList.add("revelando");
      if (texto && texto !== f) texto.animate([{ opacity: 1, transform: "none" }, { opacity: 0, transform: "translateX(-14px)" }], { duration: 220, easing: "ease-out", fill: "forwards" });
      boton.animate([{ clipPath: "inset(0px 0px round 999px)" }, { clipPath: `inset(0px ${Math.max(0, (P.width - P.height) / 2)}px round 999px)` }],
        { duration: 360, delay: 40, easing: curva, fill: "forwards" });
      f.animate([{ transform: "none" }, { transform: `translateX(${dx}px)` }], { duration: 360, delay: 40, easing: curva, fill: "forwards" });
      // la flecha gira y aparece la rosa del logo
      const flecha = f.querySelector("svg");
      if (flecha) flecha.animate([{ transform: "none", opacity: 1 }, { transform: "rotate(135deg) scale(.2)", opacity: 0 }], { duration: 240, delay: 200, easing: "ease-in", fill: "forwards" });
      const trazo = el.querySelector(".cg-trazo");
      if (trazo) {
        f.insertAdjacentHTML("beforeend", `<svg class="cta-rosa" viewBox="4 -4 104 89" aria-hidden="true"><path d="${trazo.getAttribute("d")}"/></svg>`);
        f.lastElementChild.animate([{ transform: "scale(.2) rotate(-40deg)", opacity: 0 }, { transform: "none", opacity: 1 }], { duration: 280, delay: 320, easing: "cubic-bezier(.2,1.4,.4,1)", fill: "forwards" });
      }
      // el medallón viaja al lugar de la rosa del loader y crece hasta su tamaño
      const rosaLoader = el.querySelector(".cg-rosa").getBoundingClientRect();
      const tx = rosaLoader.left + rosaLoader.width / 2 - cx, ty = rosaLoader.top + rosaLoader.height / 2 - cy;
      const escala = Math.max(1, rosaLoader.width / 28);
      boton.animate([{ transform: "none" }, { transform: `translate(${tx}px, ${ty}px) scale(${escala})` }],
        { duration: 420, delay: 600, easing: "cubic-bezier(.5,0,.2,1)", fill: "forwards" });
      // desde ahí, el círculo dorado se abre y se vuelve el fondo del loader (con la rosa ya dibujada)
      const ox = cx + tx, oy = cy + ty, r0 = (F.width / 2) * escala;
      const R = Math.hypot(Math.max(ox, innerWidth - ox), Math.max(oy, innerHeight - oy));
      const fondo = getComputedStyle(el).backgroundColor;
      setTimeout(() => {
        root.classList.add("cg-ya");
        el.classList.add("sin-trans"); el.classList.remove("fuera");
        el.animate([
          { clipPath: `circle(${r0}px at ${ox}px ${oy}px)`, backgroundColor: "#BD8A42" },
          { clipPath: `circle(${r0 * 1.25}px at ${ox}px ${oy}px)`, backgroundColor: "#BD8A42", offset: .18 },
          { clipPath: `circle(${R}px at ${ox}px ${oy}px)`, backgroundColor: fondo }
        ], { duration: 680, easing: curva, fill: "forwards" });
        // la rosa sigue siendo la misma del medallón: empieza blanca y pasa a dorada con el fondo
        if (trazo) trazo.animate([{ fill: "#FFF9F7", stroke: "#FFF9F7" }, { fill: "#FFF9F7", stroke: "#FFF9F7", offset: .2 }, { fill: "#C99A47", stroke: "#E2BA6E" }], { duration: 680, easing: curva, fill: "forwards" });
        const marca = el.querySelector(".cg-marca");
        if (marca) marca.animate([{ opacity: 0, transform: "translateY(6px)" }, { opacity: 0, offset: .4 }, { opacity: 1, transform: "none" }], { duration: 680, easing: "ease-out", fill: "forwards" });
      }, 1020);
      setTimeout(salir, 1720);
    } else {
      el.classList.remove("sin-trans");
      el.classList.remove("fuera");
      setTimeout(salir, reduceMov.matches ? 150 : 420);
    }
  }
  // enlaces a otra página del sitio: loader antes de salir (los botones con flecha hacen el «reveal»)
  document.addEventListener("click", e => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const a = e.target.closest && e.target.closest("a[href]");
    if (!a || (a.target && a.target !== "_self") || a.hasAttribute("download")) return;
    let u;
    try { u = new URL(a.href, location.href); } catch (er) { return; }
    if (u.origin !== location.origin || u.pathname === location.pathname) return;   // otra web, o anclas de esta misma página
    if (/^\/(admin|api)\//.test(u.pathname)) return;
    e.preventDefault();
    ir(u.href, a.classList.contains("cta-pill") ? a : null);
  });
  return {
    esperar(p) { esperas.push(p); },
    alOcultar(f) { if (oculto) f(); else cbs.push(f); },
    // la página ya armó su contenido: se retira cuando terminen las esperas (máx. 2,5 s) y pasó el mínimo
    terminar() {
      Promise.race([Promise.all(esperas), new Promise(r => setTimeout(r, 2500))])
        .then(() => setTimeout(ocultar, Math.max(0, minimo - (performance.now() - t0))));
    },
    ir
  };
})();

/* Inventario público: piezas sin existencias y precios (si no responde a tiempo, se ignora). */
async function sinExistencias(fresco) {
  const vacio = { agotados: new Set(), retiradas: new Set(), precios: {}, ok: false };
  try {
    const r = await fetch("/api/stock", fresco ? { cache: "no-store", signal: AbortSignal.timeout(8000) } : { signal: AbortSignal.timeout(2500) });
    if (!r.ok) return vacio;
    const d = await r.json();
    return { ok: true, agotados: new Set(Array.isArray(d.agotados) ? d.agotados : []), retiradas: new Set(Array.isArray(d.retiradas) ? d.retiradas : []), precios: d.precios && typeof d.precios === "object" ? d.precios : {} };
  } catch (e) { return vacio; }
}

/* ---------- precios: el de venta sale del inventario; el «antes» es fijo, automático (% de Ajustes) o ninguno ---------- */
let MOSTRAR_PRECIOS = false, DTO_DEFECTO = 30;
const pesos = n => "$" + Math.round(n).toLocaleString("es-CO");
const redondearMil = n => Math.round(n / 1000) * 1000;
function precioDe(p) {
  if (!MOSTRAR_PRECIOS || !p || !(p.precio > 0)) return null;
  let antes = null;
  if (p.precio_antes > 0) antes = p.precio_antes;
  else if (p.precio_antes == null && DTO_DEFECTO > 0) antes = redondearMil(p.precio / (1 - DTO_DEFECTO / 100));
  if (!(antes > p.precio)) antes = null;
  return { ahora: p.precio, antes, pct: antes ? Math.round((1 - p.precio / antes) * 100) : 0 };
}
function htmlPrecio(p) {
  if (!MOSTRAR_PRECIOS) return "";
  const x = precioDe(p);
  if (!x) return '<span class="consultar">Consultar precio</span>';
  return (x.antes ? `<span class="antes"><span class="sr">Antes </span>${pesos(x.antes)}</span>` : "") +
    `<span class="ahora">${x.antes ? '<span class="sr">Ahora </span>' : ""}${pesos(x.ahora)}</span>` +
    (x.antes ? `<span class="dto">−${x.pct}%</span>` : "");
}

/* modo oscuro fijo: lo pone js/tema.js antes de pintar */

$("yr").textContent = new Date().getFullYear();

/* ---------- ventana de pieza ---------- */
const lb = $("lb");
let lbPieza = null;
/* foto en pantalla completa: pellizcar para acercar, doble toque, arrastrar, deslizar entre fotos y hacia abajo para cerrar.
   En el celular se abre al tocar la foto; en el computador con el botón de pantalla completa. */
const Visor = (() => {
  const dlg = $("visor"), esc_ = $("vs-escena"), img = $("vs-img"), puntos = $("vs-puntos"), ayuda = $("vs-ayuda");
  const fino = matchMedia("(hover:hover) and (pointer:fine)");
  const MAX = 4;
  let fotos = [], i = 0, nombre = "", alCerrar = null, conHistoria = false;
  let s = 1, tx = 0, ty = 0;
  const lim = (v, a, b) => Math.min(b, Math.max(a, v));
  function pintar(anim) {
    img.style.transition = anim ? "transform .28s cubic-bezier(.2,.8,.2,1), opacity .2s ease" : "opacity .2s ease";
    img.style.transform = `translate3d(${tx}px,${ty}px,0) scale(${s})`;
    dlg.classList.toggle("ampliada", s > 1.02);
  }
  // que la foto ampliada no se salga de la pantalla
  function limitar() {
    const r = esc_.getBoundingClientRect(), w = img.offsetWidth * s, h = img.offsetHeight * s;
    const mx = Math.max(0, (w - r.width) / 2), my = Math.max(0, (h - r.height) / 2);
    tx = lim(tx, -mx, mx); ty = lim(ty, -my, my);
  }
  // acercar a «ns» dejando quieto el punto (px, py) medido desde el centro de la pantalla
  function zoomEn(ns, px, py) {
    ns = lim(ns, 1, MAX);
    tx = px - (px - tx) * (ns / s); ty = py - (py - ty) * (ns / s); s = ns;
    if (s === 1) { tx = 0; ty = 0; }
    limitar();
  }
  const centro = (x, y) => { const r = esc_.getBoundingClientRect(); return [x - r.left - r.width / 2, y - r.top - r.height / 2]; };
  const reiniciar = () => { s = 1; tx = 0; ty = 0; dlg.style.removeProperty("--vs-fondo"); };
  function mostrar(k) {
    i = (k + fotos.length) % fotos.length;
    reiniciar(); pintar(false);
    img.style.opacity = 0;
    const u = imgUrl(fotos[i], 1600);
    const pre = new Image();
    pre.onload = pre.onerror = () => { img.src = u; img.alt = fotos.length > 1 ? `${nombre}, foto ${i + 1} de ${fotos.length}` : nombre; img.style.opacity = 1; };
    pre.src = u;
    puntos.innerHTML = fotos.length > 1 ? fotos.map((_, k) => `<span${k === i ? ' class="on"' : ""}></span>`).join("") : "";
    $("vs-ant").hidden = $("vs-sig").hidden = fotos.length < 2;
  }
  function abrir(lista, k, nom, cb) {
    fotos = (lista || []).filter(f => imgUrl(f, 10)); if (!fotos.length) return;
    nombre = nom || ""; alCerrar = cb || null;
    ayuda.textContent = fino.matches ? "Rueda del mouse o doble clic para acercar · arrastra para recorrer"
      : "Pellizca o toca dos veces para acercar";
    ayuda.classList.remove("fuera"); clearTimeout(abrir.t); abrir.t = setTimeout(() => ayuda.classList.add("fuera"), 3500);
    mostrar(k || 0);
    dlg.showModal();
    // el botón «atrás» del celular cierra la foto, no la pieza
    try { history.pushState({ visor: 1 }, "", location.href); conHistoria = true; } catch (e) { conHistoria = false; }
  }
  function cerrar() {
    if (!dlg.open) return;
    if (conHistoria) { conHistoria = false; history.back(); return; }   // popstate termina de cerrar
    terminar();
  }
  function terminar() { if (dlg.open) dlg.close(); }
  dlg.addEventListener("close", () => { reiniciar(); pintar(false); if (conHistoria) { conHistoria = false; try { history.back(); } catch (e) {} } if (alCerrar) alCerrar(i); });
  addEventListener("popstate", e => { if (dlg.open) { conHistoria = false; e.stopImmediatePropagation(); terminar(); } });
  dlg.addEventListener("cancel", e => { e.preventDefault(); cerrar(); });
  $("vs-x").addEventListener("click", cerrar);
  $("vs-ant").addEventListener("click", () => mostrar(i - 1));
  $("vs-sig").addEventListener("click", () => mostrar(i + 1));
  dlg.addEventListener("keydown", e => {
    if (e.key === "ArrowRight") mostrar(i + 1);
    else if (e.key === "ArrowLeft") mostrar(i - 1);
    else if (e.key === "+" || e.key === "=") { zoomEn(s * 1.5, 0, 0); pintar(true); }
    else if (e.key === "-") { zoomEn(s / 1.5, 0, 0); pintar(true); }
  });

  // gestos con punteros (dedos y mouse)
  const ptr = new Map();
  let g = null, ultimoToque = 0, ultimoXY = [0, 0];
  esc_.addEventListener("pointerdown", e => {
    if (e.button > 0) return;
    esc_.setPointerCapture(e.pointerId);
    ptr.set(e.pointerId, [e.clientX, e.clientY]);
    const ps = [...ptr.values()];
    if (ps.length === 2) {
      const [a, b] = ps;
      g = { tipo: "pellizco", d0: Math.hypot(a[0] - b[0], a[1] - b[1]) || 1, s0: s, tx0: tx, ty0: ty, m0: centro((a[0] + b[0]) / 2, (a[1] + b[1]) / 2) };
    } else if (ps.length === 1) {
      g = { tipo: "uno", x0: e.clientX, y0: e.clientY, tx0: tx, ty0: ty, t0: Date.now(), modo: s > 1.02 ? "mover" : "", movio: false };
    }
  });
  esc_.addEventListener("pointermove", e => {
    if (!ptr.has(e.pointerId) || !g) return;
    ptr.set(e.pointerId, [e.clientX, e.clientY]);
    if (g.tipo === "pellizco" && ptr.size >= 2) {
      const [a, b] = [...ptr.values()];
      const d = Math.hypot(a[0] - b[0], a[1] - b[1]), m = centro((a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
      const ns = lim(g.s0 * d / g.d0, .85, MAX);
      // escala desde el punto medio inicial y además sigue al punto medio actual
      tx = m[0] - (g.m0[0] - g.tx0) * (ns / g.s0); ty = m[1] - (g.m0[1] - g.ty0) * (ns / g.s0); s = ns;
      pintar(false);
      return;
    }
    if (g.tipo !== "uno") return;
    const dx = e.clientX - g.x0, dy = e.clientY - g.y0;
    if (!g.movio && Math.hypot(dx, dy) > 8) {
      g.movio = true;
      if (!g.modo) g.modo = Math.abs(dx) > Math.abs(dy) ? (fotos.length > 1 ? "lado" : "nada") : (dy > 0 ? "bajar" : "nada");
    }
    if (!g.movio) return;
    if (g.modo === "mover") { tx = g.tx0 + dx; ty = g.ty0 + dy; limitar(); pintar(false); }
    else if (g.modo === "lado") { tx = dx; pintar(false); }
    else if (g.modo === "bajar") { ty = Math.max(0, dy); dlg.style.setProperty("--vs-fondo", Math.max(.25, 1 - ty / 500).toFixed(2)); pintar(false); }
  });
  function soltar(e) {
    if (!ptr.has(e.pointerId)) return;
    ptr.delete(e.pointerId);
    if (!g) return;
    if (g.tipo === "pellizco") {
      if (ptr.size === 1) {   // queda un dedo: sigue moviendo la foto
        const [p] = [...ptr.values()];
        g = { tipo: "uno", x0: p[0], y0: p[1], tx0: tx, ty0: ty, t0: 0, modo: s > 1.02 ? "mover" : "nada", movio: true };
      } else g = null;
      if (s < 1) { s = 1; tx = 0; ty = 0; } else limitar();
      pintar(true);
      return;
    }
    const dx = e.clientX - g.x0, dy = e.clientY - g.y0, modo = g.modo, movio = g.movio;
    g = null;
    if (!movio) {
      // toque: dos seguidos acercan o alejan en ese punto
      const ahora = Date.now(), cerca = Math.hypot(e.clientX - ultimoXY[0], e.clientY - ultimoXY[1]) < 40;
      if (ahora - ultimoToque < 320 && cerca) {
        ultimoToque = 0;
        if (s > 1.02) { s = 1; tx = 0; ty = 0; } else { const [px, py] = centro(e.clientX, e.clientY); zoomEn(2.5, px, py); }
        pintar(true);
      } else { ultimoToque = ahora; ultimoXY = [e.clientX, e.clientY]; }
      return;
    }
    if (modo === "lado") {
      if (Math.abs(dx) > 60) { mostrar(i + (dx < 0 ? 1 : -1)); return; }
      tx = 0; pintar(true);
    } else if (modo === "bajar") {
      if (dy > 110) { cerrar(); return; }
      ty = 0; dlg.style.removeProperty("--vs-fondo"); pintar(true);
    }
  }
  esc_.addEventListener("pointerup", soltar);
  esc_.addEventListener("pointercancel", soltar);
  esc_.addEventListener("wheel", e => {
    e.preventDefault();
    const [px, py] = centro(e.clientX, e.clientY);
    zoomEn(s * Math.exp(-e.deltaY * (e.ctrlKey ? .01 : .0025)), px, py);
    pintar(false);
  }, { passive: false });
  // en Safari del iPhone el pellizco llega también como «gesture»: que no acerque la página
  ["gesturestart", "gesturechange"].forEach(ev => dlg.addEventListener(ev, e => e.preventDefault()));
  addEventListener("resize", () => { if (dlg.open) { limitar(); pintar(false); } });
  return { abrir, fino };
})();
/* zoom (computador): clic acerca la foto y mover el mouse recorre los detalles.
   En el celular, tocar la foto la abre en pantalla completa (Visor). */
const Zoom = (() => {
  const media = $("lb-media"), img = $("lb-img");
  const tip = media.querySelector(".zt-t");
  const fino = matchMedia("(hover:hover) and (pointer:fine)");
  const texto = () => { tip.textContent = fino.matches ? "Clic para acercar" : "Toca para ver en grande"; };
  texto(); fino.addEventListener("change", texto);
  let activo = false, arrastre = false;
  const origen = e => {
    const r = media.getBoundingClientRect();
    const x = Math.min(100, Math.max(0, (e.clientX - r.left) / r.width * 100));
    const y = Math.min(100, Math.max(0, (e.clientY - r.top) / r.height * 100));
    img.style.transformOrigin = `${x}% ${y}%`;
  };
  function poner(v, e) {
    activo = v;
    media.classList.toggle("zoom", v);
    if (v && e) origen(e);
    if (!v) img.style.transformOrigin = "";
  }
  media.addEventListener("click", e => {
    if (e.target.closest(".thumbs, .lb-full")) return;
    if (arrastre) { arrastre = false; return; }
    if (!fino.matches) { verGrande(); return; }
    poner(!activo, e);
  });
  media.addEventListener("pointermove", e => {
    if (!activo || !fino.matches) return;
    if (e.pointerType !== "mouse") { if (e.buttons || e.pressure) { arrastre = true; origen(e); } return; }
    origen(e);
  });
  media.addEventListener("pointerdown", () => { arrastre = false; });
  return { quitar: () => poner(false) };
})();
/* fotos de la pieza abierta y cuál se está viendo */
let lbFotos = [], lbIdx = 0;
function verGrande() {
  if (!lbPieza || !lbFotos.length) return;
  Zoom.quitar();
  Visor.abrir(lbFotos, lbIdx, lbPieza.nombre, k => {
    // al cerrar, la ficha muestra la última foto que se vio
    if (k === lbIdx) return;
    const b = $("lb-thumbs").querySelectorAll("button")[k];
    if (b) b.click();
  });
}
$("lb-full").addEventListener("click", e => { e.stopPropagation(); verGrande(); });
function verFoto(src, alt) {
  Zoom.quitar();
  const u = imgUrl(src, 1100), main = $("lb-img");
  main.classList.add("swap");
  const pre = new Image();
  pre.onload = pre.onerror = () => { main.src = u; $("lb-fill").src = u; main.alt = alt; main.classList.remove("swap"); };
  pre.src = u;
}
function abrir(p) {
  const fotos = (p.fotos && p.fotos.length ? p.fotos : [p.foto]).filter(f => imgUrl(f, 10));
  lbFotos = fotos; lbIdx = 0;
  const u = imgUrl(fotos[0], 1100);
  $("lb-img").src = u; $("lb-fill").src = u; $("lb-img").alt = p.nombre;
  const th = $("lb-thumbs");
  th.textContent = "";
  th.hidden = fotos.length < 2;
  if (fotos.length > 1) fotos.forEach((f, i) => {
    const b = document.createElement("button");
    b.type = "button";
    b.setAttribute("aria-label", `Foto ${i + 1} de ${fotos.length}`);
    b.setAttribute("aria-current", i === 0);
    b.innerHTML = `<img src="${esc(imgUrl(f, 160))}" alt="">`;
    b.addEventListener("click", () => {
      th.querySelectorAll("button").forEach(x => x.setAttribute("aria-current", x === b));
      lbIdx = i;
      verFoto(f, `${p.nombre}, foto ${i + 1}`);
    });
    th.appendChild(b);
  });
  $("lb-t").textContent = p.nombre;
  $("lb-c").textContent = CAT[p.tipo] || "";
  lb.querySelector(".lb").classList.toggle("agotado", !!p.agotado);
  const conPrecio = !!precioDe(p);
  $("lb-precio").innerHTML = htmlPrecio(p);
  $("lb-precio").hidden = !MOSTRAR_PRECIOS;
  $("lb-n").textContent = p.agotado
    ? "Esta pieza está agotada por ahora. Escríbenos y te avisamos cuando vuelva."
    : conPrecio ? "Escríbenos y te confirmamos disponibilidad y envío de esta pieza." : "Escríbenos y te confirmamos precio y disponibilidad de esta pieza.";
  $("lb-mat").textContent = (p.premium ? "Línea Premium" + (p.material ? " · " : "") : "") +
    ({ rodio: "Baño de rodio con acabado en espejo", plata: "Plata", oro: "Baño en oro" }[p.material] || "");
  // pieza agotada: el botón de WhatsApp pide que le avisen cuando vuelva
  const wa = $("lb-wa");
  if (p.retirada) {
    wa.href = waLink(`Hola JOHA 🌷 Vi «${p.nombre}», que ya no está disponible. ¿Tienes algo parecido?\n${enlacePieza(p)}`); $("lb-wa-t").textContent = "Preguntar por algo parecido";
    wa.onclick = null;
  } else if (p.agotado) {
    wa.href = waLink(msgAviso(p)); $("lb-wa-t").textContent = "Avísame cuando vuelva";
    wa.onclick = () => registrarAviso(p);
  } else {
    const pp = precioDe(p);
    wa.href = waLink(`🌸✨ *JOHA* ✨🌸\n\n¡Hola, JOHA! 💕 Me interesa esta pieza:\n\n${emojiPieza(p.nombre)} *${p.nombre}*${pp ? ` — ${pesos(pp.ahora)}` : ""}\n${enlacePieza(p)}\n\n¿Me confirmas disponibilidad? 💕\n\n🌹 *JOHA – Brilla con tu esencia.*`); $("lb-wa-t").textContent = "Consultar por WhatsApp";
    wa.onclick = null;
  }
  const lc = $("lb-cot");
  if (p.agotado || !Carrito.activo()) { lc.hidden = true; delete lc.dataset.n; }
  else { lc.hidden = false; lc.dataset.n = p.nombre; }
  Zoom.quitar();
  completaLook(p);
  lbPieza = p;
  marcarUrlPieza(p);
  Carrito.pintar(false);
  if (!lb.open) lb.showModal();
  lb.scrollTop = 0; $("lb-info").scrollTop = 0; lb.querySelector(".lb").scrollTop = 0;
}
/* «Completa el look»: piezas disponibles de otro tipo, de la misma línea, con preferencia por el mismo material */
function completaLook(p) {
  const box = $("lb-look"), ul = $("look-lista");
  const linea = enLinea(p, Catalogo.para) ? Catalogo.para : (p.premium ? "premium" : paraDe(p));
  const puntos = q => (q.material === p.material ? 4 : 0) + (q.destacado ? 2 : 0) + (esNuevo(q) ? 1 : 0) + (q.tipo === "sets" ? 1 : 0);
  const lista = Catalogo.todos
    .filter(q => q.id !== p.id && !q.agotado && q.tipo !== p.tipo && enLinea(q, linea))
    .map((q, i) => ({ q, s: puntos(q) * 100 - i }))
    .sort((a, b) => b.s - a.s).slice(0, 3).map(x => x.q);
  ul.textContent = "";
  box.hidden = !lista.length;
  lista.forEach(q => {
    const li = document.createElement("li");
    li.innerHTML = `<button type="button" aria-label="Ver ${esc(q.nombre)}"><span class="mini"><img src="${esc(imgUrl(q.foto, 240))}" alt="" loading="lazy"></span><span class="nom">${esc(q.nombre)}</span></button>`;
    li.querySelector("button").addEventListener("click", () => abrir(q));
    ul.appendChild(li);
  });
}
/* compartir: menú del celular o copiar el enlace */
$("lb-share").addEventListener("click", () => compartirPieza(lbPieza));
async function compartirPieza(p) {
  if (!p) return;
  const url = enlacePieza(p);
  if (navigator.share) {
    try { await navigator.share({ title: `${p.nombre} · JOHA`, text: `Mira esta pieza de JOHA: ${p.nombre}`, url }); return; }
    catch (e) { if (e && e.name === "AbortError") return; }
  }
  try { await navigator.clipboard.writeText(url); Carrito.aviso("Enlace copiado. Pégalo donde quieras compartirlo."); }
  catch (e) { Carrito.aviso("Copia este enlace: " + url); }
}
lb.addEventListener("close", () => { Zoom.quitar(); lbPieza = null; marcarUrlPieza(null); });
$("lb-x").addEventListener("click", () => lb.close());
lb.addEventListener("click", e => { if (e.target === lb) lb.close(); });

/* ---------- Mi cotización (sin pagos: la lista se envía por WhatsApp) ---------- */
const Carrito = (() => {
  const KEY = "joha-seleccion";   // se mantiene la clave para no perder listas guardadas
  const MAX = 5;
  let items = [];                 // [{nombre, cant}]
  let porNombre = new Map();
  let activo = true;
  const leer = () => { try { const v = JSON.parse(localStorage.getItem(KEY) || "[]"); return Array.isArray(v) ? v : []; } catch (e) { return []; } };
  const guardar = () => { try { localStorage.setItem(KEY, JSON.stringify(items)); } catch (e) {} };
  const total = () => items.reduce((s, i) => s + i.cant, 0);
  const cant = n => (items.find(i => i.nombre === n) || {}).cant || 0;
  const piezas = n => `${n} ${n === 1 ? "pieza" : "piezas"}`;

  function iniciar(productos, on) {
    activo = on !== false;
    if (!activo) { document.documentElement.dataset.carrito = "off"; return; }
    porNombre = new Map(productos.map(p => [p.nombre, p]));
    // las cotizaciones guardadas antes del cambio de formato de nombres se reconocen igual
    const clave = n => String(n || "").replace(/\*/g, "").replace(/\s+/g, " ").trim().toLocaleLowerCase("es-CO");
    const porClave = new Map(productos.map(p => [clave(p.nombre), p]));
    items = leer().map(i => i && (porNombre.get(i.nombre) || porClave.get(clave(i.nombre))) ? { p: porNombre.get(i.nombre) || porClave.get(clave(i.nombre)), cant: i.cant } : null)
      .filter(x => x && !x.p.agotado)
      .map(x => ({ nombre: x.p.nombre, cant: Math.min(MAX, Math.max(1, x.cant | 0)) }));
    guardar();
    $("cart-open").addEventListener("click", abrirCajon);
    $("cart-fab").addEventListener("click", abrirCajon);
    $("cart-x").addEventListener("click", cerrarCajon);
    $("cart").addEventListener("click", e => { if (e.target === $("cart")) cerrarCajon(); });
    $("cart").addEventListener("cancel", e => { e.preventDefault(); cerrarCajon(); });
    $("cart-vaciar").addEventListener("click", () => { items = []; guardar(); pintar(); });
    $("cart-nota-box").addEventListener("input", () => { guardarCliente(); actualizarEnlace(); limpiarErrores(); });
    $("cli-acepta").addEventListener("change", limpiarErrores);
    $("cli-regalo").addEventListener("change", () => {
      $("regalo-box").hidden = !$("cli-regalo").checked;
      if ($("cli-regalo").checked) $("regalo-msg").focus();
      actualizarEnlace();
    });
    $("cart-nota-box").addEventListener("submit", e => e.preventDefault());
    cargarCliente();
    cargarBeneficios();
    // al enviar por WhatsApp: se validan los datos, el pedido queda registrado en el panel
    // y la cotización se vacía (con opción de recuperarla unos segundos)
    $("cart-enviar").addEventListener("click", e => {
      if (!validarCliente()) { e.preventDefault(); return; }
      ref = nuevaRef();
      actualizarEnlace();
      registrarPedido();
      const copia = { items: items.map(i => ({ ...i })), nota: $("cart-nota").value, regalo: $("cli-regalo").checked, msg: $("regalo-msg").value };
      setTimeout(() => {
        items = []; $("cart-nota").value = ""; $("cli-regalo").checked = false; $("regalo-msg").value = ""; $("regalo-box").hidden = true;
        guardar(); pintar(false); cerrarCajon();
        aviso("¡Listo! Tu cotización se abrió en WhatsApp.", "Recuperar mi lista", () => {
          items = copia.items; $("cart-nota").value = copia.nota;
          $("cli-regalo").checked = copia.regalo; $("regalo-msg").value = copia.msg; $("regalo-box").hidden = !copia.regalo;
          guardar(); pintar(true);
        });
      }, 150);
    });
    // un solo escuchador para todos los controles de cantidad (tarjetas y detalle)
    document.addEventListener("click", e => {
      const b = e.target.closest(".cot [data-act]");
      if (!b) return;
      const n = b.closest(".cot").dataset.n;
      if (b.dataset.act === "add" || b.dataset.act === "mas") { volar(b, n); cambiar(n, +1, true); }
      else if (b.dataset.act === "menos") cambiar(n, -1);
      // devolver el foco al control equivalente dentro del mismo contexto (tarjeta, detalle o carrito)
      const zona = b.closest("dialog") || $("grid");
      const sel = `.cot[data-n="${CSS.escape(n)}"]`;
      const nueva = zona.querySelector(`${sel} [data-act="${b.dataset.act === "add" ? "mas" : b.dataset.act}"]:not([disabled])`)
        || zona.querySelector(`${sel} [data-act]`);
      if (nueva) nueva.focus();
    });
    pintar(false);
  }

  function cambiar(nombre, d, animar) {
    const p = porNombre.get(nombre);
    if (!p) return;
    if (p.agotado) { if (d > 0) aviso(`«${nombre}» se acaba de agotar. Te avisamos cuando vuelva si nos escribes.`); return; }
    let it = items.find(i => i.nombre === nombre);
    if (!it && d > 0) { it = { nombre, cant: 0 }; items.push(it); }
    if (!it) return;
    it.cant = Math.min(MAX, it.cant + d);
    if (it.cant <= 0) items = items.filter(i => i !== it);
    guardar(); pintar(animar);
  }
  function quitar(nombre) { items = items.filter(i => i.nombre !== nombre); guardar(); pintar(false); }

  /* al añadir, la tarjeta se convierte en una joya (dije dorado con argolla) y viaja a la bolsa.
     Sale siempre desde algo visible: si la foto quedó arriba fuera de la pantalla, sale del botón.
     Con la vista ampliada abierta, la joya se dibuja dentro de ella para que se vea encima. */
  function volar(boton, nombre) {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches || !Element.prototype.animate) return;
    const capa = boton.closest("dialog[open]") || document.body;
    const enDialogo = capa !== document.body;
    const vis = [$("cart-fab"), $("cart-open")].find(x => seVe(x) && !(enDialogo && x === $("cart-fab")));
    const W = innerWidth, H = innerHeight;
    // destino: la bolsa visible; en el celular (o con la vista ampliada abierta) la esquina donde vive la bolsa
    const d = vis && !(enDialogo && W <= 900) ? vis.getBoundingClientRect() : { left: W - 74, top: H - 74, width: 58, height: 58 };
    const cont = boton.closest(".item, .ficha, .ficha-barra, dialog, li");
    const img = cont && cont.querySelector(".ph .main, .ficha-foto img, .fb-foto img, .mini img");
    const p = porNombre.get(nombre);
    const src = img ? img.currentSrc || img.src : p ? imgUrl(p.foto, 240) : "";
    if (!src) return;
    // origen: la foto si se ve al menos en buena parte; si no, el botón que se tocó
    const visible = r => { const alto = Math.min(r.bottom, H) - Math.max(r.top, 0), ancho = Math.min(r.right, W) - Math.max(r.left, 0); return alto > r.height * .55 && ancho > r.width * .55; };
    const ri = img && img.getBoundingClientRect();
    const usarFoto = ri && ri.width && visible(ri);
    const o = usarFoto ? ri : boton.getBoundingClientRect();
    const w0 = usarFoto ? Math.min(ri.width, 240) : 110, h0 = usarFoto ? Math.min(ri.height, 280) : 110;
    const lim = (v, a, b) => Math.min(Math.max(v, a), b);
    const cx = lim(o.left + o.width / 2, w0 / 2 + 12, W - w0 / 2 - 12), cy = lim(o.top + o.height / 2, h0 / 2 + 24, H - h0 / 2 - 24);
    const tx = d.left + d.width / 2, ty = d.top + d.height / 2;
    const J = 78;   // tamaño de la joya

    const v = document.createElement("div");
    v.className = "joya-vuela"; v.setAttribute("aria-hidden", "true");
    v.innerHTML = `<span class="jv-aro"></span><span class="jv-foto"><img src="${esc(src)}" alt=""></span><span class="jv-luz"></span>`;
    v.style.cssText = `left:0;top:0;width:${w0}px;height:${h0}px`;
    capa.appendChild(v);
    // si la capa (la vista ampliada) mueve el origen de «fixed», se corrige
    const r0 = v.getBoundingClientRect(), ox = r0.left, oy = r0.top;
    v.style.left = (cx - ox) + "px"; v.style.top = (cy - oy) + "px";

    const dx = tx - cx, dy = ty - cy;
    // el arco nunca se sale por arriba de la pantalla
    const altura = Math.max(0, Math.min(140, Math.max(60, Math.abs(dx) * .25), cy + dy * .5 - 60));
    const dur = 1150;
    const SOMBRA0 = "0 0 0 0 rgba(226,194,122,0),0 0 0 0 rgba(156,116,48,0),0 22px 44px -18px rgba(0,0,0,.5),0 0 0 rgba(226,194,122,0)";
    const SOMBRA1 = "0 0 0 3px #E2C27A,0 0 0 4.5px #9C7430,0 18px 36px -12px rgba(0,0,0,.55),0 0 26px rgba(226,194,122,.55)";
    const T = (x, y, s, r) => `translate(-50%,-50%) translate(${x}px,${y}px) rotate(${r}deg) scale(${s})`;
    v.animate([
      { width: w0 + "px", height: h0 + "px", borderRadius: "26px", transform: T(0, 0, 1, 0), boxShadow: SOMBRA0, offset: 0 },
      { width: J + "px", height: J + "px", borderRadius: "50%", transform: T(0, -18, 1.08, -8), boxShadow: SOMBRA1, offset: .3 },
      { width: J + "px", height: J + "px", borderRadius: "50%", transform: T(0, -10, 1, 6), offset: .4 },
      { width: J + "px", height: J + "px", borderRadius: "50%", transform: T(dx * .5, dy * .5 - altura, .78, -10), opacity: 1, offset: .7 },
      { width: J + "px", height: J + "px", borderRadius: "50%", transform: T(dx, dy, .3, 0), opacity: .55, offset: 1 }
    ], { duration: dur, easing: "cubic-bezier(.5,0,.25,1)", fill: "forwards" }).onfinish = () => {
      v.remove();
      if (vis && !enDialogo) { vis.classList.remove("recibe"); void vis.offsetWidth; vis.classList.add("recibe"); setTimeout(() => vis.classList.remove("recibe"), 700); }
    };
    v.querySelector(".jv-aro").animate([{ opacity: 0, transform: "translate(-50%,6px) scale(.4)" }, { opacity: 0, offset: .22 }, { opacity: 1, transform: "translate(-50%,0) scale(1)", offset: .34 }, { opacity: 1, transform: "translate(-50%,0) scale(1)" }], { duration: dur, fill: "forwards" });
    v.querySelector(".jv-luz").animate([{ opacity: 0 }, { opacity: 0, offset: .25 }, { opacity: 1, offset: .34 }, { opacity: .7 }], { duration: dur, fill: "forwards" });
    // destellos que van quedando en el camino
    [.42, .52, .62, .72, .82].forEach((f, i) => setTimeout(() => {
      const t = (f - .4) / .6, x = cx + dx * t, y = cy - 10 + (dy + 10) * t - altura * 4 * t * (1 - t) * .9;
      const c = document.createElement("span");
      c.className = "jv-destello"; c.setAttribute("aria-hidden", "true");
      c.innerHTML = '<svg><use href="#i-spark"/></svg>';
      c.style.left = (x - ox + (i % 2 ? 10 : -10)) + "px"; c.style.top = (y - oy + (i % 2 ? -8 : 8)) + "px";
      capa.appendChild(c);
      c.animate([{ opacity: 0, transform: "translate(-50%,-50%) scale(.3) rotate(0)" }, { opacity: 1, transform: "translate(-50%,-50%) scale(1) rotate(45deg)", offset: .35 }, { opacity: 0, transform: "translate(-50%,-50%) scale(.2) rotate(90deg)" }],
        { duration: 650, easing: "ease-out" }).onfinish = () => c.remove();
    }, dur * f));
  }

  /* control que va debajo de cada tarjeta y en el detalle */
  function control(nombre) {
    const c = cant(nombre);
    if (!c) return `<button type="button" class="cot-add" data-act="add"><svg aria-hidden="true"><use href="#i-bag"/></svg>Añadir a mi cotización</button>`;
    return `<div class="cot-on"><div class="cot-step" role="group" aria-label="Cantidad de ${esc(nombre)} en tu cotización">
        <button type="button" data-act="menos" aria-label="${c === 1 ? "Quitar de la cotización" : "Quitar una"}">${c === 1 ? '<svg aria-hidden="true"><use href="#i-trash"/></svg>' : "−"}</button>
        <output aria-live="polite">${c}</output>
        <button type="button" data-act="mas" aria-label="Añadir una" ${c >= MAX ? "disabled" : ""}>+</button></div>
        <span class="cot-lbl">${c >= MAX ? `Máximo ${MAX} por pieza` : "En tu cotización"}</span></div>`;
  }

  /* sugerencias: piezas disponibles del mismo tipo que lo elegido (o destacadas) */
  function sugerir() {
    const box = $("cart-sug"), ul = $("sug-lista");
    if (!items.length) { box.hidden = true; return; }
    const elegidos = new Set(items.map(i => i.nombre));
    const tipos = new Set(items.map(i => (porNombre.get(i.nombre) || {}).tipo));
    const libres = [...porNombre.values()].filter(p => !p.agotado && !elegidos.has(p.nombre));
    const orden = p => (tipos.has(p.tipo) ? 0 : 2) + (p.destacado ? 0 : 1);
    const lista = libres.sort((a, b) => orden(a) - orden(b)).slice(0, 3);
    box.hidden = !lista.length;
    ul.textContent = "";
    lista.forEach(p => {
      const li = document.createElement("li");
      li.innerHTML = `<div class="mini"><img src="${esc(imgUrl(p.foto, 120))}" alt=""></div>
        <span class="nom">${esc(p.nombre)}</span>
        <div class="cot sug-cot" data-n="${esc(p.nombre)}"></div>`;
      ul.appendChild(li);
    });
  }

  /* ----- datos de la clienta (se recuerdan en este navegador) ----- */
  const CLI = "joha-cliente";
  let ref = "";
  const campo = id => $(id).value.trim();
  const nuevaRef = () => "JH-" + Array.from(crypto.getRandomValues(new Uint8Array(5)), b => "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"[b % 32]).join("");
  function cargarCliente() {
    try {
      const c = JSON.parse(localStorage.getItem(CLI) || "{}");
      if (c.nombre) $("cli-nombre").value = c.nombre;
      if (c.celular) $("cli-celular").value = c.celular;
      if (c.ciudad) $("cli-ciudad").value = c.ciudad;
    } catch (e) {}
  }
  /* programa de beneficios: código de quien la recomendó (llega en ?ref=) y beneficios de la sesión «Soy cliente» */
  let beneficios = [];
  try {
    const r = new URLSearchParams(location.search).get("ref");
    if (r && /^JOHA-[A-Z0-9]{2,12}$/i.test(r)) localStorage.setItem("joha-ref", r.toUpperCase());
    const g = localStorage.getItem("joha-ref");
    if (g) $("cli-codigo").value = g;
  } catch (e) {}
  async function cargarBeneficios() {
    let sesion = false;
    try { sesion = localStorage.getItem("joha-cliente-sesion") === "1"; } catch (e) {}
    if (!sesion) return;
    try {
      const r = await fetch("/api/cliente/yo", { credentials: "same-origin" });
      if (!r.ok) { try { localStorage.removeItem("joha-cliente-sesion"); } catch (e) {} return; }
      const d = await r.json();
      beneficios = (d.beneficios || []).filter(b => b.estado === "disponible");
      $("cod-box").hidden = true;   // ya es clienta: el código de recomendación es para personas nuevas
      if (!beneficios.length) return;
      $("cli-ben").innerHTML = `<option value="">No usar ahora</option>` + beneficios.map(b => `<option value="${b.id}">${esc(b.titulo)} · ${esc(b.que)}</option>`).join("");
      $("bens-box").hidden = false;
      $("cli-ben").addEventListener("change", actualizarEnlace);
    } catch (e) {}
  }
  const beneficioElegido = () => beneficios.find(b => String(b.id) === $("cli-ben").value);
  const codigoRef = () => { const c = campo("cli-codigo").toUpperCase().replace(/\s+/g, ""); return $("cod-box").hidden || !/^JOHA-[A-Z0-9]{2,12}$/.test(c) ? "" : c; };
  function guardarCliente() {
    try { localStorage.setItem(CLI, JSON.stringify({ nombre: campo("cli-nombre"), celular: campo("cli-celular"), ciudad: campo("cli-ciudad") })); } catch (e) {}
  }
  const datosOk = () => ({
    "cli-nombre": campo("cli-nombre").length >= 2,
    "cli-celular": campo("cli-celular").replace(/\D/g, "").length >= 7,
    "cli-ciudad": campo("cli-ciudad").length >= 2
  });
  /* mientras corrige, se van quitando las marcas de error */
  function limpiarErrores() {
    if ($("cli-error").hidden) return;
    const ok = datosOk();
    Object.keys(ok).forEach(id => { if (ok[id]) $(id).setAttribute("aria-invalid", "false"); });
    if (Object.values(ok).every(Boolean) && $("cli-acepta").checked) $("cli-error").hidden = true;
  }
  function validarCliente() {
    const faltas = [];
    const marcar = (id, mal, texto) => { $(id).setAttribute("aria-invalid", mal); if (mal) faltas.push([id, texto]); };
    marcar("cli-nombre", campo("cli-nombre").length < 2, "tu nombre");
    marcar("cli-celular", campo("cli-celular").replace(/\D/g, "").length < 7, "un celular válido");
    marcar("cli-ciudad", campo("cli-ciudad").length < 2, "tu ciudad");
    const ok = $("cli-acepta").checked;
    const err = $("cli-error");
    if (!faltas.length && ok) { err.hidden = true; return true; }
    err.textContent = faltas.length
      ? "Para enviar tu cotización escribe " + faltas.map(f => f[1]).join(", ").replace(/, ([^,]*)$/, " y $1") + "."
      : "Marca la casilla de autorización para enviar tu cotización.";
    err.hidden = false;
    (faltas.length ? $(faltas[0][0]) : $("cli-acepta")).focus();
    return false;
  }
  /* El pedido queda registrado en el panel (Gestión → Pedidos). Si falla, WhatsApp sigue funcionando. */
  const T0 = Date.now();   // segundos desde que abrió la página (los bots envían al instante)
  function registrarPedido() {
    try {
      fetch("/api/pedidos", {
        method: "POST", keepalive: true,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ref, nombre: campo("cli-nombre"), celular: campo("cli-celular"), ciudad: campo("cli-ciudad"),
          nota: campo("cart-nota"), acepta: true, web: campo("cli-web"), seg: Math.round((Date.now() - T0) / 1000),
          regalo: $("cli-regalo").checked, regalo_msg: $("cli-regalo").checked ? campo("regalo-msg") : "",
          codigo: codigoRef(), beneficio: beneficioElegido() ? beneficioElegido().id : null,
          items: items.map(i => ({ id: (porNombre.get(i.nombre) || {}).id, cant: i.cant }))
        })
      }).catch(() => {});
    } catch (e) {}
  }

  function subtotal() {
    let total = 0, antes = 0, sinPrecio = 0;
    items.forEach(i => {
      const x = precioDe(porNombre.get(i.nombre));
      if (!x) { sinPrecio++; return; }
      total += x.ahora * i.cant; antes += (x.antes || x.ahora) * i.cant;
    });
    return { total, ahorro: antes - total, sinPrecio };
  }
  /* mensaje de WhatsApp con el estilo JOHA, en la voz de la clienta */
  function mensaje() {
    const sub = subtotal();
    const lineas = items.map(i => {
      const p = porNombre.get(i.nombre), x = precioDe(p);
      return `${emojiPieza(i.nombre)} ${i.cant} × ${i.nombre}` + (x ? ` — ${pesos(x.ahora * i.cant)}` : " — por cotizar");
    });
    const nota = campo("cart-nota"), nombre = campo("cli-nombre"), ciudad = campo("cli-ciudad");
    const raya = "━━━━━━━━━━━━━━━━━━";
    const total = !sub.total ? ""
      : `\n\n${raya}\n*${sub.sinPrecio ? "SUBTOTAL" : "TOTAL"}: ${pesos(sub.total)} COP*${sub.sinPrecio ? "\n_(más las piezas por cotizar)_" : ""}\n${raya}`;
    const regalo = $("cli-regalo").checked ? `\n\n🎁 *Es para regalo*` + (campo("regalo-msg") ? `\nMensaje: «${campo("regalo-msg")}»` : "") : "";
    return `🌸✨ *JOHA – NUEVA COTIZACIÓN* ✨🌸\n\n¡Hola, JOHA! 💕\n` +
      (nombre ? `Soy *${nombre}*${ciudad ? ` (${ciudad})` : ""}. ` : "") + "Me gustaría cotizar estas piezas:" +
      (ref ? `\n\n*PEDIDO: ${ref}*` : "") +
      `\n\n${lineas.join("\n")}` + total +
      (nota ? `\n\n📝 *Nota:* ${nota}` : "") + regalo +
      (beneficioElegido() ? `\n\n✨ *Quiero usar mi beneficio:* ${beneficioElegido().titulo} (${beneficioElegido().que})` : "") +
      (codigoRef() ? `\n\n💌 *Me recomendó:* ${codigoRef()}` : "") +
      `\n\n${sub.total && !sub.sinPrecio ? "¿Me confirmas disponibilidad, formas de pago y entrega? 💕" : "¿Me confirmas precio, disponibilidad y entrega? 💕"}` +
      `\n\n🌹 *JOHA – Brilla con tu esencia.*`;
  }
  function actualizarEnlace() { $("cart-enviar").href = waLink(mensaje()); }

  // ¿el elemento se ve? (offsetParent no sirve con position:fixed, como la bolsa flotante)
  const seVe = x => !!x && x.getClientRects().length > 0 && getComputedStyle(x).visibility !== "hidden" && x.getBoundingClientRect().width > 0;
  /* recordatorio: si hay piezas en la cotización, la bolsa hace un «pop» de vez en cuando
     (cada ~25 s, solo con la página a la vista, sin ventanas abiertas y si no se está tocando nada).
     Una vez por visita sale además una burbuja «Tu cotización te espera». */
  let ultimoToque = Date.now(), burbujaVista = false;
  try { burbujaVista = sessionStorage.getItem("joha-burbuja") === "1"; } catch (e) {}
  ["pointerdown", "keydown", "scroll", "touchstart"].forEach(ev => addEventListener(ev, () => { ultimoToque = Date.now(); }, { passive: true }));
  function recordar() {
    if (!activo || !total() || document.hidden || Date.now() - ultimoToque < 4000) return;
    if (document.querySelector("dialog[open]")) return;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const b = [$("cart-fab"), $("cart-open")].find(x => seVe(x));
    if (!b) return;
    b.classList.remove("recuerda"); void b.offsetWidth; b.classList.add("recuerda");
    setTimeout(() => b.classList.remove("recuerda"), 1300);
    if (!burbujaVista && Date.now() - inicioPagina > 40000) {
      burbujaVista = true;
      try { sessionStorage.setItem("joha-burbuja", "1"); } catch (e) {}
      const r = b.getBoundingClientRect(), n = total();
      const t = document.createElement("button");
      t.type = "button"; t.className = "burbuja-cot";
      t.innerHTML = `Tu cotización te espera <b>${piezas(n)}</b>`;
      const abajo = r.top < innerHeight / 2;
      t.style.cssText = abajo ? `top:${r.bottom + 12}px;right:${Math.max(12, innerWidth - r.right - 8)}px` : `bottom:${innerHeight - r.top + 12}px;right:${Math.max(12, innerWidth - r.right - 8)}px`;
      t.classList.add(abajo ? "abajo" : "arriba");
      t.addEventListener("click", () => { t.remove(); abrirCajon(); });
      document.body.appendChild(t);
      setTimeout(() => { t.classList.add("fuera"); setTimeout(() => t.remove(), 400); }, 5200);
    }
  }
  const inicioPagina = Date.now();
  setInterval(recordar, 25000);

  function pintar(animar) {
    if (!activo) return;
    const n = total(), c = $("cart-count");
    c.textContent = n; c.hidden = n === 0;
    if (animar && n) { c.classList.remove("pop"); void c.offsetWidth; c.classList.add("pop"); }
    const etiqueta = n ? `Mi cotización: ${piezas(n)}` : "Mi cotización: vacía";
    $("cart-open").setAttribute("aria-label", etiqueta);
    $("cart-fab").setAttribute("aria-label", etiqueta);
    const fc = $("fab-count");
    fc.textContent = n; fc.hidden = n === 0;
    if (animar && n) { fc.classList.remove("pop"); void fc.offsetWidth; fc.classList.add("pop"); }
    sugerir();
    document.querySelectorAll(".cot[data-n]").forEach(el => {
      el.innerHTML = el.classList.contains("sug-cot") ? control(el.dataset.n).replace("Añadir a mi cotización", "Añadir") : control(el.dataset.n);
    });

    const ul = $("cart-lista");
    ul.textContent = "";
    items.forEach(i => {
      const p = porNombre.get(i.nombre);
      const li = document.createElement("li");
      li.className = "linea";
      li.innerHTML = `<div class="mini"><img src="${esc(imgUrl(p.foto, 160))}" alt=""></div>
        <div><h3>${esc(p.nombre)}</h3><span class="cat">${esc(CAT[p.tipo] || "")}</span>${precioDe(p) ? `<p class="precio">${htmlPrecio(p)}</p>` : ""}</div>
        <div class="der">
          <div class="cant" role="group" aria-label="Cantidad de ${esc(p.nombre)}">
            <button type="button" class="menos" aria-label="Quitar una" ${i.cant <= 1 ? "disabled" : ""}>−</button><output>${i.cant}</output><button type="button" class="mas" aria-label="Añadir una" ${i.cant >= MAX ? "disabled" : ""}>+</button></div>
          <button type="button" class="borrar" aria-label="Quitar ${esc(p.nombre)} de la cotización"><svg aria-hidden="true"><use href="#i-trash"/></svg></button>
        </div>`;
      li.querySelector(".menos").addEventListener("click", () => cambiar(i.nombre, -1));
      li.querySelector(".mas").addEventListener("click", () => cambiar(i.nombre, +1));
      li.querySelector(".borrar").addEventListener("click", () => quitar(i.nombre));
      ul.appendChild(li);
    });
    const vacia = items.length === 0;
    $("cart-vacia").hidden = !vacia;
    $("cart-nota-box").hidden = vacia;
    $("cart-pie").hidden = vacia;
    const sub = subtotal();
    $("cart-subtotal").hidden = vacia || !sub.total;
    $("cart-sub").textContent = pesos(sub.total);
    $("cart-ahorro").textContent = sub.ahorro > 0 ? `Ahorras ${pesos(sub.ahorro)}` : "";
    $("cart-resumen").textContent = vacia ? "" : !sub.total ? `${piezas(n)} en tu cotización. Te confirmamos precio y disponibilidad por WhatsApp.`
      : sub.sinPrecio ? `${piezas(n)} en tu cotización. ${sub.sinPrecio === 1 ? "Una pieza no tiene" : `${sub.sinPrecio} piezas no tienen`} precio publicado: te lo confirmamos por WhatsApp, junto con la disponibilidad y el envío.`
      : `${piezas(n)} en tu cotización. Te confirmamos disponibilidad y envío por WhatsApp.`;
    actualizarEnlace();
  }

  let avisoTimer = null;
  function aviso(texto, accion, alHacer) {
    const el = $("aviso");
    el.querySelector("span").textContent = texto;
    const b = el.querySelector("button");
    b.textContent = accion; b.hidden = !accion;
    b.onclick = () => { alHacer && alHacer(); ocultar(); };
    el.hidden = false;
    requestAnimationFrame(() => el.classList.add("in"));
    clearTimeout(avisoTimer);
    avisoTimer = setTimeout(ocultar, 10000);
    function ocultar() { el.classList.remove("in"); clearTimeout(avisoTimer); setTimeout(() => { el.hidden = true; }, 250); }
  }

  function abrirCajon() {
    dispatchEvent(new Event("joha:revisar"));   // antes de enviar, existencias y precios al día
    const d = $("cart");
    if (lb.open) lb.close();
    d.showModal();
    requestAnimationFrame(() => requestAnimationFrame(() => d.classList.add("in")));
  }
  function cerrarCajon() {
    const d = $("cart");
    if (!d.open) return;
    d.classList.remove("in");
    const fin = () => { d.removeEventListener("transitionend", fin); if (!d.classList.contains("in")) d.close(); };
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) d.close();
    else { d.addEventListener("transitionend", fin); setTimeout(fin, 500); }
  }

  // piezas que se agotaron mientras estaban en la cotización: salen de ella (devuelve sus nombres)
  function quitarAgotadas() {
    const fuera = items.filter(i => { const p = porNombre.get(i.nombre); return !p || p.agotado; }).map(i => i.nombre);
    if (fuera.length) { items = items.filter(i => !fuera.includes(i.nombre)); guardar(); }
    pintar(false);
    return fuera;
  }

  return { iniciar, pintar, aviso, quitarAgotadas, activo: () => activo };
})();

/* ---------- catálogo: Mujer | Hombre, filtros por tipo y páginas de 12 ---------- */
const POR_PAGINA = 12;
let visiblesDisp = 0;
const LINEAS_TODAS = [{ slug: "mujer", nombre: "Mujer" }, { slug: "hombre", nombre: "Hombre" }, { slug: "premium", nombre: "Premium" }];
let LINEAS = [LINEAS_TODAS[0]];     // las que tienen piezas
const Catalogo = {
  todos: [],
  para: "mujer",
  tipo: "todo",
  material: "todo",
  busca: "",
  orden: "recomendado",
  solo: false,
  pagina: 1
};
// «Unisex» aparece en los dos catálogos; si una pieza no dice para quién, es de Mujer.
const paraDe = p => (p.para === "hombre" || p.para === "unisex" ? p.para : "mujer");
// La línea Premium reúne todas las piezas de oro y plata; además salen en Mujer u Hombre con su insignia.
const enLinea = (p, linea) => linea === "premium" ? !!p.premium : (paraDe(p) === linea || paraDe(p) === "unisex");
const etiquetaPremium = p => "Premium" + (p.material && p.material !== "rodio" ? " · " + MATERIAL[p.material] : "");
const subtitulo = p => [CAT[p.tipo], MATERIAL[p.material]].filter(Boolean).join(" · ");

/* varias fotos en la tarjeta: en computador la segunda aparece al pasar el mouse;
   en el celular se desliza con el dedo entre todas (puntos abajo); un toque abre la pieza */
function fotosTarjeta(li, p) {
  const caja = li.querySelector(".tarjeta"), btn = li.querySelector(".open");
  const fotos = p.fotos.slice(0, 6);
  const capa = document.createElement("div");
  capa.className = "ph ph-2"; capa.setAttribute("aria-hidden", "true");
  capa.innerHTML = `<img class="fill" alt="" loading="lazy" decoding="async"><img class="main" alt="" loading="lazy" decoding="async">`;
  caja.appendChild(capa);
  const puntos = document.createElement("span");
  puntos.className = "ph-puntos"; puntos.setAttribute("aria-hidden", "true");
  puntos.innerHTML = fotos.map((_, i) => `<i${i ? "" : ' class="on"'}></i>`).join("");
  caja.appendChild(puntos);
  let actual = 0;
  const mostrar = i => {
    actual = (i + fotos.length) % fotos.length;
    puntos.querySelectorAll("i").forEach((x, k) => x.classList.toggle("on", k === actual));
    if (actual === 0) { caja.classList.remove("ver-2"); return; }
    const u = imgUrl(fotos[actual], 700);
    capa.querySelectorAll("img").forEach(im => { if (im.getAttribute("src") !== u) im.src = u; });
    caja.classList.add("ver-2");
  };
  if (window.matchMedia("(hover:hover) and (pointer:fine)").matches) {
    btn.addEventListener("mouseenter", () => mostrar(1));
    btn.addEventListener("mouseleave", () => mostrar(0));
    btn.addEventListener("focus", () => mostrar(0));
    return;
  }
  let x0 = 0, y0 = 0, t0 = 0;
  btn.addEventListener("touchstart", e => { const t = e.touches[0]; x0 = t.clientX; y0 = t.clientY; t0 = Date.now(); }, { passive: true });
  btn.addEventListener("touchend", e => {
    const t = e.changedTouches[0], dx = t.clientX - x0, dy = t.clientY - y0;
    if (Math.abs(dx) > 34 && Math.abs(dx) > Math.abs(dy) * 1.4 && Date.now() - t0 < 700) {
      btn._deslizo = true; setTimeout(() => { btn._deslizo = false; }, 450);
      mostrar(actual + (dx < 0 ? 1 : -1));
    }
  }, { passive: true });
}

function itemCatalogo(p) {
  const li = document.createElement("li");
  li.className = "item" + (p.agotado ? " agotado" : "");
  li.dataset.c = p.tipo;
  li.dataset.id = p.id;
  li.innerHTML = `<button type="button" class="open" aria-label="Ver ${esc(p.nombre)}${p.agotado ? ", agotado" : ""}">
    <div class="tarjeta">${p.agotado ? '<span class="badge">Agotado</span>' : esNuevo(p) ? '<span class="badge nuevo">Nuevo</span>' : ""}${p.premium ? `<span class="badge-prem${p.material === "plata" ? " plata" : ""}">${esc(etiquetaPremium(p))}</span>` : ""}${ph(p.foto, p.nombre + ", JOHA", 700, true)}${(p.fotos || []).length > 1 ? `<span class="mas-fotos">${p.fotos.length} fotos</span>` : ""}</div>
    <h3>${esc(p.nombre)}</h3><span class="cat">${esc(subtitulo(p))}</span>${MOSTRAR_PRECIOS ? `<p class="precio">${htmlPrecio(p)}</p>` : ""}</button>`;
  const abrirBtn = li.querySelector(".open");
  abrirBtn.addEventListener("click", e => { if (abrirBtn._deslizo) { e.preventDefault(); abrirBtn._deslizo = false; return; } abrir(p); });
  if ((p.fotos || []).length > 1) fotosTarjeta(li, p);
  if (!p.agotado) {
    const cot = document.createElement("div");
    cot.className = "cot cart-ui";
    cot.dataset.n = p.nombre;
    li.appendChild(cot);
  } else {
    const ag = document.createElement("a");
    ag.className = "avisame";
    ag.href = waLink(msgAviso(p)); ag.target = "_blank"; ag.rel = "noopener";
    ag.innerHTML = `<svg aria-hidden="true"><use href="#i-bell"/></svg>Avísame cuando vuelva`;
    ag.setAttribute("aria-label", `Avísame cuando vuelva ${p.nombre}`);
    ag.addEventListener("click", () => registrarAviso(p));
    li.appendChild(ag);
  }
  return li;
}

/* selector deslizante Mujer | Hombre | Premium (solo las líneas que tienen piezas) */
function pintarLineas() {
  const box = $("lineas");
  LINEAS = LINEAS_TODAS.filter(l => l.slug === "mujer" || Catalogo.todos.some(p =>
    l.slug === "premium" ? p.premium : paraDe(p) !== "mujer"));
  if (!LINEAS.some(l => l.slug === Catalogo.para)) Catalogo.para = "mujer";
  box.hidden = LINEAS.length < 2;
  if (LINEAS.length < 2) return;
  box.style.setProperty("--n", LINEAS.length);
  box.innerHTML = `<span class="lineas-ind" aria-hidden="true"></span>` + LINEAS.map(l =>
    `<button type="button" role="tab" data-l="${l.slug}" aria-selected="${l.slug === Catalogo.para}">${l.nombre}</button>`).join("");
  box.querySelectorAll("button").forEach(b => b.addEventListener("click", () => cambiarLinea(b.dataset.l)));
  box.addEventListener("keydown", e => {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
    const n = vecina(e.key === "ArrowRight" ? 1 : -1, true);
    cambiarLinea(n); box.querySelector(`[data-l="${n}"]`).focus();
  });
}
function marcarLinea() {
  const box = $("lineas");
  box.dataset.activa = Catalogo.para;
  box.style.setProperty("--i", Math.max(0, LINEAS.findIndex(l => l.slug === Catalogo.para)));
}
function vecina(paso, ciclico) {
  const i = LINEAS.findIndex(l => l.slug === Catalogo.para);
  const k = ciclico ? (i + paso + LINEAS.length) % LINEAS.length : Math.min(LINEAS.length - 1, Math.max(0, i + paso));
  return LINEAS[k].slug;
}

/* filtros: tipo (Aretes, Cadenas…) y material (Rodio, Plata, Baño en oro), según la línea elegida */
function botonesFiltro(box, opciones, actual, alElegir) {
  box.innerHTML = `<button type="button" data-f="todo" aria-pressed="${actual === "todo"}">${box.dataset.todo || "Todo"}</button>` +
    opciones.map(o => `<button type="button" data-f="${esc(o.slug)}" aria-pressed="${actual === o.slug}">${esc(o.nombre)}</button>`).join("");
  box.hidden = opciones.length < 2;
  box.querySelectorAll("button").forEach(b => b.addEventListener("click", () => {
    box.querySelectorAll("button").forEach(x => x.setAttribute("aria-pressed", x === b));
    alElegir(b.dataset.f);
  }));
}
function pintarFiltros() {
  const deLinea = Catalogo.todos.filter(p => enLinea(p, Catalogo.para));
  const tipos = TIPOS.filter(t => deLinea.some(p => p.tipo === t.slug));
  const mats = ["rodio", "plata", "oro"].filter(m => deLinea.some(p => p.material === m)).map(m => ({ slug: m, nombre: MATERIAL[m] }));
  if (Catalogo.tipo !== "todo" && !tipos.some(o => o.slug === Catalogo.tipo)) Catalogo.tipo = "todo";
  if (Catalogo.material !== "todo" && !mats.some(o => o.slug === Catalogo.material)) Catalogo.material = "todo";
  botonesFiltro(document.querySelector(".filters"), tipos, Catalogo.tipo, v => { Catalogo.tipo = v; Catalogo.pagina = 1; pintarCatalogo(); });
  botonesFiltro($("filtro-mat"), mats, Catalogo.material, v => { Catalogo.material = v; Catalogo.pagina = 1; pintarCatalogo(); });
}

const palabras = () => norm(Catalogo.busca).split(/\s+/).filter(Boolean);
const coincide = (p, q) => !q.length || q.every(w => p._txt.includes(w));
function ordenar(lista) {
  const o = Catalogo.orden, ag = p => (p.agotado ? 1 : 0);
  return lista.slice().sort((a, b) => {
    if (o === "nombre") return ag(a) - ag(b) || a.nombre.localeCompare(b.nombre, "es");
    if (o === "precio-asc" || o === "precio-desc") {
      const pa = a.precio > 0 ? a.precio : null, pb = b.precio > 0 ? b.precio : null;
      if (pa === null || pb === null) return (pa === null) - (pb === null) || a._i - b._i;   // sin precio al final
      return ag(a) - ag(b) || (o === "precio-asc" ? pa - pb : pb - pa);
    }
    if (o === "nuevos") return ag(a) - ag(b) || (b.fecha || "").localeCompare(a.fecha || "") || a._i - b._i;
    // recomendados: disponibles primero, luego las nuevas, luego el orden del panel
    return ag(a) - ag(b) || (esNuevo(b) ? 1 : 0) - (esNuevo(a) ? 1 : 0) || a._i - b._i;
  });
}
function visibles() {
  const q = palabras();
  return ordenar(Catalogo.todos.filter(p => enLinea(p, Catalogo.para) &&
    (Catalogo.tipo === "todo" || p.tipo === Catalogo.tipo) &&
    (Catalogo.material === "todo" || p.material === Catalogo.material) &&
    (!Catalogo.solo || !p.agotado) && coincide(p, q)));
}

/* catálogo con paginación numerada; en /catalogo/ el estado (línea, filtros, búsqueda, página) va en la dirección */
const EN_CATALOGO = document.documentElement.dataset.pagina === "catalogo";
function pintarCatalogo(direccion, historial) {
  const grid = $("grid");
  const lista = visibles();
  const paginas = Math.max(1, Math.ceil(lista.length / POR_PAGINA));
  Catalogo.pagina = Math.min(Math.max(1, Catalogo.pagina), paginas);
  const desde = (Catalogo.pagina - 1) * POR_PAGINA, hasta = desde + POR_PAGINA;

  document.querySelector(".catalog").dataset.para = Catalogo.para;
  grid.textContent = ""; grid.removeAttribute("aria-busy");
  if (!Catalogo.todos.length) {
    grid.innerHTML = `<li class="vacio">Estamos actualizando el catálogo. Escríbenos por WhatsApp y te mostramos las piezas disponibles.</li>`;
  } else if (!lista.length) {
    grid.innerHTML = `<li class="vacio"></li>`;
    pintarVacio(grid.firstChild);
  } else {
    lista.slice(desde, hasta).forEach(p => grid.appendChild(itemCatalogo(p)));
  }
  if (direccion) {
    grid.classList.remove("ent-izq", "ent-der");
    void grid.offsetWidth;
    grid.classList.add(direccion > 0 ? "ent-der" : "ent-izq");
  }
  visiblesDisp = lista.filter(p => !p.agotado).length;
  pintarPaginas(paginas, lista.length);
  guardarURL(historial === "push");
  if (typeof Carrito !== "undefined" && Carrito.activo()) Carrito.pintar(false);
}

/* sin resultados: explica por qué y ofrece salidas */
function pintarVacio(li) {
  const q = palabras(), filtrado = q.length || Catalogo.solo || Catalogo.tipo !== "todo" || Catalogo.material !== "todo";
  if (!filtrado) { li.textContent = "Pronto tendremos piezas aquí. Escríbenos por WhatsApp y te contamos qué llega."; return; }
  li.innerHTML = `<span>${q.length ? `No encontramos «${esc(Catalogo.busca.trim())}»` : "No hay piezas con estos filtros"}${Catalogo.solo ? " entre las disponibles" : ""}.</span><div class="vacio-acc"></div>`;
  const acc = li.querySelector(".vacio-acc");
  const boton = (texto, fn) => { const b = document.createElement("button"); b.type = "button"; b.textContent = texto; b.addEventListener("click", fn); acc.appendChild(b); };
  // ¿hay resultados en otra línea?
  if (q.length) LINEAS.filter(l => l.slug !== Catalogo.para).forEach(l => {
    const n = Catalogo.todos.filter(p => enLinea(p, l.slug) && coincide(p, q) && (!Catalogo.solo || !p.agotado)).length;
    if (n) boton(`Ver ${n} en ${l.nombre}`, () => cambiarLinea(l.slug));
  });
  boton("Quitar filtros", () => {
    Catalogo.busca = ""; $("buscar").value = ""; Catalogo.solo = false; $("solo-disp").checked = false;
    Catalogo.tipo = "todo"; Catalogo.material = "todo"; Catalogo.pagina = 1;
    pintarFiltros(); pintarCatalogo();
  });
  const wa = document.createElement("a");
  wa.href = waLink(`${MSG}${q.length ? `\nBusco: ${Catalogo.busca.trim()}` : ""}`); wa.target = "_blank"; wa.rel = "noopener";
  wa.textContent = "Preguntar por WhatsApp";
  acc.appendChild(wa);
}

function pintarPaginas(paginas, total) {
  const nav = $("paginas");
  const disp = visiblesDisp, a = Catalogo.pagina;
  const desde = total ? (a - 1) * POR_PAGINA + 1 : 0, hasta = Math.min(total, a * POR_PAGINA);
  $("cat-cuenta").textContent = !total ? "" : paginas > 1
    ? `${desde}–${hasta} de ${total} piezas · página ${a} de ${paginas}`
    : `${total} ${total === 1 ? "pieza" : "piezas"}` + (disp < total ? ` · ${disp} ${disp === 1 ? "disponible" : "disponibles"}` : "");
  nav.hidden = paginas < 2;
  if (paginas < 2) { nav.innerHTML = ""; return; }
  // números visibles: 1 … a-1 a a+1 … última (en celular, menos)
  const corto = innerWidth < 520;
  const nums = [...new Set([1, corto ? a : a - 1, a, corto ? a : a + 1, paginas])].filter(n => n >= 1 && n <= paginas).sort((x, y) => x - y);
  let html = `<button type="button" class="pg-flecha pg-ant" data-p="${a - 1}" ${a === 1 ? "disabled" : ""}><span aria-hidden="true">‹</span> Anterior</button><div class="pg-nums">`;
  nums.forEach((n, k) => {
    if (k && n - nums[k - 1] > 1) html += `<span class="pg-sep" aria-hidden="true">…</span>`;
    html += `<button type="button" data-p="${n}" aria-label="Página ${n}"${n === a ? ' aria-current="page"' : ""}>${n}</button>`;
  });
  html += `</div><button type="button" class="pg-flecha pg-sig" data-p="${a + 1}" ${a === paginas ? "disabled" : ""}>Siguiente <span aria-hidden="true">›</span></button>`;
  nav.innerHTML = html;
  nav.querySelectorAll("button").forEach(b => b.addEventListener("click", () => irAPagina(+b.dataset.p)));
}

function irAPagina(n) {
  const antes = Catalogo.pagina;
  if (n === antes) return;
  Catalogo.pagina = n;
  pintarCatalogo(n > antes ? 1 : -1, "push");
  // al cambiar de página, se vuelve al inicio de la lista (justo debajo de los filtros)
  const ancla = document.querySelector(".cat-bar") || $("catalogo");
  const top = ancla.getBoundingClientRect().top + window.scrollY - 84;
  if (window.scrollY > top) window.scrollTo({ top, behavior: reduceMov.matches ? "auto" : "smooth" });
  const actual = $("paginas").querySelector('[aria-current="page"]');
  if (actual) actual.focus({ preventScroll: true });
}

/* dirección de /catalogo/: ?para=hombre&tipo=aretes&material=oro&q=cruz&orden=nuevos&solo=1&pagina=2 */
function guardarURL(nuevaEntrada) {
  if (!EN_CATALOGO) return;
  const u = new URL(location.href);
  const poner = (k, v, def) => { if (v && v !== def) u.searchParams.set(k, v); else u.searchParams.delete(k); };
  poner("para", Catalogo.para, "mujer"); poner("tipo", Catalogo.tipo, "todo"); poner("material", Catalogo.material, "todo");
  poner("q", (Catalogo.busca || "").trim(), ""); poner("orden", Catalogo.orden, "recomendado");
  poner("solo", Catalogo.solo ? "1" : "", ""); poner("pagina", String(Catalogo.pagina), "1");
  if (u.href === location.href) return;
  try { history[nuevaEntrada ? "pushState" : "replaceState"](null, "", u); } catch (e) {}
}
function leerURL() {
  if (!EN_CATALOGO) return;
  const q = new URL(location.href).searchParams;
  Catalogo.tipo = q.get("tipo") || "todo";
  Catalogo.material = q.get("material") || "todo";
  Catalogo.busca = (q.get("q") || "").slice(0, 40); $("buscar").value = Catalogo.busca;
  const o = q.get("orden"); Catalogo.orden = o && $("orden").querySelector(`option[value="${CSS.escape(o)}"]`) ? o : "recomendado"; $("orden").value = Catalogo.orden;
  if (q.has("solo")) { Catalogo.solo = q.get("solo") === "1"; $("solo-disp").checked = Catalogo.solo; }
  Catalogo.pagina = Math.max(1, parseInt(q.get("pagina"), 10) || 1);
}
addEventListener("popstate", () => {
  if (!EN_CATALOGO || !Catalogo.todos.length) return;
  const para = new URL(location.href).searchParams.get("para") || "mujer";
  if (para !== Catalogo.para && LINEAS.some(l => l.slug === para)) { Catalogo.para = para; aplicarLinea(para); marcarLinea(); }
  leerURL(); pintarFiltros(); pintarCatalogo(0, "nada");
});

function cambiarLinea(linea) {
  if (linea === Catalogo.para || !LINEAS.some(l => l.slug === linea)) return;
  const dir = LINEAS.findIndex(l => l.slug === linea) > LINEAS.findIndex(l => l.slug === Catalogo.para) ? 1 : -1;
  Catalogo.para = linea; Catalogo.pagina = 1; Catalogo.tipo = "todo"; Catalogo.material = "todo";
  aplicarLinea(linea);
  pintarRuleta(null, null, linea);
  marcarLinea();
  $("lineas").querySelectorAll("button").forEach(b => b.setAttribute("aria-selected", b.dataset.l === linea));
  try {
    const u = new URL(location.href);
    if (linea === "mujer") u.searchParams.delete("para"); else u.searchParams.set("para", linea);
    history.replaceState(null, "", u);
  } catch (e) {}
  pintarFiltros();
  pintarCatalogo(dir);
}

/* deslizar el dedo a los lados sobre el catálogo cambia de línea */
function gestoLineas() {
  const zona = $("grid");
  let x0 = null, y0 = null;
  zona.addEventListener("touchstart", e => {
    // sobre la foto de una pieza con varias fotos, deslizar cambia de foto, no de línea
    const tj = e.target.closest && e.target.closest(".tarjeta");
    if (tj && tj.querySelector(".ph-puntos")) { x0 = null; return; }
    const t = e.touches[0]; x0 = t.clientX; y0 = t.clientY;
  }, { passive: true });
  zona.addEventListener("touchend", e => {
    if (x0 === null || $("lineas").hidden) return;
    const t = e.changedTouches[0], dx = t.clientX - x0, dy = t.clientY - y0;
    x0 = null;
    if (Math.abs(dx) > 70 && Math.abs(dx) > Math.abs(dy) * 1.6) cambiarLinea(vecina(dx < 0 ? 1 : -1, false));
  }, { passive: true });
}

/* colores de toda la página según la línea */
const FRASES = { mujer: null, hombre: "Accesorios para él, con carácter y acabado en espejo.", premium: "Joyas en plata y baño en oro para los momentos que perduran." };
const RODIO = { base: null, premium: "Línea Premium: plata y baño en oro." };
const COLOR_BARRA = { mujer: "#2a141b", hombre: "#0e0d0c", premium: "#0b0f17" };
function aplicarLinea(linea) {
  const root = document.documentElement;
  const lede = document.querySelector('[data-t="portada.texto"]');
  if (lede) {
    if (FRASES.mujer === null) FRASES.mujer = lede.textContent;
    lede.textContent = FRASES[linea] || FRASES.mujer;
  }
  const rodio = document.querySelector('[data-t="portada.rodio"]');
  if (rodio) {
    if (RODIO.base === null) RODIO.base = rodio.textContent;
    rodio.textContent = linea === "premium" ? RODIO.premium : RODIO.base;
  }
  if (linea === "mujer") delete root.dataset.linea; else root.dataset.linea = linea;
  const m = document.querySelector('meta[name="theme-color"]');
  if (m) m.content = COLOR_BARRA[linea] || COLOR_BARRA.mujer;
}

function iniciarCatalogo(productos) {
  productos.forEach((p, i) => {
    p._i = i;
    p._txt = norm([p.nombre, CAT[p.tipo], MATERIAL[p.material], p.premium ? "premium" : "", { mujer: "mujer", hombre: "hombre", unisex: "unisex mujer hombre" }[paraDe(p)]].join(" "));
  });
  Catalogo.todos = productos;
  herramientas();
  let pedida = null;
  try { pedida = new URL(location.href).searchParams.get("para"); } catch (e) {}
  if (pedida === "hombre" || pedida === "premium") Catalogo.para = pedida;
  pintarLineas();                      // si esa línea no tiene piezas, vuelve a Mujer
  aplicarLinea(Catalogo.para);
  marcarLinea();
  leerURL();
  pintarFiltros();
  pintarCatalogo(0, "nada");
  gestoLineas();
}

/* buscar, ordenar y «solo disponibles» */
function herramientas() {
  const inp = $("buscar");
  let t = null;
  inp.addEventListener("input", () => {
    clearTimeout(t);
    t = setTimeout(() => { Catalogo.busca = inp.value; Catalogo.pagina = 1; pintarCatalogo(); }, 160);
  });
  inp.addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); inp.blur(); } });
  $("orden").addEventListener("change", e => { Catalogo.orden = e.target.value; Catalogo.pagina = 1; pintarCatalogo(); });
  $("solo-disp").addEventListener("change", e => {
    Catalogo.solo = e.target.checked; Catalogo.pagina = 1; pintarCatalogo();
    try { localStorage.setItem("joha-solo-disp", Catalogo.solo ? "1" : ""); } catch (e) {}
  });
  try { Catalogo.solo = localStorage.getItem("joha-solo-disp") === "1"; } catch (e) {}
  $("solo-disp").checked = Catalogo.solo;
  if (!Catalogo.todos.some(p => p.fecha)) $("orden").querySelector('[value="nuevos"]').remove();
}
/* ?pieza=<id>: abre directo la vista ampliada de esa pieza */
function abrirPiezaDeEnlace() {
  let id = null;
  try { id = new URL(location.href).searchParams.get("pieza"); } catch (e) {}
  if (!id) return;
  const p = Catalogo.todos.find(x => x.id === id);
  if (!p) { marcarUrlPieza(null); return; }
  if (!enLinea(p, Catalogo.para)) {
    const l = p.premium && LINEAS.some(x => x.slug === "premium") ? "premium" : paraDe(p) === "hombre" ? "hombre" : "mujer";
    if (LINEAS.some(x => x.slug === l)) cambiarLinea(l);
  }
  abrir(p);
}

/* ---------- ruleta de la portada ---------- */
const Ruleta = { timer: null, ms: 4000, cards: [], cur: 0, todos: [], conf: {}, iniciada: false };
const reduceRuleta = matchMedia("(prefers-reduced-motion: reduce)");
function ruletaLayout() {
  const n = Ruleta.cards.length;
  Ruleta.cards.forEach((c, k) => {
    const off = (k - Ruleta.cur + n) % n;   // 0 centro, 1 derecha, n-1 izquierda, resto escondidas
    const pos = off === 0 ? "center" : (off === 1 && n > 1) ? "right" : (off === n - 1 && n > 2) ? "left" : "hidden";
    c.dataset.pos = pos;
    c.setAttribute("aria-hidden", pos !== "center");
  });
}
function ruletaPlay() {
  // Gira siempre (también con el mouse encima). Con «reducir movimiento» cambia con un fundido.
  if (Ruleta.cards.length > 1 && !Ruleta.timer && !document.hidden)
    Ruleta.timer = setInterval(() => { Ruleta.cur = (Ruleta.cur + 1) % Ruleta.cards.length; ruletaLayout(); },
      reduceRuleta.matches ? Math.max(Ruleta.ms, 5000) : Ruleta.ms);
}
function ruletaStop() { clearInterval(Ruleta.timer); Ruleta.timer = null; }

/* Muestra las piezas destacadas de la línea elegida (Mujer u Hombre). */
function pintarRuleta(productos, conf, linea) {
  if (productos) Ruleta.todos = productos;
  if (conf) Ruleta.conf = conf || {};
  linea = linea || "mujer";
  conf = Ruleta.conf;
  const disponibles = Ruleta.todos.filter(p => !p.agotado && enLinea(p, linea));
  let lista;
  const propias = (Array.isArray(conf.fotos) ? conf.fotos : [])
    .filter(f => f && imgUrl(f.foto, 10))
    .map(f => ({ nombre: f.descripcion || "Pieza JOHA", foto: f.foto }));
  if (linea === "mujer" && conf.origen === "fotos" && propias.length) {
    lista = propias;
  } else {
    lista = disponibles.filter(p => p.destacado);
    if (lista.length < 3) lista = lista.concat(disponibles.filter(p => !p.destacado)).slice(0, Math.max(3, lista.length));
  }
  lista = lista.slice(0, 8);
  if (!lista.length) return;              // sin piezas de esa línea: se deja la ruleta actual
  Ruleta.ms = Math.min(10, Math.max(2, Number(conf.segundos) || 4)) * 1000;
  const box = $("ruleta");
  ruletaStop();
  Ruleta.cards.forEach(c => c.remove());
  Ruleta.cur = 0;
  Ruleta.cards = lista.map(p => {
    const d = document.createElement("div");
    d.className = "tarjeta rc";
    d.innerHTML = ph(p.foto, p.nombre, 900, false);
    box.insertBefore(d, box.firstChild);
    return d;
  });
  ruletaLayout();
  if (!Ruleta.iniciada) {
    Ruleta.iniciada = true;
    document.addEventListener("visibilitychange", () => document.hidden ? ruletaStop() : ruletaPlay());
    reduceRuleta.addEventListener("change", () => { ruletaStop(); ruletaPlay(); });
  }
  ruletaPlay();
}

/* ---------- ajustes generales ---------- */
function aplicarAjustes(a, secciones) {
  if (/^57\d{10}$/.test(a.whatsapp || "")) WHATSAPP = a.whatsapp;
  document.querySelectorAll(".wa").forEach(el => el.href = waLink(el.dataset.msg));
  const ig = $("ig"), user = String(a.instagram || "").replace(/^@/, "");
  if (/^[\w.]{1,30}$/.test(user)) { ig.href = "https://instagram.com/" + user; $("pie-ig").textContent = "@" + user; } else ig.remove();
  // pie de página: número, horario y entregas (de Ajustes generales; lo vacío no se muestra)
  const tel = String(WHATSAPP).replace(/^57/, "");
  if (/^\d{10}$/.test(tel)) $("pie-tel").textContent = `${tel.slice(0, 3)} ${tel.slice(3, 6)} ${tel.slice(6)}`;
  const horario = String(a.horario || "").trim();
  if (horario) { $("pie-horario").textContent = horario; $("pie-horario").hidden = false; }
  const entrega = String(a.entrega_texto || "").trim();
  if (entrega) { $("pie-entrega").textContent = entrega; $("pie-entregas").hidden = false; }

  // compatibilidad: antes las secciones se apagaban en Ajustes generales
  const sec = secciones && Array.isArray(secciones.lista) && secciones.lista.length ? {} : (a.secciones || {});
  ["calidad", "cuidado", "esencia", "pedir"].forEach(k => {
    if (sec[k] === false) document.querySelectorAll(`[data-sec="${k}"]`).forEach(el => el.hidden = true);
  });
}

/* ---------- diseño «Vitrina» o «Clásico» (Ajustes generales) ---------- */
function aplicarEstilo(estilo) {
  const root = document.documentElement;
  const vitrina = estilo !== "clasico";
  root.dataset.estilo = vitrina ? "vitrina" : "clasico";
  const showcase = document.querySelector(".showcase");
  if (vitrina) {
    // la ruleta pasa a su propia franja «Piezas destacadas»
    $("dest-slot").appendChild(showcase);
    $("destacadas").hidden = false;
    paralaje(); miniDije(); revelar();
  } else {
    $("hero").querySelector(".wrap").appendChild(showcase);
    $("destacadas").hidden = true;
  }
}

/* el dije se mece muy suave todo el tiempo y se balancea un poco más al hacer scroll */
function balanceo(zona, activa) {
  if (reduceMov.matches) return;
  let ang = 0, vel = 0, prev = 0, ultimoY = scrollY, visible = true;
  const K = 0.00004, C = 0.0011, MAX = 12;           // rigidez, freno (suave: se calma en unos segundos) y ángulo máximo
  const AMP = 0.9, PERIODO = 5600;                    // vaivén constante, muy sutil
  addEventListener("scroll", () => {
    const dy = scrollY - ultimoY; ultimoY = scrollY;
    if (visible) vel += Math.max(-0.012, Math.min(0.012, -dy * 0.00012));
  }, { passive: true });
  if ("IntersectionObserver" in window) new IntersectionObserver(es => { visible = es[0].isIntersecting; }).observe(zona);
  function paso(t) {
    requestAnimationFrame(paso);
    if (!visible || document.hidden) { prev = 0; return; }
    const dt = Math.min(40, t - (prev || t)); prev = t;
    vel += (-K * ang - C * vel) * dt;
    ang = Math.max(-MAX, Math.min(MAX, ang + vel * dt));
    const el = activa();
    if (!el) return;
    const d = el.querySelector(".dije");
    const f = el.dataset.giro === "toda" ? 0.5 : 1;    // la joya completa se mueve menos
    const total = (ang + AMP * Math.sin(t / PERIODO * 2 * Math.PI)) * f;
    if (d) d.style.transform = `rotate(${total.toFixed(3)}deg)`;
  }
  requestAnimationFrame(paso);
  return { empujar: v => { vel += v; } };
}

/* promesa: la foto (o fotos) de esta joya ya cargó, o se acabó el tiempo */
function fotoLista(box, maxMs) {
  const ims = [...box.querySelectorAll("img")];
  ims.forEach(im => { if (im.loading === "lazy") im.loading = "eager"; });
  const una = im => im.complete && im.naturalWidth ? Promise.resolve() :
    new Promise(r => { im.addEventListener("load", r, { once: true }); im.addEventListener("error", r, { once: true }); });
  return Promise.race([Promise.all(ims.map(una)), new Promise(r => setTimeout(r, maxMs))]);
}

/* ---------- portada Vitrina: joyas que se van cambiando, tarjeta de pieza, cifra y datos ---------- */
const PORTADA_DATOS = ["**3 líneas:** Mujer, Hombre y Premium", "**Rodio, plata** y baño en oro", "**Pedidos** por WhatsApp"];
function aplicarPortadaVitrina(pt, productos) {
  pt = pt || {};
  // por defecto, las letras JOHA del logo; si en el panel se escribe otra palabra, va como texto
  const pal = typeof pt.palabra === "string" ? pt.palabra.trim().slice(0, 12) : "";
  if (pal && pal.toUpperCase() !== "JOHA") {
    $("palabra").querySelector(".pal-logo").remove();
    const t = $("palabra").querySelector(".pal-txt"); t.textContent = pal; t.hidden = false;
  }
  const porId = new Map(productos.map(p => [p.id, p]));
  const disponibles = productos.filter(p => !p.agotado);

  // joyas (PNG sin fondo); si no hay, queda el dije dorado
  const num = (v, min, max) => { const n = Number(v); return Number.isFinite(n) && n > min && n <= max ? n : null; };
  /* se juntan las joyas de «Portada» y las piezas con «Foto sin fondo» (disponibles);
     en cada visita salen en otro orden y, si hay más de 8, se eligen 8 al azar */
  const vistas = new Set();
  const joyas = [
    ...(Array.isArray(pt.joyas) ? pt.joyas : []).filter(j => j && imgUrl(j.foto, 10))
      .map(j => ({ foto: j.foto, nombre: String(j.nombre || ""), pieza: porId.get(j.pieza) || null,
        giro: num(j.giro, 0, 90), ancho: num(j.ancho, 3, 40) || 14 })),
    ...productos.filter(p => p.portada && !p.agotado && imgUrl(p.portada, 10))
      .map(p => ({ foto: p.portada, nombre: p.nombre, pieza: p, giro: null, ancho: 14 }))
  ].filter(j => !vistas.has(j.foto) && vistas.add(j.foto));
  for (let i = joyas.length - 1; i > 0; i--) { const k = Math.floor(Math.random() * (i + 1)); [joyas[i], joyas[k]] = [joyas[k], joyas[i]]; }
  joyas.length = Math.min(joyas.length, 8);
  const caja = $("joyas"), puntos = $("joyas-puntos");
  let actual = 0, timer = null, pendulo = null;
  /* cada joya: si se indica dónde cuelga el dije, la foto se divide en dos capas:
     la cadena queda quieta y el dije gira desde la argolla */
  const imgs = joyas.map((j, i) => {
    const box = document.createElement("div");
    box.className = "joya-foto";
    const u = imgUrl(j.foto, 900), alt = j.nombre || (j.pieza ? j.pieza.nombre : "Joya JOHA");
    const carga = i ? ' loading="lazy"' : "";
    if (j.giro) {
      const y = j.giro, x0 = 50 - j.ancho / 2, x1 = 50 + j.ancho / 2, y1 = Math.min(99, y + 5.5), y2 = Math.min(99.5, y + 11);
      const dije = `polygon(${x0}% ${y}%, ${x1}% ${y}%, ${x1}% ${y1}%, 100% ${y2}%, 100% 100%, 0% 100%, 0% ${y2}%, ${x0}% ${y1}%)`;
      const cadena = `polygon(evenodd, 0% 0%, 100% 0%, 100% 100%, 0% 100%, 0% 0%, ${x0}% ${y}%, ${x1}% ${y}%, ${x1}% ${y1}%, 100% ${y2}%, 100% 100%, 0% 100%, 0% ${y2}%, ${x0}% ${y1}%, ${x0}% ${y}%)`;
      box.innerHTML = `<img class="capa cadena" src="${esc(u)}" alt="${esc(alt)}" decoding="async"${carga}><img class="capa dije" src="${esc(u)}" alt="" aria-hidden="true" decoding="async"${carga}>`;
      box.querySelector(".cadena").style.clipPath = cadena;
      const d = box.querySelector(".dije");
      d.style.clipPath = dije; d.style.transformOrigin = `50% ${y}%`;
      box.dataset.giro = "dije";
    } else {
      box.innerHTML = `<img class="capa dije" src="${esc(u)}" alt="${esc(alt)}" decoding="async"${carga}>`;
      box.querySelector(".dije").style.transformOrigin = "50% 0%";
      box.dataset.giro = "toda";
    }
    // tamaño real de la foto, para que el punto de giro caiga exacto sobre la argolla
    const ref = box.querySelector("img");
    const ajustar = () => {
      if (!ref.naturalWidth) return;
      const r = ref.naturalWidth / ref.naturalHeight;
      const W = caja.clientWidth * (r > 1 && innerWidth > 900 ? 1.45 : 1), H = caja.clientHeight;
      const h = Math.min(H, W / r), w = h * r;
      box.style.width = w + "px"; box.style.height = h + "px";
      // la parte de arriba de la cadena siempre queda oculta detrás del menú
      box.style.top = -Math.round(Math.max(56, h * 0.17)) + "px";
    };
    ref.addEventListener("load", ajustar);
    addEventListener("resize", ajustar);
    if (ref.complete) ajustar();
    caja.appendChild(box);
    return box;
  });
  if (imgs.length) {
    $("escena").classList.add("con-fotos");
    caja.classList.add("flota");
    pendulo = balanceo(caja, () => imgs[actual]);
    // la primera joya cae cuando se retira el loader
    Cargador.esperar(fotoLista(imgs[0], 2500));
    Cargador.alOcultar(() => { imgs[0].classList.add("on"); precargar(1); });
  }

  // tarjeta de la derecha: la pieza de la joya actual o una destacada disponible
  // todas las piezas, disponibles o no, en orden variado: la tarjeta muestra variedad
  const variedad = productos.slice().sort(() => Math.random() - 0.5);
  const destacadas = variedad;
  let kCard = 0;
  const card = $("pieza-card");
  let piezaCard = null;
  function pintarCard(p) {
    if (!p) { card.hidden = true; return; }
    piezaCard = p;
    const img = $("pc-img");
    img.style.opacity = 0;
    setTimeout(() => { img.src = imgUrl(p.foto, 600); img.alt = ""; img.onload = () => { img.style.opacity = 1; }; }, 180);
    $("pc-nom").textContent = p.nombre;
    $("pc-precio").innerHTML = precioDe(p) && !p.agotado ? htmlPrecio(p) : "";
    $("pc-precio").hidden = !(precioDe(p) && !p.agotado);
    $("pc-et").textContent = p.agotado ? "Agotada por ahora" : (pt.tarjeta_titulo || (esNuevo(p) ? "Nuevo" : p.premium ? "Línea Premium" : "Pieza destacada"));
    card.classList.toggle("agotada", !!p.agotado);
    card.setAttribute("aria-label", `Ver ${p.nombre}`);
    card.hidden = false;
  }
  card.addEventListener("click", () => { if (piezaCard) abrir(piezaCard); });
  const siguiente = () => destacadas[kCard++ % Math.max(1, destacadas.length)];
  const cardDe = i => (joyas[i] && joyas[i].pieza) || siguiente();
  pintarCard(cardDe(0));

  /* un solo cambio a la vez: cada cambio cancela lo pendiente del anterior,
     y la joya nueva solo cae cuando su foto ya cargó */
  let pendientes = [], turno = 0;
  const despues = (fn, ms) => pendientes.push(setTimeout(fn, ms));
  function precargar(k) {
    const b = imgs[(k + imgs.length) % imgs.length];
    if (b) b.querySelectorAll("img").forEach(im => { if (im.loading === "lazy") im.loading = "eager"; });
  }
  function ir(i) {
    if (!imgs.length) return;
    const destino = (i + imgs.length) % imgs.length;
    if (destino === actual && imgs[actual].classList.contains("on")) return;
    pendientes.forEach(clearTimeout); pendientes = [];
    const mio = ++turno;
    // ninguna otra joya queda a medio camino
    imgs.forEach((b, k) => { if (k !== actual) b.classList.remove("on", "sale"); });
    const vieja = imgs[actual];
    if (vieja.classList.contains("on")) { vieja.classList.remove("on"); vieja.classList.add("sale"); }
    despues(() => vieja.classList.remove("sale"), 900);
    actual = destino;
    const nueva = imgs[actual];
    puntos.querySelectorAll("button").forEach((b, k) => b.setAttribute("aria-current", k === actual));
    pintarCard(cardDe(actual));
    precargar(actual);
    // cae desde arriba cuando la anterior ya subió y su foto está lista; al llegar, el dije se balancea
    const t0 = performance.now();
    fotoLista(nueva, 4000).then(() => {
      if (mio !== turno) return;
      const falta = Math.max(0, (reduceMov.matches ? 0 : 420) - (performance.now() - t0));
      despues(() => {
        nueva.classList.add("on");
        precargar(actual + 1);
        if (pendulo) despues(() => pendulo.empujar((Math.random() < .5 ? -1 : 1) * 0.045), 820);
      }, falta);
    });
  }
  const ms = Math.min(20, Math.max(4, Number(pt.segundos_joyas) || 10)) * 1000;
  let timerCard = null;
  const play = () => {
    clearInterval(timer); clearInterval(timerCard);
    if (document.hidden) return;
    if (imgs.length > 1) timer = setInterval(() => ir(actual + 1), ms);
    if (destacadas.length > 1) timerCard = setInterval(() => pintarCard(siguiente()), 3200);
  };
  if (imgs.length > 1) {
    puntos.innerHTML = imgs.map((im, i) => `<button type="button" aria-label="Joya ${i + 1} de ${imgs.length}" aria-current="${i === 0}"></button>`).join("");
    puntos.querySelectorAll("button").forEach((b, i) => b.addEventListener("click", () => { ir(i); play(); }));
    puntos.hidden = false;
  }
  document.addEventListener("visibilitychange", play);
  Cargador.alOcultar(play);

  // datos de la derecha (editables; **negrita**)
  const datos = (Array.isArray(pt.datos) && pt.datos.length ? pt.datos : PORTADA_DATOS)
    .map(d => typeof d === "string" ? d : (d && d.texto) || "").filter(Boolean).slice(0, 4);
  if (datos.length) { $("datos-v").innerHTML = datos.map(d => `<li>${negritas(d)}</li>`).join(""); $("datos-v").hidden = false; }
}
/* el logo del fondo se mueve más lento que la página */
function paralaje() {
  const logo = document.querySelector(".logo-fondo"), hero = $("hero");
  if (!logo || reduceMov.matches) return;
  let pend = false;
  const mover = () => {
    pend = false;
    const y = Math.min(window.scrollY, hero.offsetHeight);
    logo.style.setProperty("--par", (y * 0.35).toFixed(1) + "px");
  };
  addEventListener("scroll", () => { if (!pend) { pend = true; requestAnimationFrame(mover); } }, { passive: true });
}
/* dije mini bajo el logo: al hacer scroll se balancea a los lados y da un saltito hacia arriba */
function miniDije() {
  const joya = $("joya");
  if (!joya || reduceMov.matches || joya.dataset.listo) return;
  joya.dataset.listo = "1";
  const g = joya.querySelector(".empuje");
  let ang = 0, va = 0, y = 0, vy = 0, ultimo = scrollY, prev = 0, corriendo = false;
  function paso(t) {
    const dt = Math.min(40, t - (prev || t)); prev = t;
    va += (-0.00007 * ang - 0.0019 * va) * dt; ang = Math.max(-28, Math.min(28, ang + va * dt));
    vy += (-0.0005 * y - 0.022 * vy) * dt; y = Math.max(-16, Math.min(5, y + vy * dt));
    g.style.transform = `rotate(${ang.toFixed(2)}deg)`;
    joya.style.setProperty("--sube", y.toFixed(1) + "px");
    if (Math.abs(ang) < 0.05 && Math.abs(va) < 0.0005 && Math.abs(y) < 0.1 && Math.abs(vy) < 0.002) {
      corriendo = false; prev = 0; g.style.transform = ""; joya.style.setProperty("--sube", "0px"); return;
    }
    requestAnimationFrame(paso);
  }
  addEventListener("scroll", () => {
    const dy = scrollY - ultimo; ultimo = scrollY;
    va += Math.max(-0.06, Math.min(0.06, -dy * 0.0012));
    vy -= Math.min(0.12, Math.abs(dy) * 0.004);
    if (!corriendo) { corriendo = true; requestAnimationFrame(paso); }
  }, { passive: true });
}
/* las secciones aparecen con un fundido corto al bajar */
function revelar() {
  if (reduceMov.matches || !("IntersectionObserver" in window)) return;
  const io = new IntersectionObserver(es => es.forEach(e => {
    if (!e.isIntersecting) return;
    e.target.classList.add("visto"); io.unobserve(e.target);
  }), { rootMargin: "0px 0px -8% 0px", threshold: 0.08 });
  const grupos = [".sec-head", ".dest-head", ".dest-slot", ".regalos-head", ".galeria-head", ".calidad .wrap > *", ".cuidado .head",
    ".tips > li", ".band .wrap > *", ".order .intro", ".steps > li", ".galeria-grid > li"];
  grupos.forEach(sel => document.querySelectorAll(sel).forEach((el, i) => {
    if (el.getBoundingClientRect().top < innerHeight * 0.9) return;   // lo que ya se ve no se oculta
    el.classList.add("revela"); el.style.setProperty("--n", i % 6); io.observe(el);
  }));
  document.querySelectorAll(".grid").forEach(g => {
    if (g.getBoundingClientRect().top < innerHeight * 0.9) return;
    [...g.children].forEach((li, i) => li.style.setProperty("--n", i % 12));
    g.classList.add("revela-g"); io.observe(g);
  });
}

/* ---------- «Así se ven puestas» (fotos de clientas, desde el panel) ---------- */
function aplicarGaleria(gal, ig) {
  if (!gal || gal.activa === false) return;
  const fotos = (Array.isArray(gal.fotos) ? gal.fotos : []).filter(f => f && imgUrl(f.foto, 10)).slice(0, 12);
  if (!fotos.length) return;
  const set = (id, v) => { if (typeof v === "string") $(id).textContent = v; };
  set("galeria-frase", gal.frase); set("galeria-t", gal.titulo || "Así se ven puestas"); set("galeria-txt", gal.texto || "");
  if (!gal.frase) $("galeria-frase").hidden = true;
  const ul = $("galeria-grid");
  fotos.forEach(f => {
    const li = document.createElement("li");
    li.innerHTML = `<figure style="margin:0"><img src="${esc(imgUrl(f.foto, 700))}" alt="${esc(f.texto || "Cliente luciendo una pieza JOHA")}" loading="lazy" decoding="async">${f.texto ? `<figcaption>${esc(f.texto)}</figcaption>` : ""}</figure>`;
    ul.appendChild(li);
  });
  if (ig) { $("galeria-ig").href = ig; $("galeria-ig").hidden = false; }
  $("galeria").hidden = false;
}

/* ---------- temporada (Navidad y Fin de año) ---------- */
function temporadaActiva(tp) {
  if (!tp || tp.activa !== true) return false;
  const hoy = new Date();
  const d = tp.desde ? new Date(tp.desde + "T00:00:00") : null;
  const h = tp.hasta ? new Date(tp.hasta + "T23:59:59") : null;
  if (d && !isNaN(d) && hoy < d) return false;
  if (h && !isNaN(h) && hoy > h) return false;
  return true;
}
function aplicarTemporada(tp, productos) {
  if (!temporadaActiva(tp)) return false;
  document.documentElement.dataset.temporada = tp.tema || "navidad";
  const txt = s => typeof s === "string" && s.trim();
  // franja superior
  if (txt(tp.franja_texto)) {
    $("franja-txt").textContent = tp.franja_texto;
    const b = $("franja-btn");
    if (txt(tp.franja_boton)) b.textContent = tp.franja_boton; else b.remove();
    $("franja").hidden = false;
  }
  if (txt(tp.etiqueta)) { $("temp-tag").textContent = tp.etiqueta; $("temp-tag").hidden = false; }
  // textos de temporada para «Regalos que brillan» (la sección se arma siempre en aplicarRegalos)
  if (txt(tp.regalos_titulo)) $("regalos-t").textContent = tp.regalos_titulo;
  if (txt(tp.regalos_frase)) $("regalos-frase").textContent = tp.regalos_frase;
  if (txt(tp.regalos_texto)) $("regalos-txt").textContent = tp.regalos_texto;
  // destellos que caen en la portada
  if (tp.destellos !== false && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
    const capa = document.createElement("div");
    capa.className = "destellos"; capa.setAttribute("aria-hidden", "true");
    const hero = $("hero"), alto = hero.offsetHeight || 700;
    const n = innerWidth < 620 ? 14 : 26;
    for (let k = 0; k < n; k++) {
      const i = document.createElement("i");
      const punto = Math.random() < .35;
      if (punto) i.className = "punto";
      const tam = punto ? 3 + Math.random() * 3 : 7 + Math.random() * 9;
      i.style.cssText = `--x:${(Math.random() * 100).toFixed(1)}%;--t:${tam.toFixed(1)}px;--d:${(9 + Math.random() * 9).toFixed(1)}s;` +
        `--r:${(-Math.random() * 18).toFixed(1)}s;--o:${(punto ? .5 : .75) * (.6 + Math.random() * .4)};--dx:${(Math.random() * 80 - 40).toFixed(0)}px;--h:${alto}px`;
      capa.appendChild(i);
    }
    hero.prepend(capa);
  }
  return true;
}

/* «Regalos que brillan»: siempre en el inicio, como abrebocas del catálogo.
   Primero las piezas marcadas «regalo», luego destacadas y nuevas; solo disponibles; hasta 8. */
/* «Regalos que brillan»: una selección al azar de las piezas disponibles, distinta en cada visita.
   Las marcadas como regalo, en la portada o nuevas salen más seguido, pero no son las únicas.
   «Ver otras» muestra otra selección sin recargar. */
function elegirRegalos(disp, n, evitar) {
  const peso = p => (p.regalo ? 3 : 1) * (p.destacado ? 1.5 : 1) * (esNuevo(p) ? 1.4 : 1) * (evitar && evitar.has(p.id) ? .15 : 1);
  // muestreo ponderado sin repetición (clave = azar^(1/peso))
  return disp.map(p => ({ p, k: Math.pow(Math.random(), 1 / peso(p)) })).sort((a, b) => b.k - a.k).slice(0, n).map(x => x.p);
}
function aplicarRegalos(productos) {
  if (EN_CATALOGO) return;
  const disp = productos.filter(p => !p.agotado);
  if (!$("regalos-t").textContent.trim()) $("regalos-t").textContent = "Regalos que brillan";
  if (!$("regalos-frase").textContent.trim()) $("regalos-frase").textContent = "Para alguien especial";
  if (!$("regalos-txt").textContent.trim()) $("regalos-txt").textContent = "Una selección de piezas para regalar, o para regalarte.";
  const grid = $("regalos-grid");
  // en computador, filas completas de 4
  const n = disp.length >= 8 ? 8 : disp.length >= 4 ? 4 : disp.length;
  let vistos = new Set();
  const pintarRegalos = animar => {
    const lista = elegirRegalos(disp, n, vistos);
    vistos = new Set(lista.map(p => p.id));
    grid.textContent = "";
    lista.forEach((p, i) => {
      const li = itemCatalogo(p);
      if (animar) { li.classList.add("regalo-entra"); li.style.animationDelay = (i * 60) + "ms"; }
      grid.appendChild(li);
    });
    if (animar && Carrito.activo()) Carrito.pintar(false);
  };
  pintarRegalos(false);
  // botón «Ver otras» (solo si hay más piezas que las que caben)
  if (disp.length > n && !$("regalos-otras")) {
    const b = document.createElement("button");
    b.type = "button"; b.id = "regalos-otras"; b.className = "regalos-otras";
    b.innerHTML = '<svg aria-hidden="true"><use href="#i-spark"/></svg>Ver otras';
    b.addEventListener("click", () => {
      pintarRegalos(true);
      // sube al comienzo de la sección para ver las nuevas desde arriba (debajo del menú fijo)
      const sec = $("regalos"), menu = document.querySelector(".nav");
      const y = sec.getBoundingClientRect().top + scrollY - ((menu && menu.offsetHeight) || 0) - 8;
      scrollTo({ top: Math.max(0, y), behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    });
    document.querySelector(".regalos-pie").prepend(b);
  }
  $("regalos").hidden = false;
}

/* ---------- ventana de bienvenida ---------- */
function aplicarPromo(pr, ajustesViejos, tp) {
  if (EN_CATALOGO) return;   // la bienvenida solo en el inicio
  // compatibilidad con la versión anterior (promo dentro de ajustes)
  if (!pr || typeof pr !== "object") pr = {
    activa: ajustesViejos.promo_activa, titulo: ajustesViejos.promo_titulo, texto: ajustesViejos.promo_texto
  };
  // en temporada, la ventana usa los textos de temporada
  if (tp && temporadaActiva(tp) && tp.ventana_activa !== false && tp.ventana_titulo) {
    pr = Object.assign({}, pr, {
      activa: true, hasta: "", titulo: tp.ventana_titulo, frase: tp.ventana_frase || "", texto: tp.ventana_texto || pr.texto,
      mensaje_whatsapp: tp.ventana_mensaje || pr.mensaje_whatsapp, imagen: ""
    });
    $("promo-box").classList.add("temporada");
  }
  if (pr.activa === false) return;
  if (pr.hasta) {
    const fin = new Date(pr.hasta + "T23:59:59");
    if (!isNaN(fin) && Date.now() > fin.getTime()) return;
  }
  const clave = "joha-promo-" + String((pr.titulo || "") + (pr.texto || "")).length + "-" + (pr.titulo || "").slice(0, 20);
  // «Al entrar a la página»: sale al llegar desde fuera (Instagram, Google, un enlace, escribiendo la dirección);
  // no sale al volver al inicio navegando dentro de la página, ni con «atrás» ni al recargar
  if (!pr.frecuencia || pr.frecuencia === "visita") {
    let tipo = "navigate";
    try { const n = performance.getEntriesByType("navigation")[0]; if (n && n.type) tipo = n.type; } catch (e) {}
    let interna = false;
    try { interna = !!document.referrer && new URL(document.referrer).origin === location.origin; } catch (e) {}
    if (tipo === "back_forward" || tipo === "reload" || interna) return;
  }
  try {
    if (pr.frecuencia === "sesion" && sessionStorage.getItem(clave)) return;
    if (pr.frecuencia === "una_vez" && localStorage.getItem(clave)) return;
  } catch (e) {}

  const set = (id, v) => { if (typeof v === "string" && v.trim()) $(id).textContent = v; };
  set("promo-t", pr.titulo); set("promo-frase", pr.frase); set("promo-txt", pr.texto);
  set("promo-cat", pr.boton_catalogo); set("promo-wa-txt", pr.boton_whatsapp);
  if (pr.frase === "") $("promo-frase").hidden = true;
  const img = imgUrl(pr.imagen, 900);
  if (img) { $("promo-img").src = img; $("promo-img").alt = pr.titulo || ""; $("promo-img").hidden = false; $("promo-logo").style.display = "none"; }
  const wa = $("promo-wa");
  if (pr.mostrar_whatsapp === false) wa.remove();
  else if (pr.mensaje_whatsapp) wa.href = waLink(pr.mensaje_whatsapp);

  const promo = $("promo");
  const marcar = () => { try {
    if (pr.frecuencia === "sesion") sessionStorage.setItem(clave, "1");
    if (pr.frecuencia === "una_vez") localStorage.setItem(clave, "1");
  } catch (e) {} };
  promo.addEventListener("close", marcar);
  $("promo-x").addEventListener("click", () => promo.close());
  $("promo-cat").addEventListener("click", () => promo.close());
  promo.addEventListener("click", e => { if (e.target === promo) promo.close(); });
  const espera = Math.min(30, Math.max(0, Number(pr.segundos_espera ?? 1))) * 1000;
  setTimeout(() => { if (!document.querySelector("dialog[open]")) promo.showModal(); }, espera);
}

/* ---------- textos editables ---------- */
const negritas = s => esc(s).replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");
function lista(id, items, icono) {
  const ul = $(id);
  if (!ul || !Array.isArray(items) || !items.length) return;
  const iconos = Array.isArray(icono) ? icono : null;
  ul.textContent = "";
  items.forEach((it, i) => {
    if (!it || !it.titulo) return;
    const li = document.createElement("li");
    const ic = iconos ? iconos[i % iconos.length] : icono;
    li.innerHTML = (ic ? `<svg aria-hidden="true"><use href="#${ic}"/></svg>` : "") +
      `<div><h3>${esc(it.titulo)}</h3><p>${esc(it.texto || "")}</p></div>`;
    ul.appendChild(li);
  });
}
function aplicarTextos(t) {
  if (!t || typeof t !== "object") return;
  document.querySelectorAll("[data-t]").forEach(el => {
    const v = el.dataset.t.split(".").reduce((o, k) => (o && o[k] != null ? o[k] : null), t);
    if (typeof v !== "string" || !v.trim()) return;
    if ("md" in el.dataset) el.innerHTML = negritas(v); else el.textContent = v;
  });
  const c = t.calidad || {};
  lista("t-bene", c.beneficios, ["i-drop", "i-shield", "i-mirror"]);
  lista("t-tips", (t.cuidado || {}).consejos, "i-spark");
  lista("t-pasos", (t.pedir || {}).pasos, null);
  const u = imgUrl(c.foto, 900);
  if (u) { $("cal-img").src = u; $("cal-fill").src = u; }
}

/* ---------- secciones del inicio: orden, visibilidad y secciones nuevas (Página → Secciones) ---------- */
const FIJAS = { destacadas: "destacadas", regalos: "regalos", galeria: "galeria", calidad: "calidad", cuidado: "cuidado", esencia: "esencia", pedir: "pedido" };
function enlaceBoton(s) {
  if (s.boton_destino === "whatsapp") return { href: waLink(MSG), externo: true };
  if (s.boton_destino === "enlace") {
    const u = String(s.enlace || "").trim();
    if (/^\/(?!\/)[^\s"'<>]*$/.test(u)) return { href: u, externo: false };
    if (/^https:\/\/[^\s"'<>]+$/.test(u)) return { href: u, externo: true };
    return null;
  }
  return { href: "/catalogo/", externo: false };
}
function botonSeccion(s, clase) {
  const t = String(s.boton_texto || "").trim(), e = t && enlaceBoton(s);
  if (!e) return "";
  return `<a class="${clase}" href="${esc(e.href)}"${e.externo ? ' target="_blank" rel="noopener"' : ""}>${esc(t)}</a>`;
}
const parrafos = t => String(t || "").split(/\n\s*\n/).map(x => x.trim()).filter(Boolean).map(x => `<p>${negritas(x).replace(/\n/g, "<br>")}</p>`).join("");
function fechaVigente(s) {
  const hoy = new Date();
  const d = s.desde ? new Date(s.desde + "T00:00:00") : null, h = s.hasta ? new Date(s.hasta + "T23:59:59") : null;
  return !(d && !isNaN(d) && hoy < d) && !(h && !isNaN(h) && hoy > h);
}
function piezasVitrina(s, productos) {
  const para = Catalogo.para || "mujer";
  let l = productos.filter(p => para === "premium" ? p.premium : para === "hombre" ? paraDe(p) !== "mujer" : paraDe(p) !== "hombre");
  if (s.solo_disponibles !== false) l = l.filter(p => !p.agotado);
  if (s.filtro === "destacados") l = l.filter(p => p.destacado);
  else if (s.filtro === "regalo") l = l.filter(p => p.regalo);
  else if (s.filtro === "tipo") l = l.filter(p => p.tipo === s.tipo);
  else if (s.filtro === "material") l = l.filter(p => (p.material || "rodio") === s.material);
  else l = l.slice().sort((a, b) => String(b.fecha || "").localeCompare(String(a.fecha || "")));
  return l.slice(0, Math.min(12, Math.max(2, Number(s.cantidad) || 4)));
}
function seccionNueva(s, n, productos, retiradas) {
  const el = document.createElement("section");
  el.id = "sx-" + n; el.className = "sx";
  const frase = s.frase ? `<p class="script">${esc(s.frase)}</p>` : "";
  if (s.type === "texto_imagen") {
    if (!String(s.titulo || "").trim()) return null;
    const img = imgUrl(s.imagen, 900);
    el.classList.add("sx-ti"); if (s.lado === "derecha") el.classList.add("sx-der"); if (s.fondo) el.classList.add("sx-fondo"); if (!img) el.classList.add("sx-sin-img");
    el.innerHTML = `<div class="wrap">${img ? `<figure class="sx-foto"><img src="${esc(img)}" alt="" loading="lazy" decoding="async"></figure>` : ""}
      <div class="sx-txt">${frase}<h2>${esc(s.titulo)}</h2>${parrafos(s.texto)}${botonSeccion(s, "btn btn-fill")}</div></div>`;
  } else if (s.type === "banner") {
    if (!String(s.texto || "").trim() || !fechaVigente(s)) return null;
    el.classList.add("sx-banner", "sx-" + (["dorado", "suave"].includes(s.estilo) ? s.estilo : "marca"));
    el.innerHTML = `<div class="wrap">${frase}<p class="sx-banner-t">${negritas(s.texto)}</p>${botonSeccion(s, "sx-banner-btn")}</div>`;
  } else if (s.type === "vitrina") {
    const lista = piezasVitrina(s, productos);
    if (!lista.length || !String(s.titulo || "").trim()) return null;
    el.classList.add("sx-vitrina");
    const ver = s.filtro === "tipo" && s.tipo ? `/catalogo/?tipo=${encodeURIComponent(s.tipo)}` : s.filtro === "material" && s.material ? `/catalogo/?material=${encodeURIComponent(s.material)}` : "/catalogo/";
    el.innerHTML = `<div class="wrap"><div class="regalos-head">${frase}<h2>${esc(s.titulo)}</h2>${s.texto ? `<p>${esc(s.texto)}</p>` : ""}</div>
      <ul class="grid sx-grid"></ul><p class="regalos-pie"><a class="btn btn-line" href="${esc(ver)}">Ver todas</a></p></div>`;
    const ul = el.querySelector("ul");
    ul.style.setProperty("--cols", lista.length >= 4 ? 4 : lista.length);
    lista.forEach(p => ul.appendChild(itemCatalogo(p)));
  } else if (s.type === "empaque") {
    const fotos = (Array.isArray(s.fotos) ? s.fotos : []).map(f => imgUrl(typeof f === "string" ? f : f && f.foto, 700)).filter(Boolean).slice(0, 3);
    if (!fotos.length) return null;   // sin fotos no hay nada que mostrar
    const puntos = (Array.isArray(s.puntos) ? s.puntos : []).map(x => String(typeof x === "string" ? x : (x && x.punto) || "").trim()).filter(Boolean).slice(0, 4);
    el.classList.add("sx-empaque", "sx-n" + fotos.length);
    el.innerHTML = `<div class="wrap"><div class="sx-emp-txt">${frase}<h2>${esc(s.titulo || "Así llega tu pedido")}</h2>${parrafos(s.texto)}
      ${puntos.length ? `<ul class="sx-emp-puntos">${puntos.map(x => `<li><svg aria-hidden="true"><use href="#i-spark"/></svg>${esc(x)}</li>`).join("")}</ul>` : ""}</div>
      <div class="sx-emp-fotos">${fotos.map(u => `<figure><img src="${esc(u)}" alt="" loading="lazy" decoding="async"></figure>`).join("")}</div></div>`;
  } else if (s.type === "duena") {
    // «Ya encontraron dueña»: piezas que no se vuelven a traer (las más recientes primero)
    const lista = (retiradas || []).slice().sort((a, b) => String(b.fecha || "").localeCompare(String(a.fecha || "")))
      .slice(0, Math.min(16, Math.max(2, Number(s.cantidad) || 8)));
    if (!lista.length) return null;
    el.classList.add("sx-duena");
    el.innerHTML = `<div class="wrap"><div class="regalos-head">${frase}<h2>${esc(s.titulo || "Ya encontraron dueña")}</h2>${s.texto ? `<p>${esc(s.texto)}</p>` : ""}</div>
      <ul class="duena-grid">${lista.map(p => `<li><a href="/catalogo/${encodeURIComponent(p.id)}/"><span class="duena-foto"><img src="${esc(imgUrl(p.foto, 400))}" alt="" loading="lazy" decoding="async"><span class="duena-et">Encontró dueña</span></span><span class="duena-nom">${esc(p.nombre)}</span></a></li>`).join("")}</ul></div>`;
  } else return null;
  return el;
}
function aplicarSecciones(sec, productos, retiradas) {
  if (EN_CATALOGO || !sec || !Array.isArray(sec.lista) || !sec.lista.length) return false;
  const main = $("inicio"), cat = $("catalogo"), menu = document.querySelector(".nav nav ul");
  const usados = new Set();
  let ancla = $("hero"), n = 0;
  const poner = el => { ancla.after(el); ancla = el; };
  sec.lista.forEach(s => {
    if (!s || typeof s !== "object") return;
    if (s.type === "fija" || (!s.type && s.seccion)) {
      const id = FIJAS[s.seccion]; const el = id && $(id);
      if (!el || usados.has(id)) return;
      usados.add(id);
      if (s.visible === false) { el.classList.add("sec-off"); document.querySelectorAll(`.nav [data-sec="${s.seccion}"]`).forEach(x => x.hidden = true); }
      poner(el);
      // el menú sigue el mismo orden
      const li = menu && menu.querySelector(`[data-sec="${s.seccion}"]`); if (li) menu.appendChild(li);
      return;
    }
    if (s.visible === false) return;
    const el = seccionNueva(s, ++n, productos, retiradas);
    if (!el) return;
    poner(el);
    const nombre = String(s.menu || "").trim().slice(0, 18);
    if (nombre && menu) { const li = document.createElement("li"); li.innerHTML = `<a href="/#${el.id}">${esc(nombre)}</a>`; menu.appendChild(li); }
  });
  // el catálogo (oculto en el inicio) y lo que no esté en la lista quedan al final, en su orden de siempre
  Object.values(FIJAS).forEach(id => { const el = $(id); if (el && !usados.has(id)) main.appendChild(el); });
  if (menu) Object.keys(FIJAS).forEach(k => { if (!usados.has(FIJAS[k])) { const li = menu.querySelector(`[data-sec="${k}"]`); if (li) menu.appendChild(li); } });
  if (cat) main.appendChild(cat);
  return true;
}

/* ---------- página propia de cada pieza (/catalogo/<id>/) ---------- */
function parecidas(p, lista, n) {
  const libres = lista.filter(x => x.id !== p.id && !x.agotado && enLinea(x, Catalogo.para));
  const puntos = x => (x.tipo === p.tipo ? 0 : 4) + (x.material === p.material ? 0 : 2) + (x.destacado ? 0 : 1);
  return libres.sort((a, b) => puntos(a) - puntos(b) || a._i - b._i).slice(0, n);
}
function aplicarFicha(todos, visibles, textos) {
  if (!PIEZA_PAGINA || !$("ficha")) return;
  const p = todos.find(x => x.id === PIEZA_PAGINA);
  const estado = $("ficha-estado"), acc = $("ficha-acc");
  if (!p) {   // la pieza se borró del panel: la página queda con un aviso y el catálogo
    estado.textContent = "Esta pieza ya no está en el catálogo. Mira lo que tenemos disponible:"; estado.hidden = false;
    return;
  }
  // si la pieza es de otra línea (Hombre o Premium), el catálogo de abajo se muestra en esa línea
  if (!p.retirada && !enLinea(p, Catalogo.para)) {
    const l = p.premium && LINEAS.some(x => x.slug === "premium") ? "premium" : paraDe(p) === "hombre" ? "hombre" : "mujer";
    if (LINEAS.some(x => x.slug === l)) cambiarLinea(l);
  }
  $("ficha-foto").addEventListener("click", () => abrir(p));
  if (MOSTRAR_PRECIOS && !p.retirada) { $("ficha-precio").classList.add("precio"); $("ficha-precio").innerHTML = htmlPrecio(p); }
  // datos para Google: precio en pesos y disponibilidad de la pieza (oferta del producto)
  try {
    const ld = document.getElementById("ld-pieza"), x = precioDe(p);
    if (ld && x && x.ahora > 0) {
      const d = JSON.parse(ld.textContent);
      d.offers = { "@type": "Offer", url: location.origin + location.pathname, priceCurrency: "COP", price: String(Math.round(x.ahora)),
        availability: "https://schema.org/" + (p.retirada ? "Discontinued" : p.agotado ? "OutOfStock" : "InStock"),
        itemCondition: "https://schema.org/NewCondition", seller: { "@type": "Organization", name: "JOHA" } };
      ld.textContent = JSON.stringify(d);
    }
  } catch (e) {}
  const boton = (html, clase, fn) => { const b = document.createElement("button"); b.type = "button"; b.className = clase; b.innerHTML = html; b.addEventListener("click", fn); acc.appendChild(b); };
  if (p.retirada) {
    $("ficha").classList.add("retirada");
    estado.innerHTML = "<strong>Esta pieza ya se vendió</strong> y no se volverá a traer. Estas se le parecen:"; estado.hidden = false;
    $("ficha-pare-t").textContent = "Piezas parecidas disponibles";
  } else if (p.agotado) {
    estado.textContent = "Agotada por ahora."; estado.hidden = false;
    const a = document.createElement("a");
    a.className = "btn btn-fill"; a.href = waLink(msgAviso(p)); a.target = "_blank"; a.rel = "noopener";
    a.innerHTML = '<svg aria-hidden="true"><use href="#i-bell"/></svg>Avísame cuando vuelva';
    a.addEventListener("click", () => registrarAviso(p)); acc.appendChild(a);
  } else {
    const cot = document.createElement("div"); cot.className = "cot cart-ui ficha-cot"; cot.dataset.n = p.nombre; acc.appendChild(cot);
    const a = document.createElement("a");
    a.className = "btn btn-line"; a.target = "_blank"; a.rel = "noopener";
    a.href = waLink(`🌸✨ *JOHA* ✨🌸\n\n¡Hola, JOHA! 💕 Me interesa esta pieza:\n\n${emojiPieza(p.nombre)} *${p.nombre}*${precioDe(p) ? ` — ${pesos(precioDe(p).ahora)}` : ""}\n${enlacePieza(p)}\n\n¿Me confirmas disponibilidad? 💕\n\n🌹 *JOHA – Brilla con tu esencia.*`);
    a.innerHTML = '<svg aria-hidden="true"><use href="#i-wa"/></svg>Consultar por WhatsApp'; acc.appendChild(a);
  }
  boton((p.fotos || []).length > 1 ? `Ver las ${p.fotos.length} fotos` : "Ver de cerca", "btn btn-line ficha-ver", () => abrir(p));
  boton('<svg aria-hidden="true"><use href="#i-share"/></svg>Compartir', "btn btn-line ficha-compartir", () => compartirPieza(p));
  // miniaturas de todas las fotos: cambian la foto grande
  if ((p.fotos || []).length > 1) {
    const mini = document.createElement("div");
    mini.className = "ficha-minis";
    mini.innerHTML = p.fotos.slice(0, 8).map((f, i) => `<button type="button" aria-label="Foto ${i + 1} de ${p.fotos.length}"${i ? "" : ' aria-current="true"'}><img src="${esc(imgUrl(f, 160))}" alt="" loading="lazy"></button>`).join("");
    $("ficha-foto").after(mini);
    const grande = $("ficha-foto").querySelector("img");
    mini.querySelectorAll("button").forEach((b, i) => b.addEventListener("click", () => {
      grande.src = imgUrl(p.fotos[i], 900);
      mini.querySelectorAll("button").forEach(x => x.removeAttribute("aria-current")); b.setAttribute("aria-current", "true");
    }));
  }
  // lo que dice la sección «Calidad que perdura» (solo piezas con baño de rodio, que es de lo que habla)
  const ben = ((textos || {}).calidad || {}).beneficios;
  if (!p.retirada && (p.material || "rodio") === "rodio" && Array.isArray(ben) && ben.length) {
    const ul = document.createElement("ul");
    ul.className = "ficha-puntos";
    ul.innerHTML = ben.slice(0, 3).filter(b => b && b.titulo).map(b => `<li><svg aria-hidden="true"><use href="#i-spark"/></svg>${esc(b.titulo)}</li>`).join("");
    if (ul.children.length) acc.before(ul);
  }
  // celular: barra fija con precio y «Añadir» cuando los botones quedan fuera de la pantalla
  if (!p.agotado && "IntersectionObserver" in window) {
    const barra = document.createElement("div");
    barra.className = "ficha-barra"; barra.setAttribute("aria-hidden", "true");
    const x = MOSTRAR_PRECIOS ? precioDe(p) : null;
    barra.innerHTML = `<span class="fb-foto"><img src="${esc(imgUrl(p.foto, 160))}" alt=""></span>
      <span class="fb-txt"><b>${esc(p.nombre)}</b>${x ? `<span>${pesos(x.ahora)}</span>` : ""}</span>
      <div class="cot cart-ui" data-n="${esc(p.nombre)}"></div>`;
    document.body.appendChild(barra);
    let fuera = false;
    new IntersectionObserver(([e]) => {
      fuera = !e.isIntersecting && e.boundingClientRect.top < 0;
      barra.classList.toggle("on", fuera); barra.setAttribute("aria-hidden", String(!fuera));
      document.documentElement.classList.toggle("con-barra", fuera);
    }).observe(acc);
  }
  const lista = parecidas(p, visibles, 4);
  if (lista.length) { const ul = $("ficha-grid"); lista.forEach(x => ul.appendChild(itemCatalogo(x))); $("ficha-pare").hidden = false; }
}

/* ---------- en vivo: existencias y precios al día sin recargar la página ----------
   Cada minuto (solo con la página a la vista), al volver a la pestaña y al abrir la cotización se revisan
   el inventario (/api/stock) y las fichas publicadas (/data/productos.json). Si una pieza se agota,
   vuelve o cambia de precio, se actualizan el catálogo, las vitrinas, la vista abierta y la cotización. */
const EnVivo = (() => {
  let todos = [], ultimo = 0, ocupado = false;
  const CADA = 60000;
  function iniciar(lista) {
    todos = lista; ultimo = Date.now();
    setInterval(() => { if (!document.hidden) revisar(); }, CADA);
    document.addEventListener("visibilitychange", () => { if (!document.hidden) revisar(15000); });
    addEventListener("focus", () => revisar(15000));
    addEventListener("joha:revisar", () => revisar(8000));
  }
  async function revisar(minimo) {
    if (ocupado || !todos.length || (minimo && Date.now() - ultimo < minimo)) return;
    ocupado = true; ultimo = Date.now();
    try {
      const [st, datos] = await Promise.all([
        sinExistencias(true),
        fetch("/data/productos.json", { cache: "no-cache" }).then(r => (r.ok ? r.json() : null)).catch(() => null)
      ]);
      if (!st.ok) return;
      const cms = datos && Array.isArray(datos.productos) ? new Map(datos.productos.filter(x => x && x.id).map(x => [x.id, x])) : null;
      const cambiadas = [];
      todos.forEach(p => {
        // si la ficha ya no está publicada (se desactivó o se borró), se trata como agotada
        if (cms) { const c = cms.get(p.id); p._agCms = !c || !!c.agotado || !!c.descontinuada; }
        const ag = p._agCms || !!p.retirada || st.agotados.has(p.id) || st.retiradas.has(p.id);
        const pr = st.precios[p.id], conPr = Array.isArray(pr) && pr[0] > 0;
        const precio = conPr ? pr[0] : p._precioBase, antes = conPr ? (pr[1] == null ? null : Number(pr[1])) : p._antesBase;
        if (ag !== !!p.agotado || precio !== p.precio || antes !== p.precio_antes) {
          p.agotado = ag; p.precio = precio; p.precio_antes = antes; cambiadas.push(p);
        }
      });
      if (cambiadas.length) refrescar(cambiadas);
    } catch (e) {} finally { ocupado = false; }
  }
  function refrescar(cambiadas) {
    const porId = new Map(cambiadas.map(p => [p.id, p]));
    if (Catalogo.todos.length) pintarCatalogo(0, "nada");
    // vitrinas, regalos, parecidas…: se cambia solo la tarjeta de la pieza
    document.querySelectorAll("li.item[data-id]").forEach(li => {
      const p = porId.get(li.dataset.id);
      if (!p || li.closest("#grid")) return;
      const n = itemCatalogo(p);
      n.className = li.className.replace(/\bagotado\b/g, "").replace(/\s+/g, " ").trim() + (p.agotado ? " agotado" : "");
      li.replaceWith(n);
    });
    if (lb.open && lbPieza && porId.has(lbPieza.id)) abrir(lbPieza);
    if (Carrito.activo()) {
      const fuera = Carrito.quitarAgotadas();
      if (fuera.length) Carrito.aviso(fuera.length === 1 ? `«${fuera[0]}» se acaba de agotar y la quitamos de tu cotización.` : `${fuera.length} piezas se acaban de agotar y las quitamos de tu cotización: ${fuera.join(", ")}.`);
    }
    // página de una pieza: su botón y su estado cambian, así que se ofrece actualizar
    if (PIEZA_PAGINA && porId.has(PIEZA_PAGINA)) {
      const p = porId.get(PIEZA_PAGINA);
      Carrito.aviso(p.agotado ? "Esta pieza se acaba de agotar." : "Esta pieza se actualizó.", "Ver ahora", () => location.reload());
    }
  }
  return { iniciar, revisar };
})();

/* ---------- arranque ---------- */
(async () => {
  document.querySelectorAll(".wa").forEach(el => el.href = waLink(el.dataset.msg));
  const [datos, ajustes, textos, portada, promo, tipos, stock, temporada, galeria, secciones] = await Promise.all([
    cargar("/data/productos.json", { productos: [] }),
    cargar("/data/ajustes.json", {}),
    cargar("/data/textos.json", {}),
    cargar("/data/portada.json", {}),
    cargar("/data/promo.json", null),
    cargar("/data/tipos.json", null),
    sinExistencias(),
    cargar("/data/temporada.json", null),
    cargar("/data/galeria.json", null),
    cargar("/data/secciones.json", null)
  ]);
  if (tipos && Array.isArray(tipos.tipos) && tipos.tipos.length) {
    TIPOS = tipos.tipos.filter(t => t && t.slug && t.nombre);
    CAT = Object.fromEntries(TIPOS.map(t => [t.slug, t.etiqueta || t.nombre]));
  }
  aplicarTextos(Object.assign({}, textos, { portada: Object.assign({}, (textos || {}).portada, portada) }));
  if (portada && typeof portada.texto_hombre === "string" && portada.texto_hombre.trim()) FRASES.hombre = portada.texto_hombre;
  if (portada && typeof portada.texto_premium === "string" && portada.texto_premium.trim()) FRASES.premium = portada.texto_premium;
  if (portada && typeof portada.rodio_premium === "string" && portada.rodio_premium.trim()) RODIO.premium = portada.rodio_premium;
  if (portada && typeof portada.titulo === "string" && portada.titulo.trim()) {
    // las dos últimas palabras van en dorado y cursiva
    const w = portada.titulo.trim().split(/\s+/), corte = Math.max(1, w.length - 2);
    $("titulo-v").innerHTML = `<span class="sr">JOHA, </span>${esc(w.slice(0, corte).join(" "))} <em>${esc(w.slice(corte).join(" "))}</em>`;
  }
  const todos = (Array.isArray(datos.productos) ? datos.productos : [])
    .filter(p => p && p.nombre && p.foto && CAT[p.tipo]);
  // el inventario del panel marca «Agotado» las piezas que llegaron a cero
  todos.forEach(p => {
    // lo que dice la ficha (sin el inventario): sirve para comparar en las revisiones «en vivo»
    p._agCms = !!p.agotado || !!p.descontinuada; p._precioBase = p.precio; p._antesBase = p.precio_antes;
    if (stock.agotados.has(p.id)) p.agotado = true;
    // retirada: «No se vuelve a traer» o agotada más tiempo del indicado en Ajustes (la decide el servidor)
    if (p.descontinuada || stock.retiradas.has(p.id)) { p.retirada = true; p.agotado = true; }
    const pr = stock.precios[p.id];
    if (Array.isArray(pr) && pr[0] > 0) { p.precio = pr[0]; p.precio_antes = pr[1] == null ? null : Number(pr[1]); }
  });
  // las retiradas salen del catálogo, las vitrinas y la portada; su página sigue existiendo
  const productos = todos.filter(p => !p.retirada);
  MOSTRAR_PRECIOS = (ajustes || {}).mostrar_precios === true;
  const dd = Number((ajustes || {}).descuento_defecto);
  if (Number.isFinite(dd) && dd >= 0 && dd < 90) DTO_DEFECTO = dd;
  if (MOSTRAR_PRECIOS && productos.some(p => p.precio > 0)) {
    $("orden").insertAdjacentHTML("beforeend", '<option value="precio-asc">Precio: menor a mayor</option><option value="precio-desc">Precio: mayor a menor</option>');
  }
  const dn = Number((ajustes || {}).dias_nuevo);
  if (Number.isFinite(dn) && dn >= 0) DIAS_NUEVO = Math.min(120, dn);
  aplicarAjustes(ajustes || {}, secciones);
  aplicarGaleria(galeria, $("ig") && $("ig").isConnected ? $("ig").href : "");
  aplicarPromo(promo, ajustes || {}, temporada);
  aplicarTemporada(temporada, productos);
  aplicarRegalos(productos);
  iniciarCatalogo(productos);
  aplicarSecciones(secciones, productos, todos.filter(p => p.retirada));
  aplicarFicha(todos, productos, textos);   // antes del carrito: así las vitrinas nuevas tienen su botón «Añadir»
  Carrito.iniciar(todos, (ajustes || {}).carrito_activo);
  pintarRuleta(productos, (portada || {}).ruleta, Catalogo.para);
  aplicarPortadaVitrina(portada, productos);
  aplicarEstilo((ajustes || {}).estilo);   // al final: así la animación de entrada ve todo el contenido
  abrirPiezaDeEnlace();
  Cargador.terminar();
  EnVivo.iniciar(todos);
})();
