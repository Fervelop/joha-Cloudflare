/* «Soy cliente»: cuenta de la clienta para ver sus beneficios. Ver las medidas de seguridad en lib/fidelidad.js. */
import { hayDB, esquema } from "./db.js";
import {
  json, ahora, texto, sha256, normCel, REGLAS, hashClave, verificarClave, claveValida, limite, anotar, huellaIp,
  crearSesion, sesion, cerrarSesion, resumenClienta, aleatorio
} from "./fidelidad.js";

const NO = "No se pudo completar. Intenta de nuevo.";
const MAX_CAPTURA = 400000;   // caracteres de la imagen en base64 (unos 300 KB)

export async function manejarCliente({ request, env }, accion) {
  const url = new URL(request.url);
  const origen = request.headers.get("Origin");
  if (origen && origen !== url.origin) return json({ error: "Origen no permitido." }, 403);
  if (!hayDB(env)) return json({ error: "El programa de beneficios no está disponible por ahora." }, 503);
  await esquema(env);
  try {
    if (request.method === "GET") {
      if (accion === "yo") return yo(env, request);
      if (accion === "config") return json({ turnstile: env.TURNSTILE_SITE_KEY && env.TURNSTILE_SECRET ? env.TURNSTILE_SITE_KEY : "" });
      return json({ error: "Ruta desconocida." }, 404);
    }
    if (request.method !== "POST") return json({ error: "Método no permitido." }, 405);
    if (!/^application\/json/i.test(request.headers.get("Content-Type") || "")) return json({ error: "Formato no válido." }, 415);
    const crudo = await request.text();
    if (crudo.length > (accion === "mencion" ? MAX_CAPTURA + 4000 : 4000)) return json({ error: "Los datos son demasiado grandes." }, 413);
    let c;
    try { c = JSON.parse(crudo); } catch (e) { return json({ error: "Formato no válido." }, 400); }
    if (!c || typeof c !== "object") return json({ error: "Formato no válido." }, 400);
    if (["registro", "clave", "olvide", "crear-clave"].includes(accion) && !(await humano(env, request, c))) return json({ error: "No pudimos verificar que eres una persona. Recarga la página e intenta de nuevo." }, 400);
    if (accion === "entrar") return entrar(env, request, c);
    if (accion === "registro") return registro(env, request, c);
    if (accion === "clave") return entrarClave(env, request, c);
    if (accion === "olvide") return olvide(env, request, c);
    if (accion === "crear-clave") return crearClave(env, request, c);
    if (accion === "mencion") return mencion(env, request, c);
    if (accion === "salir") return json({ ok: true }, 200, { "Set-Cookie": await cerrarSesion(env, request) });
    return json({ error: "Ruta desconocida." }, 404);
  } catch (e) {
    return json({ error: NO }, 500);
  }
}

/* verificación anti-robots de Cloudflare (Turnstile): se exige solo si están las dos claves
   (si faltara la del sitio, nadie podría registrarse). TURNSTILE_VERIFY_URL es solo para pruebas locales. */
async function humano(env, request, c) {
  if (!env.TURNSTILE_SECRET || !env.TURNSTILE_SITE_KEY) return true;
  if (!texto(c.cf, 2048)) return false;
  const f = new FormData();
  f.append("secret", env.TURNSTILE_SECRET);
  f.append("response", texto(c.cf, 2048));
  f.append("remoteip", request.headers.get("CF-Connecting-IP") || "");
  try {
    const r = await fetch(env.TURNSTILE_VERIFY_URL || "https://challenges.cloudflare.com/turnstile/v0/siteverify", { method: "POST", body: f });
    return !!(await r.json()).success;
  } catch (e) { return false; }
}

async function entrar(env, request, c) {
  const ip = await huellaIp(request);
  if (await limite(env, ip + ":buscar", 40, 60)) return json({ error: "Demasiados intentos. Espera un rato e intenta de nuevo." }, 429);
  await anotar(env, ip + ":buscar");
  const cel = normCel(c.celular);
  if (!cel) return json({ error: "Escribe un celular válido de 10 números." }, 400);
  const cl = await env.DB.prepare("SELECT estado FROM clientas WHERE celular = ?").bind(cel).first();
  return json({ paso: cl && cl.estado === "activa" ? "clave" : cl && cl.estado === "pendiente" ? "pendiente" : "registro" });
}

