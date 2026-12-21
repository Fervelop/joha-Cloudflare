/* «Soy cliente» (JOHA): entrar con celular y contraseña, ver sellos y beneficios, compartir el código
   de recomendación y reportar etiquetas en redes. Todo el texto se pinta escapado (sin HTML de terceros). */
(function () {
  "use strict";
  const app = document.getElementById("app");
  const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const pesos = n => "$\u00a0" + Math.round(n || 0).toLocaleString("es-CO");
  const fecha = f => { const d = new Date(f); return isNaN(d) ? "" : d.toLocaleDateString("es-CO", { day: "numeric", month: "short", year: "numeric" }); };
  const cel10 = v => { let d = String(v || "").replace(/\D/g, ""); if (d.length === 12 && d.startsWith("57")) d = d.slice(2); return d; };
  let WA = "573183623168", TS = "", estado = { celular: "" };

  /* ---------- servidor ---------- */
  async function api(ruta, cuerpo) {
    const r = await fetch("/api/cliente/" + ruta, cuerpo ? {
      method: "POST", credentials: "same-origin",
      headers: { "Content-Type": "application/json" }, body: JSON.stringify(cuerpo)
    } : { credentials: "same-origin" });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(d.error || "No se pudo completar. Intenta de nuevo."), { status: r.status });
    return d;
  }

  /* ---------- verificación anti-robots (solo si JOHA la activó) ---------- */
  let tsListo = null;
  function cargarTurnstile() {
    if (!TS || tsListo) return tsListo;
    tsListo = new Promise(ok => {
      window.joha_ts = ok;
      const s = document.createElement("script");
      s.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?onload=joha_ts&render=explicit";
      s.async = true; s.onerror = () => ok(false); document.head.appendChild(s);
    });
    return tsListo;
  }
  // Devuelve obtener(): espera el comprobante (normalmente invisible: solo pide un clic si Cloudflare duda)
  // y obtener.reset(): cada comprobante sirve una sola vez, así que se renueva después de cada intento.
  async function widget(cont) {
    const nada = Object.assign(async () => "", { reset() {} });
    if (!TS || !cont) return nada;
    const cargo = await Promise.race([cargarTurnstile(), new Promise(r => setTimeout(() => r(false), 12000))]);
    if (cargo === false || !window.turnstile) {
      cont.innerHTML = '<p class="ts-aviso">No cargó la verificación anti-robots. Revisa tu conexión o desactiva el bloqueador de anuncios para esta página y recárgala.</p>';
      return nada;
    }
    let token = "";
    const esperando = [];
    const listo = t => { token = t || ""; if (token) esperando.splice(0).forEach(f => f(token)); };
    const id = window.turnstile.render(cont, {
      sitekey: TS, theme: "dark", language: "es", appearance: "interaction-only",
      callback: listo, "expired-callback": () => { token = ""; }, "error-callback": () => { token = ""; }
    });
    const obtener = () => token ? Promise.resolve(token) : new Promise(r => { esperando.push(r); setTimeout(() => r(""), 20000); });
    obtener.reset = () => { token = ""; try { window.turnstile.reset(id); } catch (e) {} };
    return obtener;
  }

  /* ---------- vistas ---------- */
  function pintar(html) { app.innerHTML = html; const f = app.querySelector("[autofocus]"); if (f) f.focus(); }
  const error = (form, t) => { const e = form.querySelector(".error"); e.textContent = t; e.hidden = !t; };
  function ocupar(form, si) { form.querySelectorAll("button, input").forEach(x => { x.disabled = si; }); }

  function vistaInicio(msg) {
    pintar(`<div class="intro">
        <span class="script">Te damos la bienvenida</span>
        <h1>Soy cliente</h1>
        <p class="sub">Mira tus sellos, tus beneficios y tu código para recomendar JOHA a quien quieras.</p>
        <div class="mini-tarjeta" aria-hidden="true">${medallas(2, 5, true)}</div>
      </div>
      ${msg ? `<p class="ok">${esc(msg)}</p>` : ""}
      <form id="f" novalidate>
        <label for="cel">Tu celular</label>
        <input id="cel" type="tel" inputmode="numeric" autocomplete="tel" maxlength="16" placeholder="300 123 4567" value="${esc(estado.celular)}" autofocus required>
        <p class="error" role="alert" hidden></p>
        <button class="btn" type="submit">Continuar</button>
      </form>
      ${reglasHtml()}`);
    const f = app.querySelector("#f");
    f.addEventListener("submit", async e => {
      e.preventDefault();
      const c = cel10(f.cel.value);
      if (!/^3\d{9}$/.test(c)) return error(f, "Escribe tu celular de 10 números (empieza por 3).");
      estado.celular = c; ocupar(f, true);
      try {
        const r = await api("entrar", { celular: c });
        if (r.paso === "clave") vistaClave();
        else if (r.paso === "pendiente") vistaPendiente();
        else vistaRegistro();
      } catch (x) { ocupar(f, false); error(f, x.message); }
    });
  }

  function vistaRegistro() {
    let ref = "";
    try { ref = localStorage.getItem("joha-ref") || ""; } catch (e) {}
    pintar(`<h1>Crea tu cuenta</h1>
      <p class="sub">Celular <b>${esc(estado.celular)}</b> · <a href="#" id="otro">cambiar</a></p>
      <form id="f" novalidate>
        <div class="dos">
          <div><label for="nom">Nombres</label><input id="nom" autocomplete="given-name" maxlength="60" autofocus required></div>
          <div><label for="ape">Apellidos</label><input id="ape" autocomplete="family-name" maxlength="60" required></div>
        </div>
        <label for="ciu">Ciudad</label><input id="ciu" autocomplete="address-level2" maxlength="60" required>
        <label for="ig">Usuario de Instagram <small>(opcional)</small></label><input id="ig" maxlength="40" placeholder="@tu.usuario" autocapitalize="none">
        <label for="cod">¿Te recomendó alguien? Su código <small>(opcional)</small></label><input id="cod" maxlength="20" placeholder="JOHA-…" value="${esc(ref)}" autocapitalize="characters">
        <label class="chk"><input type="checkbox" id="acepta"> <span>Autorizo a JOHA a tratar mis datos para el programa de beneficios y a contactarme por WhatsApp. <a href="/privacidad/" target="_blank" rel="noopener">Ver la política de datos</a></span></label>
        <div class="ts"></div>
        <p class="error" role="alert" hidden></p>
        <button class="btn" type="submit">Crear mi cuenta</button>
      </form>
      <p class="nota">Por seguridad, te escribiremos por WhatsApp a este número con un enlace para crear tu contraseña.</p>`);
    app.querySelector("#otro").addEventListener("click", e => { e.preventDefault(); vistaInicio(); });
    const f = app.querySelector("#f");
    const cf = widget(f.querySelector(".ts"));
    f.addEventListener("submit", async e => {
      e.preventDefault();
      if (f.nom.value.trim().length < 2 || f.ape.value.trim().length < 2 || f.ciu.value.trim().length < 2) return error(f, "Escribe tus nombres, tus apellidos y tu ciudad.");
      if (!f.acepta.checked) return error(f, "Marca la autorización de datos para continuar.");
      ocupar(f, true);
      try {
        const r = await api("registro", { celular: estado.celular, nombre: f.nom.value, apellidos: f.ape.value, ciudad: f.ciu.value, instagram: f.ig.value, codigo: f.cod.value, acepta: true, cf: await (await cf)() });
        if (r.paso === "clave") vistaClave(); else vistaPendiente(true);
      } catch (x) { (await cf).reset(); ocupar(f, false); error(f, x.message); }
    });
  }

  function vistaPendiente(recien) {
    const msg = encodeURIComponent(`Hola JOHA 🌷 ${recien ? "Acabo de crear" : "Tengo"} mi cuenta en «Soy cliente» con el celular ${estado.celular}. ¿Me ayudan a activarla?`);
    pintar(`<h1>${recien ? "¡Listo! Ya casi" : "Tu cuenta está por activar"}</h1>
      <p class="sub">Para proteger tus datos, la activamos por WhatsApp: te enviaremos un enlace al <b>${esc(estado.celular)}</b> para que crees tu contraseña.</p>
      <p>Si quieres que sea más rápido, escríbenos:</p>
      <a class="btn" href="https://wa.me/${esc(WA)}?text=${msg}" target="_blank" rel="noopener">Escribir a JOHA por WhatsApp</a>
      <p class="nota"><a href="#" id="otro">Usar otro celular</a></p>`);
    app.querySelector("#otro").addEventListener("click", e => { e.preventDefault(); vistaInicio(); });
  }

  function vistaClave() {
    pintar(`<h1>Hola de nuevo ✨</h1>
      <p class="sub">Celular <b>${esc(estado.celular)}</b> · <a href="#" id="otro">cambiar</a></p>
      <form id="f" novalidate>
        <label for="cl">Contraseña</label>
        <div class="clave"><input id="cl" type="password" autocomplete="current-password" maxlength="72" autofocus required><button type="button" class="ver" aria-label="Mostrar contraseña">Ver</button></div>
        <div class="ts"></div>
        <p class="error" role="alert" hidden></p>
        <button class="btn" type="submit">Entrar</button>
      </form>
      <p class="nota"><a href="#" id="olvide">Olvidé mi contraseña</a></p>`);
    app.querySelector("#otro").addEventListener("click", e => { e.preventDefault(); vistaInicio(); });
    app.querySelector("#olvide").addEventListener("click", e => { e.preventDefault(); vistaOlvide(); });
    verClave();
    const f = app.querySelector("#f");
    const cf = widget(f.querySelector(".ts"));
    f.addEventListener("submit", async e => {
      e.preventDefault();
      if (!f.cl.value) return error(f, "Escribe tu contraseña.");
      ocupar(f, true);
      try { await api("clave", { celular: estado.celular, clave: f.cl.value, cf: await (await cf)() }); f.cl.value = ""; panel(); }
      catch (x) { (await cf).reset(); ocupar(f, false); f.cl.value = ""; error(f, x.message); f.cl.focus(); }
    });
  }

  function vistaOlvide() {
    pintar(`<h1>Recuperar contraseña</h1>
      <p class="sub">Te escribiremos por WhatsApp al <b>${esc(estado.celular)}</b> para verificar que eres tú y enviarte un enlace para crear una contraseña nueva.</p>
      <form id="f" novalidate><div class="ts"></div><p class="error" role="alert" hidden></p><button class="btn" type="submit">Pedir ayuda</button></form>
      <p class="nota"><a href="#" id="volver">Volver</a></p>`);
    app.querySelector("#volver").addEventListener("click", e => { e.preventDefault(); vistaClave(); });
    const f = app.querySelector("#f");
    const cf = widget(f.querySelector(".ts"));
    f.addEventListener("submit", async e => {
      e.preventDefault(); ocupar(f, true);
      try { const r = await api("olvide", { celular: estado.celular, cf: await (await cf)() }); vistaInicio(r.mensaje); }
      catch (x) { (await cf).reset(); ocupar(f, false); error(f, x.message); }
    });
  }

  // enlace enviado por WhatsApp: /cliente/#t=…  (el token va después de «#», no llega a los registros del servidor)
  async function vistaCrearClave(token) {
    try { await api("crear-clave", { token, solo_revisar: true }); }
    catch (x) { return vistaInicio(x.message); }
    pintar(`<h1>Crea tu contraseña</h1>
      <p class="sub">Mínimo 8 caracteres, con letras y números. No la compartas con nadie: JOHA nunca te la va a pedir.</p>
      <form id="f" novalidate>
        <label for="c1">Contraseña</label>
        <div class="clave"><input id="c1" type="password" autocomplete="new-password" maxlength="72" autofocus required><button type="button" class="ver" aria-label="Mostrar contraseña">Ver</button></div>
        <label for="c2">Repite la contraseña</label>
        <input id="c2" type="password" autocomplete="new-password" maxlength="72" required>
        <ul class="req" aria-live="polite"><li data-r="largo">8 caracteres o más</li><li data-r="mix">Letras y números</li><li data-r="igual">Las dos coinciden</li></ul>
        <div class="ts"></div>
        <p class="error" role="alert" hidden></p>
        <button class="btn" type="submit">Guardar y entrar</button>
      </form>`);
    verClave();
    const f = app.querySelector("#f");
    const req = () => {
      const a = f.c1.value, b = f.c2.value;
      const ok = { largo: a.length >= 8, mix: /[A-Za-zÁÉÍÓÚÑáéíóúñ]/.test(a) && /\d/.test(a), igual: !!a && a === b };
      f.querySelectorAll("[data-r]").forEach(li => li.classList.toggle("si", ok[li.dataset.r]));
      return Object.values(ok).every(Boolean);
    };
    f.addEventListener("input", req);
    const cf = widget(f.querySelector(".ts"));
    f.addEventListener("submit", async e => {
      e.preventDefault();
      if (!req()) return error(f, "Revisa los requisitos de la contraseña.");
      ocupar(f, true);
      try { await api("crear-clave", { token, clave: f.c1.value, clave2: f.c2.value, cf: await (await cf)() }); panel(); }
      catch (x) { (await cf).reset(); ocupar(f, false); error(f, x.message); }
    });
  }

  function verClave() {
    app.querySelectorAll(".clave .ver").forEach(b => b.addEventListener("click", () => {
      const i = b.previousElementSibling, ver = i.type === "password";
      i.type = ver ? "text" : "password"; b.textContent = ver ? "Ocultar" : "Ver";
      b.setAttribute("aria-label", ver ? "Ocultar contraseña" : "Mostrar contraseña");
    }));
  }

  function reglasHtml(R) {
    R = R || { selloMinimo: 40000, referidaNueva: 5, referidora: 15, historia: 5, post: 5000, diasVence: 60, sellos: { pct: 30, tope: 30000, grande: 200000, pctGrande: 20, topeGrande: 40000 } };
    return `<section class="reglas"><h2>Así funcionan tus beneficios</h2><ul>
      <li><b>Tarjeta de sellos:</b> cada compra desde ${pesos(R.selloMinimo)} suma un sello. Con 5 sellos tienes <b>${R.sellos.pct} %</b> en tu próxima compra (máximo ${pesos(R.sellos.tope)}; si la compra pasa de ${pesos(R.sellos.grande)}, ${R.sellos.pctGrande} % hasta ${pesos(R.sellos.topeGrande)}).</li>
      <li><b>Recomienda JOHA:</b> la persona que recomiendes tiene <b>${R.referidaNueva} %</b> en su primera compra y tú <b>${R.referidora} %</b> cuando compre.</li>
      <li><b>Etiquétanos:</b> una publicación con tu pieza JOHA te da <b>${pesos(R.post)}</b> de saldo; una historia, <b>${R.historia} %</b>.</li>
      <li>Usas un beneficio por compra y cada uno dura ${R.diasVence} días.</li></ul></section>`;
  }

  /* tarjeta de sellos: cada sello es la rosa de JOHA; los ganados se «estampan» uno por uno */
  function medallas(n, total, mini) {
    return Array.from({ length: total }, (_, i) => `<span class="medalla d${i}${i < n ? " on" : i === n && !mini ? " sig" : ""}" aria-hidden="true">
      <span class="cara"><svg viewBox="2 -4 106 89"><use href="#rosa"/></svg>${i < n ? `<span class="brillo"></span>` : ""}</span></span>`).join("");
  }

  /* ---------- panel de la clienta ---------- */
  async function panel() {
    pintar(`<p class="cargando">Cargando tus beneficios…</p>`);
    let d;
    try { d = await api("yo"); }
    catch (x) { return x.status === 401 ? vistaInicio() : pintar(`<p class="error">${esc(x.message)}</p>`); }
    try { localStorage.setItem("joha-cliente-sesion", "1"); } catch (e) {}
    const disp = d.beneficios.filter(b => b.estado === "disponible");
    const otros = d.beneficios.filter(b => b.estado !== "disponible").slice(0, 10);
    const enlace = location.origin + "/?ref=" + encodeURIComponent(d.codigo);
    const compartir = `Te recomiendo JOHA 💕 Con mi código *${d.codigo}* tienes ${d.reglas.referidaNueva} % en tu primera compra: ${enlace}`;
    const est = { usado: "Usado", vencido: "Vencido", anulado: "Anulado" };
    const premio = disp.find(b => b.tipo === "sellos");
    const faltan = d.tarjeta - d.sellos;
    pintar(`<div class="hola"><div><span class="script">Hola,</span><h1>${esc(d.nombre)}</h1></div><button type="button" class="link" id="salir">Salir</button></div>
      <section class="tarjeta-sellos${premio && !d.sellos ? " completa" : ""}" aria-label="Tarjeta de sellos: ${d.sellos} de ${d.tarjeta}">
        <div class="ts-cab"><svg class="ts-logo" viewBox="0 0 341 180" aria-hidden="true"><use href="#logo-mark" width="341" height="180"/></svg><span class="script">Tarjeta de sellos</span></div>
        <div class="sellos">${medallas(premio && !d.sellos ? d.tarjeta : d.sellos, d.tarjeta)}</div>
        <p class="ts-pie">${premio && !d.sellos ? `<b>¡Completaste tu tarjeta!</b> Tu ${esc(premio.que.split(" (")[0])} te espera en tus beneficios.`
          : `<b>${d.sellos} de ${d.tarjeta}</b> · ${faltan === 1 ? "¡con tu próxima compra desde " + pesos(d.reglas.selloMinimo) + " completas la tarjeta!" : `te ${faltan === 1 ? "falta" : "faltan"} ${faltan}; cada compra desde ${pesos(d.reglas.selloMinimo)} suma un sello`}`}</p>
        ${premio && !d.sellos ? `<span class="destellos" aria-hidden="true">${"<i>✦</i>".repeat(8)}</span>` : ""}
      </section>
      <section><h2>Tus beneficios</h2>
        ${disp.length ? `<ul class="bens">${disp.map((b, i) => `<li class="ben cupon d${Math.min(i, 9)}"><div class="cupon-izq"><svg viewBox="2 -4 106 89" aria-hidden="true"><use href="#rosa"/></svg></div><div class="cupon-der"><b>${esc(b.titulo)}</b><span>${esc(b.que)}</span><small>Vence el ${fecha(b.vence)}</small></div></li>`).join("")}</ul>
          <p class="nota">Para usarlo, elígelo al enviar tu cotización desde la página (con tu sesión abierta) o dinos cuál quieres por WhatsApp. Uno por compra.</p>`
          : `<p class="vacio">Aún no tienes beneficios disponibles.</p>`}
        ${otros.length ? `<details><summary>Beneficios anteriores</summary><ul class="bens viejos">${otros.map(b => `<li class="ben"><b>${esc(b.titulo)}</b><span>${esc(est[b.estado] || b.estado)}</span></li>`).join("")}</ul></details>` : ""}
      </section>
      <section><h2>Recomienda JOHA</h2>
        <p>Tu código: <b class="codigo">${esc(d.codigo)}</b></p>
        <p class="nota">Quien use tu código tiene ${d.reglas.referidaNueva} % en su primera compra y tú ${d.reglas.referidora} % cuando compre.${d.referidas.total ? ` Has recomendado a ${d.referidas.total} ${d.referidas.total === 1 ? "persona" : "personas"}; ${d.referidas.compraron} ya ${d.referidas.compraron === 1 ? "compró" : "compraron"}.` : ""}</p>
        <div class="acc"><a class="btn" href="https://wa.me/?text=${encodeURIComponent(compartir)}" target="_blank" rel="noopener">Compartir por WhatsApp</a><button type="button" class="btn sec" id="copiar">Copiar enlace</button></div>
      </section>
      <section><h2>¿Nos etiquetaste en redes?</h2>
        <p class="nota">Publicación con tu pieza JOHA: ${pesos(d.reglas.post)} de saldo. Historia: ${d.reglas.historia} % en tu próxima compra. Lo revisamos y, si se aprueba, aparece en tus beneficios.</p>
        <form id="men" novalidate>
          <fieldset class="tipo"><legend>¿Qué fue?</legend><label class="chk"><input type="radio" name="tipo" value="post" checked> Publicación</label><label class="chk"><input type="radio" name="tipo" value="historia"> Historia</label></fieldset>
          <label for="usu">Usuario desde el que nos etiquetaste</label><input id="usu" maxlength="40" value="${esc(d.instagram ? "@" + d.instagram : "")}" placeholder="@tu.usuario" autocapitalize="none">
          <label for="enl">Enlace <small>(si tu cuenta es pública)</small></label><input id="enl" type="url" maxlength="300" placeholder="https://www.instagram.com/p/…">
          <span class="et-cap">Captura de pantalla <small>(obligatoria si tu cuenta es privada)</small></span>
          <label class="btn sec subir" for="cap">Subir captura</label><input id="cap" class="oculto" type="file" accept="image/jpeg,image/png,image/webp">
          <img class="cap-prev" id="cap-prev" alt="" hidden>
          <p class="error" role="alert" hidden></p>
          <button class="btn" type="submit">Enviar para revisión</button>
        </form>
        ${d.menciones.length ? `<ul class="mens">${d.menciones.map(m => `<li><span>${m.tipo === "post" ? "Publicación" : "Historia"} · @${esc(m.usuario)} · ${fecha(m.creado)}</span><b class="m-${esc(m.estado)}">${{ revisar: "En revisión", aprobada: "Aprobada", rechazada: "No aprobada" }[m.estado] || ""}</b>${m.nota && m.estado === "rechazada" ? `<small>${esc(m.nota)}</small>` : ""}</li>`).join("")}</ul>` : ""}
      </section>
      ${d.historial && d.historial.length ? `<section><h2>Tus compras</h2><ul class="compras">${d.historial.map(h => `<li><span>${fecha(h.fecha)}</span><span>${h.piezas.map(esc).join("<br>")}</span><b>${pesos(h.total)}</b></li>`).join("")}</ul></section>` : ""}
      ${reglasHtml(d.reglas)}`);
    app.querySelector("#salir").addEventListener("click", async () => {
      try { await api("salir", {}); } catch (e) {}
      try { localStorage.removeItem("joha-cliente-sesion"); } catch (e) {}
      vistaInicio("Cerraste tu sesión.");
    });
    app.querySelector("#copiar").addEventListener("click", async e => {
      try { await navigator.clipboard.writeText(enlace); e.target.textContent = "¡Copiado!"; }
      catch (x) { prompt("Copia tu enlace:", enlace); }
    });
    mencionForm();
  }

  function mencionForm() {
    const f = app.querySelector("#men");
    let captura = "";
    f.cap.addEventListener("change", async () => {
      const file = f.cap.files[0]; captura = "";
      const prev = app.querySelector("#cap-prev");
      prev.hidden = true;
      if (!file) return;
      try { captura = await reducir(file); prev.src = captura; prev.hidden = false; error(f, ""); }
      catch (x) { error(f, "No pudimos leer esa imagen. Prueba con otra captura."); f.cap.value = ""; }
    });
    f.addEventListener("submit", async e => {
      e.preventDefault();
      const enlace = f.enl.value.trim();
      if (!f.usu.value.trim()) return error(f, "Escribe el usuario desde el que nos etiquetaste.");
      if (!enlace && !captura) return error(f, "Pega el enlace o sube una captura.");
      ocupar(f, true);
      try {
        const r = await api("mencion", { tipo: f.tipo.value, usuario: f.usu.value, enlace, captura });
        await panel();
        const ok = document.createElement("p"); ok.className = "ok"; ok.textContent = r.mensaje;
        app.querySelector("#men").before(ok);
      } catch (x) { ocupar(f, false); error(f, x.message); }
    });
  }
  // captura más liviana: máximo 1000 px y en WebP
  async function reducir(file) {
    if (!/^image\/(jpeg|png|webp)$/.test(file.type)) throw new Error("tipo");
    const bmp = await createImageBitmap(file);
    for (const [lado, q] of [[1000, 0.72], [800, 0.6], [640, 0.5]]) {
      const k = Math.min(1, lado / Math.max(bmp.width, bmp.height));
      const c = document.createElement("canvas");
      c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
      c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
      const url = c.toDataURL("image/webp", q);
      if (url.length < 380000) return url.startsWith("data:image/webp") ? url : c.toDataURL("image/jpeg", q);
    }
    throw new Error("pesada");
  }

  /* ---------- arranque ---------- */
  // enlace de WhatsApp: se lee el token y se quita de la barra de direcciones y del historial
  function enlaceEnHash() {
    const m = location.hash.match(/^#t=([A-Za-z0-9_-]{30,100})$/);
    if (!m) return false;
    history.replaceState(null, "", location.pathname);
    vistaCrearClave(m[1]);
    return true;
  }
  addEventListener("hashchange", enlaceEnHash);
  (async () => {
    try { const a = await (await fetch("/data/ajustes.json")).json(); if (/^57\d{10}$/.test(a.whatsapp || "")) WA = a.whatsapp; } catch (e) {}
    try { TS = (await api("config")).turnstile || ""; } catch (e) {}
    if (enlaceEnHash()) return;
    try { const d = await fetch("/api/cliente/yo", { credentials: "same-origin" }); if (d.ok) return panel(); } catch (e) {}
    vistaInicio();
  })();
})();
