/* Gestión tipo ERP: equipo (usuarios y roles), registro de cambios, gastos, caja por medio de pago,
   compras a proveedores (con costo promedio al recibir) y pagos a cada persona.
   Los reportes se calculan en el navegador con estos datos y los de ventas. */
import { json, ahora, texto, entero, idValido } from "./db.js";

export const ROLES = {
  admin: "Administrador",
  vendedor: "Vendedor",
  inventario: "Inventario",
  lectura: "Solo lectura"
};

/* ---------- quién es y qué puede hacer ---------- */
// Mientras no haya nadie en «Equipo», toda persona con acceso de escritura al repositorio es administradora
// (así funciona igual que antes). Cuando hay equipo, quien no esté en la lista no entra.
export async function rolDe(env, login) {
  const n = await env.DB.prepare("SELECT COUNT(*) AS n FROM usuarios WHERE activo = 1").first();
  if (!n || !n.n) return { login, rol: "admin", nombre: login, vendedor: "", inicial: true };
  const u = await env.DB.prepare("SELECT login, nombre, rol, vendedor FROM usuarios WHERE lower(login) = lower(?) AND activo = 1").bind(login).first();
  return u ? { login: u.login, rol: ROLES[u.rol] ? u.rol : "lectura", nombre: u.nombre || u.login, vendedor: u.vendedor || "" } : null;
}

// rutas y acciones permitidas por rol (el panel además oculta lo que no corresponde)
const PERMISOS = {
  vendedor: {
    pedido: true,
    venta: ["nueva", "precio", "abono", "abono-borrar", "entrega-pieza"],
    fidelidad: ["usar", "quitar", "enlace", "solicitud-cerrar", "captura", "clienta"]
  },
  inventario: {
    movimiento: true, pieza: true,
    erp: ["compra", "compra-estado", "compra-recibir", "compra-borrar", "compra-pago"]
  }
};
export function permitido(yo, metodo, ruta, accion) {
  if (yo.rol === "admin") return true;
  if (metodo === "GET") return yo.rol !== "vendedor" || ["datos", "fidelidad", "erp", "firma"].includes(ruta);
  if (yo.rol === "lectura") return false;
  const p = (PERMISOS[yo.rol] || {})[ruta];
  return p === true || (Array.isArray(p) && p.includes(String(accion || "")));
}

/* registro de cambios: quién hizo qué y cuándo */
export async function anotarCambio(env, yo, ruta, c) {
  try {
    const que = [ruta, c && c.accion, c && c.estado, c && c.tipo].filter(Boolean).join(" · ");
    const det = JSON.stringify(c || {}, (k, v) => (k === "captura" ? undefined : v)).slice(0, 400);
    await env.DB.prepare("INSERT INTO auditoria (fecha, usuario, accion, detalle) VALUES (?, ?, ?, ?)").bind(ahora(), yo.login, texto(que, 80), det).run();
  } catch (e) { /* el registro nunca impide la operación */ }
}

/* ---------- datos ---------- */
export async function erpDatos(env, yo) {
  const admin = yo.rol === "admin";
  const [g, cm, co, ci, pa, us, au] = await env.DB.batch([
    env.DB.prepare("SELECT * FROM gastos ORDER BY fecha DESC, id DESC LIMIT 3000"),
    env.DB.prepare("SELECT * FROM caja_movs ORDER BY fecha DESC, id DESC LIMIT 3000"),
    env.DB.prepare("SELECT * FROM compras ORDER BY fecha DESC, id DESC LIMIT 1000"),
    env.DB.prepare("SELECT * FROM compra_items WHERE compra_id IN (SELECT id FROM compras ORDER BY fecha DESC, id DESC LIMIT 1000) ORDER BY id"),
    env.DB.prepare("SELECT * FROM pagos_personas ORDER BY fecha DESC, id DESC LIMIT 3000"),
    env.DB.prepare("SELECT login, nombre, rol, vendedor, activo, creado FROM usuarios ORDER BY nombre"),
    env.DB.prepare("SELECT id, fecha, usuario, accion, detalle FROM auditoria ORDER BY id DESC LIMIT 400")
  ]);
  const items = new Map();
  ci.results.forEach(i => { if (!items.has(i.compra_id)) items.set(i.compra_id, []); items.get(i.compra_id).push(i); });
  const dinero = admin || yo.rol === "lectura";
  return json({
    yo, roles: ROLES,
    gastos: dinero ? g.results : [],
    caja: dinero ? cm.results : [],
    compras: yo.rol === "vendedor" ? [] : co.results.map(c => ({ ...c, items: items.get(c.id) || [] })),
    pagos: dinero ? pa.results : pa.results.filter(p => yo.vendedor && p.persona === yo.vendedor),
    usuarios: admin ? us.results : [],
    auditoria: admin ? au.results : []
  });
}