async function registro(env, request, c) {
  const ip = await huellaIp(request);
  if (await limite(env, ip + ":registro", 6, 60)) return json({ error: "Demasiados intentos. Espera un rato e intenta de nuevo." }, 429);
  const cel = normCel(c.celular), nombre = texto(c.nombre, 60), apellidos = texto(c.apellidos, 60), ciudad = texto(c.ciudad, 60);
  const instagram = texto(c.instagram, 40).replace(/^@+/, "").replace(/[^A-Za-z0-9._]/g, "");
  if (!cel || nombre.length < 2 || apellidos.length < 2 || ciudad.length < 2) return json({ error: "Escribe tus nombres, tus apellidos, tu celular de 10 números y tu ciudad." }, 400);
  if (c.acepta !== true) return json({ error: "Debes aceptar el tratamiento de datos para crear tu cuenta." }, 400);
  await anotar(env, ip + ":registro");
  const t = ahora();
  let cl = await env.DB.prepare("SELECT * FROM clientas WHERE celular = ?").bind(cel).first();
  if (cl && cl.estado === "activa") return json({ paso: "clave" });
  if (cl && cl.estado === "pendiente") return json({ paso: "pendiente" });
  if (cl) {
    await env.DB.prepare("UPDATE clientas SET nombre = ?, apellidos = ?, ciudad = ?, instagram = ?, estado = 'pendiente', acepta = ?, actualizado = ? WHERE id = ? AND estado = 'sin_cuenta'")
      .bind(nombre, apellidos, ciudad, instagram, t, t, cl.id).run();
  } else {
    const base = nombre.normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase().replace(/[^A-Z]/g, "").slice(0, 6) || "AMIGA";
    for (let i = 0; i < 4 && !cl; i++) {
      const codigo = `JOHA-${base}${aleatorio(3).toUpperCase().replace(/[^A-Z2-9]/g, "X").slice(0, 3)}`;
      try {
        await env.DB.prepare(`INSERT INTO clientas (celular, nombre, apellidos, ciudad, instagram, estado, codigo, acepta, creado, actualizado)
          VALUES (?, ?, ?, ?, ?, 'pendiente', ?, ?, ?, ?)`).bind(cel, nombre, apellidos, ciudad, instagram, codigo, t, t, t).run();
      } catch (e) { /* código repetido u otra solicitud al mismo tiempo */ }
      cl = await env.DB.prepare("SELECT * FROM clientas WHERE celular = ?").bind(cel).first();
    }
    if (!cl) return json({ error: NO }, 500);
  }
  // código de quien la recomendó: solo si es una persona que aún no ha comprado
  const codigo = texto(c.codigo, 20).toUpperCase().replace(/\s+/g, "");
  if (codigo && !cl.referida_por) {
    const quien = await env.DB.prepare("SELECT id, celular FROM clientas WHERE codigo = ?").bind(codigo).first();
    const compras = await env.DB.prepare("SELECT celular FROM pedidos WHERE estado = 'vendida'").all();
    const yaCompro = compras.results.some(p => normCel(p.celular) === cel);
    if (quien && quien.id !== cl.id && quien.celular !== cel && !yaCompro)
      await env.DB.prepare("UPDATE clientas SET referida_por = ? WHERE id = ? AND referida_por IS NULL").bind(quien.id, cl.id).run();
  }
  const ya = await env.DB.prepare("SELECT id FROM solicitudes WHERE clienta_id = ? AND tipo = 'activar' AND atendido = ''").bind(cl.id).first();
  if (!ya) await env.DB.prepare("INSERT INTO solicitudes (clienta_id, tipo, creado) VALUES (?, 'activar', ?)").bind(cl.id, t).run();
  return json({ paso: "pendiente" });
}

async function entrarClave(env, request, c) {
  const ip = await huellaIp(request), cel = normCel(c.celular), clave = String(c.clave || "").slice(0, 200);
  if (!cel || !clave) return json({ error: "Escribe tu celular y tu contraseña." }, 400);
  if (await limite(env, "cel:" + cel, 5, 60) || await limite(env, ip + ":clave", 20, 60))
    return json({ error: "Demasiados intentos fallidos. Por seguridad espera una hora o escríbenos por WhatsApp." }, 429);
  const cl = await env.DB.prepare("SELECT id, clave, estado FROM clientas WHERE celular = ?").bind(cel).first();
  const ok = await verificarClave(clave, cl && cl.estado === "activa" ? cl.clave : "");
  if (!ok || !cl || cl.estado !== "activa") {
    await anotar(env, "cel:" + cel); await anotar(env, ip + ":clave");
    return json({ error: "El celular o la contraseña no coinciden." }, 401);
  }
  return json({ ok: true }, 200, { "Set-Cookie": await crearSesion(env, request, cl.id) });
}

async function olvide(env, request, c) {
  const ip = await huellaIp(request), cel = normCel(c.celular);
  const respuesta = json({ ok: true, mensaje: "Listo. Te escribiremos por WhatsApp para verificar que eres tú y enviarte un enlace para crear una contraseña nueva." });
  if (!cel || await limite(env, ip + ":olvide", 5, 60) || await limite(env, "olv:" + cel, 2, 24 * 60)) return respuesta;
  await anotar(env, ip + ":olvide"); await anotar(env, "olv:" + cel);
  const cl = await env.DB.prepare("SELECT id FROM clientas WHERE celular = ? AND estado = 'activa'").bind(cel).first();
  if (cl) {
    const ya = await env.DB.prepare("SELECT id FROM solicitudes WHERE clienta_id = ? AND tipo = 'clave' AND atendido = ''").bind(cl.id).first();
    if (!ya) await env.DB.prepare("INSERT INTO solicitudes (clienta_id, tipo, creado) VALUES (?, 'clave', ?)").bind(cl.id, ahora()).run();
  }
  return respuesta;   // la misma respuesta exista o no la cuenta
}

