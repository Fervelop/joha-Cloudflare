/* Gestión → Clientas: solicitudes de cuenta, menciones en redes, beneficios y su uso en las ventas. */
import { idValido } from "./db.js";
import { json, ahora, texto, entero, sha256, normCel, REGLAS, sincronizar, valorBeneficio, describir, aleatorio } from "./fidelidad.js";

export async function fidDatos(env, request) {
  const sync = await sincronizar(env);
  const [cl, bs, sol, men, ped] = await env.DB.batch([
    env.DB.prepare("SELECT id, celular, nombre, apellidos, ciudad, instagram, estado, codigo, referida_por, creado FROM clientas ORDER BY id DESC LIMIT 3000"),
    env.DB.prepare("SELECT id, clienta_id, tipo, pct, valor, estado, creado, vence, pedido_uso, usado, nota FROM beneficios ORDER BY id DESC LIMIT 5000"),
    env.DB.prepare("SELECT s.id, s.clienta_id, s.tipo, s.creado FROM solicitudes s WHERE s.atendido = '' ORDER BY s.id"),
    env.DB.prepare("SELECT id, clienta_id, tipo, usuario, enlace, estado, creado, revisado, nota, CASE WHEN captura != '' THEN 1 ELSE 0 END AS con_captura FROM menciones ORDER BY id DESC LIMIT 300"),
    env.DB.prepare("SELECT id, celular FROM pedidos ORDER BY id DESC LIMIT 1000")
  ]);
  const clientas = cl.results.map(c => {
    const s = sync.get(c.celular) || { sellos: 0, compras: 0 };
    return { ...c, sellos: s.sellos, compras: s.compras, referidas: cl.results.filter(r => r.referida_por === c.id).length };
  });
  return json({
    reglas: REGLAS,
    clientas,
    beneficios: bs.results.map(b => ({ ...b, ...describir(b) })),
    solicitudes: sol.results,
    menciones: men.results
  });
}

const enDias = d => new Date(Date.now() + d * 86400000).toISOString();

export async function fidAccion(env, c, usuario, request) {
  const accion = String(c.accion || ""), t = ahora();
  const id = idValido(c.id);

  // enlace de un solo uso para activar la cuenta o crear una contraseña nueva (se envía por WhatsApp)
  if (accion === "enlace") {
    const cl = id && await env.DB.prepare("SELECT id, celular, nombre, estado FROM clientas WHERE id = ?").bind(id).first();
    if (!cl || !["pendiente", "activa"].includes(cl.estado)) return json({ error: "Esa persona no tiene una cuenta por activar." }, 400);
    const token = aleatorio(32);
    await env.DB.batch([
      env.DB.prepare("UPDATE enlaces SET usado = 'reemplazado' WHERE clienta_id = ? AND usado = ''").bind(cl.id),
      env.DB.prepare("INSERT INTO enlaces (hash, clienta_id, tipo, creado, expira) VALUES (?, ?, ?, ?, ?)")
        .bind(await sha256(token), cl.id, cl.estado === "activa" ? "clave" : "activar", t, enDias(2))
    ]);
    const url = new URL("/cliente/#t=" + token, request.url).toString();
    return json({ ok: true, url, celular: cl.celular, nombre: cl.nombre, tipo: cl.estado === "activa" ? "clave" : "activar" });
  }
  if (accion === "solicitud-cerrar") {
    await env.DB.prepare("UPDATE solicitudes SET atendido = ? WHERE id = ?").bind(t, id).run();
    return json({ ok: true });
  }
  if (accion === "clienta") {   // corregir datos o bloquear una cuenta
    const cl = id && await env.DB.prepare("SELECT id, estado FROM clientas WHERE id = ?").bind(id).first();
    if (!cl) return json({ error: "No existe." }, 404);
    const estado = ["sin_cuenta", "pendiente", "activa", "bloqueada"].includes(c.estado) ? c.estado : cl.estado;
    await env.DB.batch([
      env.DB.prepare("UPDATE clientas SET nombre = ?, apellidos = ?, ciudad = ?, instagram = ?, estado = ?, actualizado = ? WHERE id = ?")
        .bind(texto(c.nombre, 60), texto(c.apellidos, 60), texto(c.ciudad, 60), texto(c.instagram, 40).replace(/^@+/, "").replace(/[^A-Za-z0-9._]/g, ""), estado, t, id),
      ...(estado !== "activa" ? [env.DB.prepare("DELETE FROM sesiones WHERE clienta_id = ?").bind(id)] : [])
    ]);
    return json({ ok: true });
  }
  if (accion === "captura") {
    const m = id && await env.DB.prepare("SELECT captura FROM menciones WHERE id = ?").bind(id).first();
    return json({ captura: (m && m.captura) || "" });
  }
  if (accion === "mencion") {
    const m = id && await env.DB.prepare("SELECT * FROM menciones WHERE id = ? AND estado = 'revisar'").bind(id).first();
    if (!m) return json({ error: "Esa mención ya se revisó." }, 400);
    const ops = [env.DB.prepare("UPDATE menciones SET estado = ?, revisado = ?, nota = ?, captura = '' WHERE id = ?")   // la captura se borra al revisar
      .bind(c.aprobar ? "aprobada" : "rechazada", t, texto(c.nota, 140), id)];
    if (c.aprobar) ops.push(env.DB.prepare("INSERT INTO beneficios (clienta_id, tipo, pct, valor, estado, creado, vence, origen, nota) VALUES (?, ?, ?, ?, 'disponible', ?, ?, ?, ?)")
      .bind(m.clienta_id, m.tipo, m.tipo === "historia" ? REGLAS.historia : 0, m.tipo === "post" ? REGLAS.post : 0, t, enDias(REGLAS.diasVence), "mencion-" + id, "@" + m.usuario));
    await env.DB.batch(ops);
    return json({ ok: true });
  }
  if (accion === "beneficio-anular") {
    await env.DB.prepare("UPDATE beneficios SET estado = 'anulado', nota = ? WHERE id = ? AND estado = 'disponible'").bind(texto(c.nota, 140) || "Anulado en Gestión", id).run();
    return json({ ok: true });
  }
  // usar un beneficio en una venta: queda como descuento del pedido (uno por compra)
  if (accion === "usar") {
    const r = await usarBeneficio(env, idValido(c.pedido), idValido(c.beneficio));
    return r.error ? json({ error: r.error }, 400) : json({ ok: true, descuento: r.descuento });
  }
  if (accion === "quitar") {
    const pid = idValido(c.pedido);
    const p = pid && await env.DB.prepare("SELECT id, beneficio_id FROM pedidos WHERE id = ?").bind(pid).first();
    if (!p || !p.beneficio_id) return json({ ok: true });
    await env.DB.batch([
      env.DB.prepare("UPDATE beneficios SET estado = CASE WHEN vence < ? THEN 'vencido' ELSE 'disponible' END, pedido_uso = NULL, usado = '' WHERE id = ?").bind(t, p.beneficio_id),
      env.DB.prepare("UPDATE pedidos SET descuento = 0, beneficio_id = NULL, actualizado = ? WHERE id = ?").bind(t, p.id)
    ]);
    return json({ ok: true });
  }
  // si cambian los precios de una venta con beneficio, se recalcula el descuento
  if (accion === "recalcular") {
    const pid = idValido(c.pedido);
    await recalcular(env, pid);
    return json({ ok: true });
  }
  return json({ error: "Acción desconocida." }, 400);
}