/* ---------- acciones ---------- */
const fechaDe = v => (/^\d{4}-\d{2}-\d{2}$/.test(String(v || "")) ? String(v) + "T12:00:00.000Z" : ahora());
const ESTADOS_COMPRA = ["pedido", "en_camino", "recibido", "cancelado"];

export async function erpAccion(env, c, yo) {
  const accion = String(c.accion || ""), t = ahora();
  const id = idValido(c.id);

  /* gastos del negocio */
  if (accion === "gasto") {
    const valor = entero(c.valor, 1, 1e10), categoria = texto(c.categoria, 60), medio = texto(c.medio, 40);
    if (!valor || !categoria) return json({ error: "Escribe el valor y la categoría." }, 400);
    const datos = [fechaDe(c.fecha), categoria, texto(c.descripcion, 200), valor, medio];
    if (id) await env.DB.prepare("UPDATE gastos SET fecha = ?, categoria = ?, descripcion = ?, valor = ?, medio = ? WHERE id = ?").bind(...datos, id).run();
    else await env.DB.prepare("INSERT INTO gastos (fecha, categoria, descripcion, valor, medio, autor, creado) VALUES (?, ?, ?, ?, ?, ?, ?)").bind(...datos, yo.login, t).run();
    return json({ ok: true });
  }
  if (accion === "gasto-borrar") { await env.DB.prepare("DELETE FROM gastos WHERE id = ?").bind(id).run(); return json({ ok: true }); }

  /* caja: saldo inicial, aportes, retiros y traslados entre medios de pago */
  if (accion === "caja") {
    const tipo = ["inicial", "aporte", "retiro", "traslado"].includes(c.tipo) ? c.tipo : "";
    const valor = entero(c.valor, 1, 1e11), medio = texto(c.medio, 40), destino = tipo === "traslado" ? texto(c.destino, 40) : "";
    if (!tipo || !valor || !medio || (tipo === "traslado" && (!destino || destino === medio))) return json({ error: "Revisa el tipo, el valor y el medio de pago." }, 400);
    await env.DB.prepare("INSERT INTO caja_movs (fecha, tipo, medio, destino, valor, nota, autor, creado) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
      .bind(fechaDe(c.fecha), tipo, medio, destino, valor, texto(c.nota, 200), yo.login, t).run();
    return json({ ok: true });
  }
  if (accion === "caja-borrar") { await env.DB.prepare("DELETE FROM caja_movs WHERE id = ?").bind(id).run(); return json({ ok: true }); }

  /* pagos a cada persona (comisiones, utilidades, sueldo: lo que se acuerde) */
  if (accion === "pago") {
    const valor = entero(c.valor, 1, 1e10), persona = texto(c.persona, 40);
    if (!valor || !persona) return json({ error: "Elige la persona y escribe el valor." }, 400);
    await env.DB.prepare("INSERT INTO pagos_personas (fecha, persona, valor, medio, concepto, nota, autor, creado) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
      .bind(fechaDe(c.fecha), persona, valor, texto(c.medio, 40), texto(c.concepto, 60) || "Pago", texto(c.nota, 200), yo.login, t).run();
    return json({ ok: true });
  }
  if (accion === "pago-borrar") { await env.DB.prepare("DELETE FROM pagos_personas WHERE id = ?").bind(id).run(); return json({ ok: true }); }

  /* compras a proveedores */
  if (accion === "compra") {
    const lista = Array.isArray(c.items) ? c.items.slice(0, 200) : [];
    const items = [];
    for (const i of lista) {
      const slug = texto(i && i.slug, 120), cant = entero(i && i.cant, 1, 100000), costo = entero(i && i.costo, 0, 1e9);
      if (!/^[a-z0-9][a-z0-9-]*$/.test(slug) || cant === null || costo === null) return json({ error: "Revisa las piezas de la compra." }, 400);
      items.push({ slug, cant, costo, nombre: texto(i.nombre, 80) || slug });
    }
    const proveedor = texto(c.proveedor, 60);
    if (!proveedor || !items.length) return json({ error: "Escribe el proveedor y agrega al menos una pieza." }, 400);
    const extras = ["envio", "impuestos", "otros", "pagado"].map(k => entero(c[k], 0, 1e10) || 0);
    if (id) {
      const ya = await env.DB.prepare("SELECT estado FROM compras WHERE id = ?").bind(id).first();
      if (!ya) return json({ error: "Esa compra no existe." }, 404);
      if (ya.estado === "recibido") return json({ error: "Una compra recibida ya no se puede editar." }, 400);
      await env.DB.batch([
        env.DB.prepare("UPDATE compras SET proveedor = ?, ref = ?, fecha = ?, envio = ?, impuestos = ?, otros = ?, pagado = ?, medio = ?, nota = ? WHERE id = ?")
          .bind(proveedor, texto(c.ref, 40), fechaDe(c.fecha), ...extras, texto(c.medio, 40), texto(c.nota, 300), id),
        env.DB.prepare("DELETE FROM compra_items WHERE compra_id = ?").bind(id),
        ...items.map(i => env.DB.prepare("INSERT INTO compra_items (compra_id, slug, nombre, cant, costo) VALUES (?, ?, ?, ?, ?)").bind(id, i.slug, i.nombre, i.cant, i.costo))
      ]);
      return json({ ok: true, id });
    }
    const r = await env.DB.prepare(`INSERT INTO compras (proveedor, ref, fecha, estado, envio, impuestos, otros, pagado, medio, nota, autor, creado)
        VALUES (?, ?, ?, 'pedido', ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`)
      .bind(proveedor, texto(c.ref, 40), fechaDe(c.fecha), ...extras, texto(c.medio, 40), texto(c.nota, 300), yo.login, t).first();
    await env.DB.batch(items.map(i => env.DB.prepare("INSERT INTO compra_items (compra_id, slug, nombre, cant, costo) VALUES (?, ?, ?, ?, ?)").bind(r.id, i.slug, i.nombre, i.cant, i.costo)));
    return json({ ok: true, id: r.id });
  }
  if (accion === "compra-estado") {
    const estado = String(c.estado || "");
    if (!["pedido", "en_camino", "cancelado"].includes(estado)) return json({ error: "Estado no válido." }, 400);
    const r = await env.DB.prepare("UPDATE compras SET estado = ? WHERE id = ? AND estado != 'recibido'").bind(estado, id).run();
    if (!r.meta.changes) return json({ error: "Una compra recibida ya no cambia de estado." }, 400);
    return json({ ok: true });
  }
  // lo pagado al proveedor se puede actualizar siempre (también después de recibir)
  if (accion === "compra-pago") {
    const pagado = entero(c.pagado, 0, 1e10);
    if (pagado === null) return json({ error: "Escribe un valor válido." }, 400);
    const r = await env.DB.prepare("UPDATE compras SET pagado = ?, medio = COALESCE(NULLIF(?, ''), medio) WHERE id = ?").bind(pagado, texto(c.medio, 40), id).run();
    if (!r.meta.changes) return json({ error: "Esa compra no existe." }, 404);
    return json({ ok: true });
  }
  if (accion === "compra-borrar") {
    const ya = await env.DB.prepare("SELECT estado FROM compras WHERE id = ?").bind(id).first();
    if (ya && ya.estado === "recibido") return json({ error: "Una compra recibida no se borra (ya sumó al inventario)." }, 400);
    await env.DB.batch([env.DB.prepare("DELETE FROM compra_items WHERE compra_id = ?").bind(id), env.DB.prepare("DELETE FROM compras WHERE id = ?").bind(id)]);
    return json({ ok: true });
  }
  // recibir: el envío, los impuestos y otros gastos se reparten entre las piezas según su valor,
  // las existencias suben y el costo de cada pieza queda en promedio ponderado
  if (accion === "compra-recibir") {
    const co = await env.DB.prepare("SELECT * FROM compras WHERE id = ?").bind(id).first();
    if (!co) return json({ error: "Esa compra no existe." }, 404);
    if (co.estado === "recibido") return json({ error: "Esa compra ya se recibió." }, 400);
    const { results: items } = await env.DB.prepare("SELECT * FROM compra_items WHERE compra_id = ?").bind(id).all();
    const r = costosFinales(items, co.envio + co.impuestos + co.otros);
    const slugs = [...new Set(items.map(i => i.slug))];
    const { results: inv } = await env.DB.prepare(`SELECT slug, stock, costo FROM inventario WHERE slug IN (${slugs.map(() => "?").join(",")})`).bind(...slugs).all();
    const act = new Map(inv.map(x => [x.slug, { stock: Math.max(0, x.stock), costo: x.costo }]));
    const ops = [];
    for (const i of r) {
      const a = act.get(i.slug);
      if (!a) {
        ops.push(env.DB.prepare("INSERT INTO inventario (slug, stock, minimo, costo, precio, actualizado) VALUES (?, ?, 0, ?, 0, ?)").bind(i.slug, i.cant, i.final, t));
        act.set(i.slug, { stock: i.cant, costo: i.final });
      } else {
        const costo = a.stock > 0 && a.costo > 0 ? Math.round((a.stock * a.costo + i.cant * i.final) / (a.stock + i.cant)) : i.final;
        ops.push(env.DB.prepare("UPDATE inventario SET stock = stock + ?, costo = ?, actualizado = ? WHERE slug = ?").bind(i.cant, costo, t, i.slug));
        act.set(i.slug, { stock: a.stock + i.cant, costo });
      }
      ops.push(env.DB.prepare("UPDATE compra_items SET costo_final = ? WHERE id = ?").bind(i.final, i.id));
      ops.push(env.DB.prepare("INSERT INTO movimientos (slug, tipo, cant, valor, fecha, nota, autor) VALUES (?, 'compra', ?, ?, ?, ?, ?)")
        .bind(i.slug, i.cant, i.final, t, texto(`Compra #${id} · ${co.proveedor}${co.ref ? " " + co.ref : ""}`, 140), yo.login));
    }
    ops.push(env.DB.prepare("UPDATE compras SET estado = 'recibido', recibido = ? WHERE id = ?").bind(fechaDe(c.fecha), id));
    await env.DB.batch(ops);
    return json({ ok: true, items: r.map(i => ({ slug: i.slug, final: i.final })) });
  }

  /* equipo: quién entra a Gestión y con qué rol (por su usuario de GitHub) */
  if (accion === "usuario") {
    const login = texto(c.login, 40).replace(/^@/, "");
    if (!/^[A-Za-z0-9-]{1,39}$/.test(login)) return json({ error: "Escribe el usuario de GitHub (solo letras, números y guiones)." }, 400);
    const rol = ROLES[c.rol] ? c.rol : "";
    if (!rol) return json({ error: "Elige el rol." }, 400);
    const activo = c.activo === false ? 0 : 1;
    // que nunca quede el equipo sin un administrador activo
    if (rol !== "admin" || !activo) {
      const otros = await env.DB.prepare("SELECT COUNT(*) AS n FROM usuarios WHERE rol = 'admin' AND activo = 1 AND lower(login) != lower(?)").bind(login).first();
      const total = await env.DB.prepare("SELECT COUNT(*) AS n FROM usuarios").first();
      if (!otros.n && (total.n || rol !== "admin")) return json({ error: "Primero agrega a otra persona como administrador: el equipo debe tener al menos uno." }, 400);
    }
    await env.DB.prepare(`INSERT INTO usuarios (login, nombre, rol, vendedor, activo, creado) VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT(login) DO UPDATE SET nombre = excluded.nombre, rol = excluded.rol, vendedor = excluded.vendedor, activo = excluded.activo`)
      .bind(login.toLowerCase(), texto(c.nombre, 60) || login, rol, texto(c.vendedor, 30), activo, t).run();
    return json({ ok: true });
  }
  if (accion === "usuario-borrar") {
    const login = texto(c.login, 40).toLowerCase();
    if (login === String(yo.login).toLowerCase()) return json({ error: "No puedes quitarte a ti mismo." }, 400);
    const otros = await env.DB.prepare("SELECT COUNT(*) AS n FROM usuarios WHERE rol = 'admin' AND activo = 1 AND lower(login) != ?").bind(login).first();
    if (!otros.n) return json({ error: "El equipo debe tener al menos un administrador." }, 400);
    await env.DB.prepare("DELETE FROM usuarios WHERE lower(login) = ?").bind(login).run();
    return json({ ok: true });
  }
  return json({ error: "Acción desconocida." }, 400);
}

/* reparte los gastos extra entre las piezas según el valor de cada línea (en pesos enteros) */
export function costosFinales(items, extra) {
  const base = items.reduce((s, i) => s + i.cant * i.costo, 0);
  const totalCant = items.reduce((s, i) => s + i.cant, 0) || 1;
  return items.map(i => {
    const parte = base ? extra * (i.cant * i.costo) / base : extra * i.cant / totalCant;
    return { ...i, final: Math.round(i.costo + parte / i.cant) };
  });
}