async function crearClave(env, request, c) {
  const ip = await huellaIp(request);
  if (await limite(env, ip + ":enlace", 15, 60)) return json({ error: "Demasiados intentos. Espera un rato." }, 429);
  await anotar(env, ip + ":enlace");
  const token = texto(c.token, 100);
  if (!/^[A-Za-z0-9_-]{30,100}$/.test(token)) return json({ error: "El enlace no es válido. Pídenos uno nuevo por WhatsApp." }, 400);
  const e = await env.DB.prepare("SELECT e.hash, e.clienta_id, c.celular FROM enlaces e JOIN clientas c ON c.id = e.clienta_id WHERE e.hash = ? AND e.usado = '' AND e.expira > ?")
    .bind(await sha256(token), ahora()).first();
  if (!e) return json({ error: "El enlace venció o ya se usó. Pídenos uno nuevo por WhatsApp." }, 400);
  if (c.solo_revisar === true) return json({ ok: true });
  const clave = String(c.clave || ""), mal = claveValida(clave, e.celular);
  if (mal) return json({ error: mal }, 400);
  if (clave !== String(c.clave2 || "")) return json({ error: "Las contraseñas no coinciden." }, 400);
  const t = ahora();
  await env.DB.batch([
    env.DB.prepare("UPDATE clientas SET clave = ?, estado = 'activa', actualizado = ? WHERE id = ?").bind(await hashClave(clave), t, e.clienta_id),
    env.DB.prepare("UPDATE enlaces SET usado = ? WHERE clienta_id = ? AND usado = ''").bind(t, e.clienta_id),
    env.DB.prepare("DELETE FROM sesiones WHERE clienta_id = ?").bind(e.clienta_id),     // cierra las sesiones abiertas
    env.DB.prepare("UPDATE solicitudes SET atendido = ? WHERE clienta_id = ? AND atendido = ''").bind(t, e.clienta_id)
  ]);
  return json({ ok: true }, 200, { "Set-Cookie": await crearSesion(env, request, e.clienta_id) });
}

async function yo(env, request) {
  const s = await sesion(env, request);
  if (!s) return json({ error: "Tu sesión terminó. Vuelve a entrar." }, 401);
  const r = await resumenClienta(env, s, true);
  return json(Object.assign(r, { instagram: s.instagram, ciudad: s.ciudad }));
}

const RED = /^https:\/\/(www\.|m\.)?(instagram\.com|tiktok\.com|vm\.tiktok\.com|facebook\.com|fb\.watch)\/[^\s<>"']{1,300}$/i;
async function mencion(env, request, c) {
  const s = await sesion(env, request);
  if (!s) return json({ error: "Tu sesión terminó. Vuelve a entrar." }, 401);
  const tipo = c.tipo === "historia" ? "historia" : c.tipo === "post" ? "post" : "";
  const usuario = texto(c.usuario, 40).replace(/^@+/, "").replace(/[^A-Za-z0-9._]/g, "");
  const enlace = texto(c.enlace, 320);
  const captura = String(c.captura || "");
  if (!tipo) return json({ error: "Elige si fue una publicación o una historia." }, 400);
  if (!usuario) return json({ error: "Escribe el usuario desde el que nos etiquetaste." }, 400);
  if (enlace && !RED.test(enlace)) return json({ error: "El enlace debe ser de Instagram, TikTok o Facebook." }, 400);
  if (captura && (!/^data:image\/(webp|jpeg|png);base64,[A-Za-z0-9+/=]+$/.test(captura) || captura.length > MAX_CAPTURA)) return json({ error: "La captura no es válida o es muy pesada." }, 400);
  if (!enlace && !captura) return json({ error: "Pega el enlace o sube una captura (si tu cuenta es privada, la captura es obligatoria)." }, 400);
  const compras = await env.DB.prepare("SELECT celular FROM pedidos WHERE estado = 'vendida'").all();
  if (!compras.results.some(p => normCel(p.celular) === s.celular)) return json({ error: "Este beneficio es para quienes ya han comprado en JOHA." }, 403);
  if (await limite(env, "men:" + s.id, 6, 24 * 60)) return json({ error: "Ya enviaste varias hoy. Las estamos revisando." }, 429);
  await anotar(env, "men:" + s.id);
  await env.DB.prepare("INSERT INTO menciones (clienta_id, tipo, usuario, enlace, captura, estado, creado) VALUES (?, ?, ?, ?, ?, 'revisar', ?)")
    .bind(s.id, tipo, usuario, enlace, captura, ahora()).run();
  return json({ ok: true, mensaje: `¡Gracias! La revisaremos pronto. Si se aprueba, verás ${tipo === "post" ? `$${REGLAS.post.toLocaleString("es-CO")} de saldo` : `${REGLAS.historia} % de descuento`} en tus beneficios.` });
}