export async function recalcular(env, pid) {
  const p = pid && await env.DB.prepare(`SELECT p.id, p.beneficio_id, COALESCE((SELECT SUM(i.cant * i.precio) FROM pedido_items i WHERE i.pedido_id = p.id), 0) AS bruto FROM pedidos p WHERE p.id = ?`).bind(pid).first();
  if (!p || !p.beneficio_id) return;
  const b = await env.DB.prepare("SELECT * FROM beneficios WHERE id = ?").bind(p.beneficio_id).first();
  if (b) await env.DB.prepare("UPDATE pedidos SET descuento = ? WHERE id = ?").bind(valorBeneficio(b, p.bruto), p.id).run();
}

export async function usarBeneficio(env, pid, bid) {
  const t = ahora();
  const p = pid && await env.DB.prepare(`SELECT p.id, p.celular, p.beneficio_id, COALESCE((SELECT SUM(i.cant * i.precio) FROM pedido_items i WHERE i.pedido_id = p.id), 0) AS bruto
    FROM pedidos p WHERE p.id = ?`).bind(pid).first();
  if (!p) return { error: "No existe la venta." };
  if (p.beneficio_id) return { error: "Esta venta ya tiene un beneficio. Quítalo primero." };
  const b = bid && await env.DB.prepare("SELECT b.*, c.celular FROM beneficios b JOIN clientas c ON c.id = b.clienta_id WHERE b.id = ?").bind(bid).first();
  if (!b || b.estado !== "disponible" || b.vence < t) return { error: "Ese beneficio ya no está disponible." };
  if (b.celular !== normCel(p.celular)) return { error: "Ese beneficio es de otra persona (otro celular)." };
  const valor = valorBeneficio(b, p.bruto);
  const r = await env.DB.batch([
    env.DB.prepare("UPDATE beneficios SET estado = 'usado', pedido_uso = ?, usado = ? WHERE id = ? AND estado = 'disponible'").bind(p.id, t, b.id),
    env.DB.prepare("UPDATE pedidos SET descuento = ?, beneficio_id = ?, actualizado = ? WHERE id = ? AND beneficio_id IS NULL").bind(valor, b.id, t, p.id)
  ]);
  if (!r[0].meta.changes) return { error: "Ese beneficio ya no está disponible." };
  return { descuento: valor };
}
