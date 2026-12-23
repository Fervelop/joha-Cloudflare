# JOHA · Brilla con tu esencia

Sitio web y catálogo de **JOHA**, marca de accesorios y joyería femenina con baño de rodio.
Alojado en **Cloudflare Pages** (publicaciones gratuitas, 500 al mes).

| | |
| --- | --- |
| Sitio | https://joha-jw.pages.dev (o el dominio propio cuando se conecte) |
| Panel de administración | `/admin` en la misma dirección |
| Repositorio | https://github.com/Fervelop/joha-Cloudflare |
| Pedidos | WhatsApp, a través de «Mi cotización» y los botones de cada pieza |

---

## 0. Puesta en marcha en Cloudflare (una sola vez)

1. **Subir este repositorio** a `Fervelop/joha-Cloudflare` (rama `main`).
2. **Cloudflare → Workers & Pages → Create → Pages → Connect to Git** → elegir `Fervelop/joha-Cloudflare`.
   - Project name: `joha-jw` (de ahí sale la dirección `joha-jw.pages.dev`)
   - Production branch: `main`
   - Framework preset: `None`
   - Build command: `npm run build`
   - Build output directory: `dist`
   - Root directory: *(vacío)*
3. **GitHub → Settings → Developer settings → OAuth Apps → New OAuth App**
   - Application name: `Panel JOHA (Cloudflare)`
   - Homepage URL: `https://joha-jw.pages.dev`
   - Authorization callback URL: `https://joha-jw.pages.dev/api/callback`
   - Copiar el **Client ID** y generar un **Client secret**.
4. **Cloudflare → el proyecto → Settings → Variables and Secrets** (entorno *Production*):
   - `GITHUB_CLIENT_ID` = el Client ID (tipo *Text*)
   - `GITHUB_CLIENT_SECRET` = el Client secret (tipo **Secret**)
   - `SITE_URL` = `https://joha-jw.pages.dev` (tipo *Text*)
   - `NODE_VERSION` = `20` (tipo *Text*)
5. **Deployments → Retry deployment** (para que tome las variables).
6. Entrar a `https://joha-jw.pages.dev/admin` → **Iniciar sesión con GitHub**.

Si el nombre `joha-cloudflare` ya está ocupado, Cloudflare asigna otro: usar esa dirección
en los pasos 3 y 4.

---

## 0.1 Base de datos para pedidos e inventario (una sola vez)

Los pedidos y el inventario se guardan en **Cloudflare D1** (gratis). Sin este paso la página
funciona igual, pero no registra pedidos y «Gestión» avisa que falta la base de datos.

1. Cloudflare → **Storage & Databases → D1 SQL Database → Create** → nombre `joha` → Create.
2. Cloudflare → **Workers & Pages → joha-jw → Settings → Bindings → Add → D1 database**
   - Variable name: `DB` (exacto, en mayúsculas)
   - D1 database: `joha`
3. **Deployments → Retry deployment** para que la publicación tome el enlace.
4. Entrar a `/admin`, iniciar sesión y abrir **Pedidos e inventario** (botón abajo a la izquierda)
   o directamente `/admin/gestion/`.

Las tablas se crean solas la primera vez. Opcional: variable `GITHUB_REPO` (por defecto
`Fervelop/joha-Cloudflare`) si el repositorio cambia de nombre.

## 1. Lo que ya está hecho

### Temporada de Navidad y Fin de año
- **Diseño de temporada** (se enciende solo entre las fechas elegidas): franja superior opcional (hoy
  desactivada: se activa escribiendo su texto en Página → Temporada), destellos dorados que caen en la portada, esferas colgantes en la vitrina, etiqueta
  «Edición Navidad», estrella dorada en las tarjetas y ventana de bienvenida «Feliz Navidad». Se adapta a
  las tres líneas (Mujer, Hombre y Premium) y al modo claro u oscuro.
- **Sección «Regalos que brillan»**: muestra hasta 8 piezas disponibles marcadas como
  «¿Sugerir como regalo en temporada?». Si ninguna está marcada (o todas agotadas), la sección no aparece.
- Todo se edita en **Página → Temporada (Navidad y Fin de año)**: activar/desactivar, fechas
  `desde`/`hasta`, textos de la franja, de la sección y de la ventana. No se publican porcentajes de
  descuento: el texto invita a preguntar por ellos.

### Materiales y línea Premium
- Cada pieza tiene **Material**: **Rodio**, **Plata** o **Baño en oro**. **Premium = Plata y Baño en oro**
  (se calcula solo a partir del material); Rodio es la línea normal.
- Tipos: aretes, sets, pulseras, cadenas, collares (y los que se creen en **Tipos de producto**), para
  **Mujer**, **Hombre** o **Unisex**.
- El catálogo tiene dos filas de filtros: tipo y material. Las tarjetas muestran «Tipo · Material».
- **Línea Premium:** tercera opción del selector (Mujer | Hombre | Premium) con su propia paleta azul
  medianoche, oro y plata. Las piezas Premium también salen en Mujer u Hombre con insignia
  «Premium · Baño en oro» o «Premium · Plata». Enlace directo: `?para=premium`.

### Inventario (Gestión → Inventario)
Una sola pestaña con **todas las piezas, activas e inactivas** (reemplaza a la antigua pestaña «Productos»).
- **Colores por existencias:** verde Disponible · ámbar Pocas (stock en el mínimo o menos) · rojo Agotada ·
  gris Sin controlar (no lleva existencias). Las inactivas se ven en gris y dicen «Inactiva».
- **Resumen arriba:** cuántas hay en cada estado (al tocar uno se filtra), valor del inventario (a costo y a
  precio de venta) y espacio usado en Cloudflare (archivos de 20.000).
- **Filtros:** existencias, activas / inactivas, tipo, material, para quién, faltantes (sin precio, sin costo,
  sin foto sin fondo, con cambios sin publicar) y búsqueda. Vista en **tarjetas** o **tabla** (se recuerda).
- **Ordenar:** más recientes (por defecto), precio mayor/menor, activas o inactivas primero, agotadas primero,
  más/menos stock, más vendidas y nombre A-Z.
- En la **tabla**, las acciones de cada fila están en el botón **«⋯»** (editar, precio, compra, contar,
  activar/desactivar, borrar), así la tabla cabe completa; en el celular cada fila se ve compacta.
- **Editar** (botón o tocar la foto): fotos (agregar hasta 6, quitar, ordenar, elegir la principal, foto sin
  fondo), nombre, tipo, para quién, material, fecha, posición, activa, portada, regalo, no se vuelve a traer y
  agotada. Desde ahí mismo: precio/costo/descuento, registrar compra y corregir el stock.
- Los cambios de la ficha quedan «Sin publicar» y **«Publicar N cambios»** los sube en una sola publicación.
  Las fotos que se quitan y no usa ninguna otra pieza se borran en esa misma publicación.
  Precio, costo, compras y conteos se guardan al instante (no publican el sitio).
- **Selección con casillas** (o «Seleccionar las N del filtro»): Activar, Desactivar o **Borrar definitivamente**.
  Borrar quita la ficha, sus fotos y su fila de inventario en una sola publicación, pidiendo escribir **BORRAR**.
  Las ventas y movimientos de esas piezas se conservan.

### Portada que se renueva sola (diseño Vitrina)
- Las joyas sin fondo del inicio salen **en otro orden en cada visita** (hasta 8 al azar).
- Cada producto tiene el campo opcional **«Foto sin fondo para la portada»**: si se sube una foto PNG
  transparente, la pieza entra sola en la portada (con su tarjeta). Las agotadas no salen.
- Las joyas de **Página → Portada → Joyas de la portada** siguen funcionando y se suman a las de los productos.
- En **Carga rápida** cada fila tiene «+ Sin fondo» (o la columna **«Foto sin fondo»** del Excel, o un archivo
  llamado como la foto principal terminando en `-sin-fondo`). Esa foto solo va a la portada: no sale en el catálogo
  ni en la página de la pieza.

### SEO (Google)
- Títulos y descripciones pensados para búsquedas («aretes, collares, cadenas y pulseras», «Colombia», «Soy cliente»),
  sin «femenina». Un solo `h1` por página, `canonical` en inicio, catálogo, cada pieza y privacidad.
- Datos estructurados (schema.org): Organization + WebSite en todas las páginas; en cada pieza Product
  (con precio en COP y disponibilidad que completa la página al cargar el inventario) y BreadcrumbList.
- `sitemap.xml` con fecha, prioridad y la foto de cada pieza; `robots.txt` deja fuera `/admin/` y `/cliente/`.
- Sección «Soy cliente: regístrate gratis» en el inicio y enlace «Beneficios» en el menú.
- **Para aparecer en Google:** entrar a Google Search Console, agregar la propiedad `https://joha-jw.pages.dev`
  (verificación por etiqueta HTML), enviar `sitemap.xml` y pedir indexación del inicio y del catálogo.

### Programa de beneficios y «Soy cliente»
- **Reglas** (en `lib/fidelidad.js`, objeto `REGLAS`):
  - Sello: cada compra **pagada** desde $40.000 (valor ya con descuento). Con 5 sellos: 30 % en la próxima compra
    (máx. $30.000); si esa compra pasa de $200.000: 20 % (máx. $40.000).
  - Recomendación: la persona nueva llega con el código de un cliente (enlace `/?ref=CODIGO`, campo en la cotización
    o al crear su cuenta) y tiene 5 %; quien la recomendó recibe 15 % cuando la compra de la nueva queda pagada.
    Solo cuenta si la nueva nunca había comprado con ese celular, y una sola vez.
  - Redes: publicación con la pieza = $5.000 de saldo; historia = 5 %. El cliente lo reporta en «Soy cliente»
    (usuario + enlace o captura; captura obligatoria si la cuenta es privada) y se aprueba en Gestión → Clientes.
  - Un beneficio por compra; todos vencen a los 60 días.
- **Política de datos y privacidad** en `/privacidad/` (Ley 1581 de 2012), enlazada en el pie de todas las páginas, en la cotización y en «Soy cliente». Revísenla con su abogado o contador.
- **«Soy cliente»** (`/cliente/`, enlace en el menú y en el pie): el cliente escribe su celular; si no tiene cuenta,
  da nombres, apellidos (en campos separados), ciudad e Instagram. La cuenta queda **por activar** hasta que JOHA le envía por WhatsApp, desde
  Gestión → Clientes, un enlace de un solo uso (48 h) para crear su contraseña. «Olvidé mi contraseña» deja un aviso
  en Gestión y se responde igual, con un enlace nuevo. Ve sus sellos, beneficios, código para recomendar, compras
  y el estado de sus menciones. La tarjeta de sellos usa la rosa de JOHA: los sellos ganados se «estampan» uno por uno con brillo, el siguiente late suave y, al completar los 5, la tarjeta resplandece con destellos (sin animación si el teléfono pide reducir movimiento). Si tiene la sesión abierta, en la cotización elige el beneficio a usar.
- **Seguridad:** consultas preparadas (sin inyección SQL), contraseñas con PBKDF2-SHA256 y sal, sesión de 7 días en
  cookie HttpOnly/Secure/SameSite=Strict, enlaces y sesiones guardados solo como hash, límite de intentos (5 claves
  malas por hora y número), control de origen, política de contenido estricta y página fuera de buscadores.
- **Anti-robots (Cloudflare Turnstile, gratis):** protege crear cuenta, entrar con contraseña, «olvidé mi contraseña»
  y crear contraseña. Casi siempre es invisible; solo pide un clic si Cloudflare duda. Cada comprobante sirve una vez
  y se renueva solo tras un intento fallido. Se activa únicamente cuando están **las dos** variables (si falta una, la
  página funciona como antes, sin verificación). Para activarlo:
  1. Cloudflare → **Turnstile** → **Add widget**: nombre «JOHA Soy cliente», dominio `joha-jw.pages.dev` (y tu dominio
     propio si lo conectas), modo **Managed**. Copia la *Site Key* y la *Secret Key*.
  2. Cloudflare → Workers & Pages → el proyecto → **Settings → Variables and Secrets** (Production):
     `TURNSTILE_SITE_KEY` = la Site Key (tipo texto) y `TURNSTILE_SECRET` = la Secret Key (tipo **Secret**).
  3. Vuelve a publicar (un `git push` o «Retry deployment»): las variables aplican desde la siguiente publicación.
  4. Prueba en `/cliente/` en una ventana de incógnito. Si algo falla, borra `TURNSTILE_SECRET` y vuelve a publicar.
  La clave secreta nunca va en el código ni en el repositorio. `TURNSTILE_VERIFY_URL` es solo para pruebas locales.
- **Gestión → Clientes:** cuentas por activar / contraseñas por recuperar (botón que abre WhatsApp con el enlace),
  menciones por revisar (ver captura, aprobar o rechazar), ficha de cada cliente (sellos, beneficios, código,
  recomendaciones), enviar su estado por WhatsApp, editar o bloquear la cuenta y anular beneficios.
- **En Ventas:** cada venta muestra los beneficios disponibles de esa clienta (por celular) para aplicarlos;
  el descuento baja el total y la ganancia. Si el cliente eligió un beneficio en su cotización, se aplica solo al
  marcarla vendida. «Registrar venta» también permite elegir el beneficio.

### Ventas (Gestión → Ventas)
- Cada venta con sus piezas: los **pedidos marcados como vendidos** y las **ventas a mano**
  («+ Registrar venta»: WhatsApp, en persona, Instagram). La venta a mano descuenta el inventario.
- **Vendedor** en cada venta (lista editable en **Página → Ajustes generales → Vendedores**; hoy JOHA y FER).
  El primero de la lista es la tienda: sus ventas no tienen dinero «por entregar».
- **Precio por pieza editable** (botón con el valor «c/u»), por si se vendió más barato o más caro.
- **Pago de el cliente con abonos:** Pagado / Saldo, barra de avance, «+ Abono» e historial (se puede borrar un abono).
- **Entrega del vendedor a JOHA:** lo que el vendedor cobró y aún no entrega, con «+ Entrega».
- Resúmenes: total vendido y ganancia del período, por cobrar a clientas, por entregar por vendedor
  y ventas por vendedor. Filtros por mes, vendedor, Con saldo / Pagadas / Por entregar y búsqueda.
- En «Registrar venta» la lista muestra solo las piezas **disponibles** (con existencias, o sin controlar y no agotadas),
  con cuántas quedan; la casilla «Mostrar también las agotadas» las incluye. Avisa si se venden más de las que hay.
- **Entrega de cada pieza a el cliente:** Pendiente → Lista para entregar → Enviado (transportadora y guía) → Entregado
  (fecha, quién y nota). Botón «Marcar todas como…», «Enviar guía por WhatsApp» con el mensaje listo, filtro
  «Por entregar a clientas», resumen de cuántas faltan y aviso en rojo para las que llevan más de 3 días sin entregar.
  Transportadoras editables en **Página → Ajustes generales → Transportadoras**. Al registrar una venta se elige si
  las piezas quedan pendientes, listas o entregadas en el momento. Las ventas anteriores ya pagadas quedaron entregadas.
- Las ventas anteriores a esta función quedaron como **vendedor JOHA, pagadas y entregadas**.
- Nada de esto genera publicaciones del sitio (vive en la base de datos).
- Los valores en pesos (ventas, abonos, precios, costos) se escriben como en Colombia, con o sin puntos
  (`25.000` o `25000`), aceptan cualquier valor y se muestran con puntos de miles al escribir.

### Ventas: tablero de estados
- Arriba de Ventas hay seis recuadros que también son filtros: **Pendientes** (falta algo), **Por entregar al cliente**,
  **Por cobrar al cliente**, **Por recibir de vendedores**, **Completadas 100 %** (pagada, entregada y con el dinero
  recibido) y **Todas**. Lo pendiente se cuenta en todas las fechas y se ordena del más antiguo al más nuevo; el mes
  elegido solo cambia «Vendido», «Completadas» y «Todas». Cada venta muestra qué le falta o «Completada al 100 %».

### Nueva pieza (una sola, con precio y costo)
- Gestión → Inventario → **+ Nueva pieza** (o «+ Una sola pieza» en Carga rápida): foto principal, más fotos, foto sin
  fondo, nombre, tipo, para quién, material, existencias, costo, precio y aviso de mínimo, todo en un formulario.
  Publica la ficha y deja el inventario listo. En Carga rápida, si una fila trae precio o costo debe traer el stock
  (aunque sea 0), porque el precio vive en el inventario.

### Excel (Gestión → Excel)
- **Descargar**: un .xlsx con Instrucciones, Inventario, Clientes, Ventas (una fila por pieza vendida), Gastos y Compras.
  Las columnas con encabezado vinotinto se pueden corregir (con listas desplegables donde aplica); las grises son para
  consultar. Funciona igual en Google Sheets (Archivo → Importar; al terminar, Archivo → Descargar → .xlsx).
- **Subir** (solo administradores): el panel compara el archivo con los datos actuales y muestra cada cambio
  (antes → después); se eligen cuáles aplicar. Solo corrige registros que ya existen (por su ID): no crea ni borra.
  El servidor vuelve a validar todo y, si un dato no es válido, no aplica nada. Cada importación queda en Equipo →
  Registro de cambios. Existencias: el cambio queda como conteo («Corrección desde Excel»). Pieza, Tipo y Activa se
  dejan listos en Inventario para «Publicar cambios».
- No se conectó Google Sheets directamente a propósito: haría falta guardar una llave de acceso a los datos fuera de
  Cloudflare y las ediciones en la hoja se saltarían los roles del equipo.

### Registrar venta: clientes
- Al escribir el nombre o el celular salen los clientes que coinciden (de Clientes y de ventas y pedidos anteriores);
  al elegir uno se completan los dos datos. Con el celular completo se completa el nombre, y viceversa si el nombre es único.
- Ficha rápida: sellos, beneficios disponibles, si debe plata o piezas sin entregar y sus últimas 3 compras.
- Un cliente nuevo (nombre + celular) queda guardado en Clientes. Desde la ficha de un cliente: «Registrar venta».

### Panel que se actualiza solo
- Cada minuto (solo con Gestión a la vista) y al volver a la pestaña, el panel pide una «firma» diminuta de cambios
  (`/api/admin/firma`: el último número de cada tabla). Solo si cambió algo — otra persona del equipo, un pedido o un
  cliente desde la página — vuelve a cargar los datos y avisa («Llegó 1 pedido nuevo»). Nunca recarga con un
  formulario abierto, mientras se escribe ni con cambios sin publicar en Inventario o Carga rápida: espera a que termines.

### Tarjeta de sellos en la cotización
- La cotización que se envía desde Gestión → Pedidos incluye la tarjeta de sellos: si la compra llega al mínimo
  (40.000) dice que gana 1 sello al confirmar el pago; si no, recuerda el mínimo y cuánto le falta. Si el cliente
  está en el programa, dice cuántos sellos lleva, y siempre enlaza a «Soy cliente».

### Catálogo en vivo
- La página revisa existencias y precios cada minuto (solo con la pestaña a la vista), al volver a la pestaña y al
  abrir la cotización, sin recargar. Si una pieza se agota se marca «Agotado» en el catálogo, las vitrinas y la vista
  abierta, y se quita de la cotización con un aviso; si vuelve o cambia de precio, también se actualiza.
  Los cambios hechos en Gestión (existencias y precios) se ven en menos de un minuto; los de Contenido (fichas),
  cuando termine la publicación.

### Gestión tipo ERP: Equipo, Compras, Dinero y Reportes
- **Equipo** (solo administradores): cada persona entra con **su propia cuenta de GitHub** (debe tener acceso al repositorio) y tiene un rol:
  - **Administrador**: todo.
  - **Vendedor**: Ventas, Pedidos y Clientes. Solo ve y registra **sus** ventas (quedan a su nombre de vendedor) y no ve costos ni ganancias.
  - **Inventario**: Inventario, Por comprar, Movimientos, Carga rápida y Compras.
  - **Solo lectura**: ve todo menos Carga rápida y Equipo, y no puede cambiar nada (por ejemplo, un contador).
  - Mientras la lista esté vacía, todos los que tengan acceso al repositorio entran como administradores (como antes). **Agrégate primero tú como Administrador**; desde ese momento quien no esté en la lista no entra a Gestión. El equipo nunca puede quedar sin un administrador.
  - Los permisos se revisan en el servidor (no basta con ocultar botones). Ojo: el panel de **Contenido** (Decap) depende solo del acceso al repositorio en GitHub.
  - **Registro de cambios**: quién hizo qué y cuándo (los 400 más recientes).
- **Compras**: pedidos a proveedores (Pedida → En camino → Recibida). Al marcarla **recibida**, las piezas suman al inventario, el envío, los impuestos y otros gastos se reparten entre las piezas según su valor, y el costo queda en **costo promedio ponderado**. Lo pagado al proveedor se puede actualizar en cualquier momento («Por pagar a proveedores»). «Registrar compra» en Inventario también usa costo promedio.
- **Dinero**: saldo de cada **medio de pago** (Efectivo, Nequi, Daviplata, Transferencia; se cambian en Contenido → Ajustes generales → Medios de pago). Saldo = saldo inicial + pagos de clientes + aportes − gastos − compras pagadas − pagos a personas − retiros.
  - **Gastos** por categoría (Envíos y domicilios, Empaques y bolsas, Publicidad y redes, Otros…; también se editan en Ajustes).
  - **Caja**: saldo inicial de cada medio (una sola vez), aportes, retiros y traslados entre medios.
  - **Pago a cada quien**: comisiones, utilidades o sueldos, por persona.
  - Al registrar un abono o una venta se elige el **medio de pago**. Los pagos anteriores aparecen como «Sin medio registrado».
- **Reportes**: estado de resultados (ventas brutas, descuentos por beneficios, ventas netas, costo de lo vendido, utilidad bruta, gastos por categoría, utilidad operacional, pagos a personas y resultado), los últimos 12 meses, lo más vendido, por vendedor, por canal y por medio de pago. **Descargar Excel** baja un archivo que abre directo en Excel (también en Dinero y Compras).
- Facturación electrónica (DIAN): no incluida por ahora.

### Uso del plan gratis (Gestión → Resumen)
- **Publicaciones del mes** frente a las 500 del plan gratis de Cloudflare Pages (las de precios, stock,
  pedidos y ventas no cuentan) y **archivos del sitio** frente a 20.000, con cuántas piezas más caben.
  Se ponen en ámbar al 80 % y en rojo al 100 %.
- **Fotos sin uso:** lista las fotos de `public/images/productos` que ya no usa ninguna pieza, tipo ni
  sección, y las borra todas en una sola publicación (el historial de GitHub las conserva).
- Las fotos nuevas se reducen a **1200 px** (antes 1600) en el panel y en Carga rápida.
- Para que un cambio no publique el sitio, el mensaje de commit puede empezar con `[CF-Pages-Skip]`.

### Carga rápida de productos (Gestión → Carga rápida)
- **Varias fotos a la vez:** arrastrar o elegir las fotos; cada foto crea una fila con el nombre sacado
  del archivo (las de WhatsApp quedan sin nombre para escribirlo).
- **Desde Excel o CSV:** descargar la plantilla (botón «Descargar plantilla de Excel»), llenar una fila por
  pieza con el nombre del archivo de su foto en la columna «Foto», importar y luego arrastrar las fotos:
  se emparejan solas por nombre de archivo.
- **Varias fotos de una pieza** (la principal y hasta 5 más), de tres formas:
  - botón **«+ Fotos»** en la fila de la pieza;
  - nombrando los archivos `aretes-flor.jpg`, `aretes-flor-2.jpg`, `aretes-flor (3).jpg`, `aretes_flor_4.png`… y
    arrastrándolos juntos: el que no tiene número es la principal y los demás se unen como fotos extra;
  - en el Excel, columna **«Fotos extra»** con los nombres de archivo separados por comas.
  Se guardan como `<pieza>-foto-2.webp`, `-foto-3.webp`… en «Más fotos» de la ficha.
- **Activo / Inactivo:** interruptor en «Valores para todo el lote» (estado de las piezas nuevas) y en cada fila
  (columna «Estado»; en el Excel, columna opcional «Estado» con «Activo» o «Inactivo»). **Activo** se publica y se
  ve; **Inactivo** guarda la ficha, las fotos y el inventario pero **no se ve en la página**: no entra al
  catálogo, ni tiene página propia, ni sale en el sitemap ni en los precios públicos. En **«Piezas inactivas»**
  (al final de Carga rápida) se ven todas; se marcan las listas y «Activar seleccionadas» las publica juntas.
  También se puede quitar la casilla «¿Inactiva?» en la ficha del producto (panel, filtro «Inactivas»).
  Las fotos de una pieza inactiva sí quedan subidas al sitio, solo que no hay ningún enlace hacia ellas.
- **Valores para todo el lote** (tipo, para quién, material, stock, costo, precio, mínimo, regalo) y
  tabla editable antes de publicar; se revisa que cada fila tenga nombre, tipo y foto.
- Al publicar: fotos reducidas a WebP, fichas creadas y **una sola publicación** en GitHub
  («Carga rápida: N productos»); las existencias quedan registradas en el inventario como compra.
- Máximo 60 piezas por carga.

### Diseño «Vitrina» (se puede volver al anterior)
- **Ajustes generales → Diseño de la página:** «Vitrina» (nuevo) o «Clásico» (como era antes). Con
  Clásico todo lo de esta sección se desactiva y la página vuelve a verse igual que antes.
- **Portada:** **JOHA** gigante con las mismas letras del logo (en vector) y degradado translúcido y la **joya al centro** encima de la palabra
  (fotos PNG sin fondo que se van turnando: la que sale sube y se oculta detrás del menú y la siguiente
  cae desde arriba), botón
  «Ver el catálogo» y WhatsApp, tarjeta de pieza a la derecha y tres datos cortos abajo a la derecha.
  La portada ocupa una pantalla (en pantallas bajas se compacta; en celular muestra solo JOHA, la joya, la frase
  y el botón). Las joyas cambian de a una, y cada una cae cuando su foto ya cargó. Todo se edita en **Página → Portada**.
- **Fotos de la portada:** PNG sin fondo (transparente), de frente, bien iluminadas y recortadas al
  borde de la joya. El panel las convierte a WebP conservando la transparencia.
- **Dije mini bajo el logo del menú:** medalla dorada con la rosa de JOHA que se balancea y da un
  saltito al hacer scroll.
- **Movimiento del dije:** al caer se balancea con fuerza y se va calmando en unos segundos; después se
  mece muy suave todo el tiempo y un poco más al hacer scroll. Las joyas cambian cada 10 segundos;
  la cadena sale de detrás del menú. En cada joya, **«¿Dónde cuelga el dije?»** indica el % de la altura
  de la foto donde la argolla se une a la cadena (el collar de rosa usa 30,5): así solo se mueve el dije.
  Vacío = se mece la joya completa (collares de capas, dijes fijos en la cadena, aretes).
- **Tarjeta de la derecha:** cambia cada 3 segundos entre todas las piezas del catálogo, disponibles o
  agotadas, para mostrar variedad. Al tocarla se abre la pieza.
- **Piezas destacadas:** las tarjetas que giran pasan a su propia franja debajo de la portada.
- **Brillo** que cruza la foto de las tarjetas al pasar el mouse, **entradas suaves** de secciones y
  tarjetas al bajar, **textura de papel fino** y **adorno** (línea, rosa, línea) sobre los títulos.
- Se adapta a Mujer, Hombre y Premium, modo claro y oscuro, y respeta «reducir movimiento».

### Así se ven puestas
- Sección de fotos de clientes o modelos, editable en **Página → Así se ven puestas** (hasta 12 fotos,
  con texto opcional). Aparece sola cuando hay al menos una foto. Usar solo fotos con permiso.

### Experiencia de compra
- **Buscador** en el catálogo (por nombre, tipo o material; ignora tildes) y **Ordenar**: Recomendados,
  Más nuevos o Nombre A–Z. Si no hay resultados, ofrece quitar filtros, ver coincidencias en otra línea
  o preguntar por WhatsApp.
- **Disponibles primero:** las piezas agotadas siempre quedan al final. Casilla **«Solo disponibles»**
  (se recuerda en el navegador) y contador «N piezas · N disponibles».
- **Etiqueta «Nuevo»:** piezas con **Fecha de llegada** de los últimos 21 días (se cambia en Ajustes
  generales → «Días que una pieza se muestra como Nuevo»). Salen primero en «Recomendados». La Carga
  rápida pone la fecha del día sola.
- **Avísame cuando vuelva:** en piezas agotadas (tarjeta y vista ampliada) abre WhatsApp con el mensaje
  y el enlace de la pieza, y registra el interés (sin datos personales) en **Gestión → Por comprar**.
- **Página propia por pieza:** `/catalogo/<nombre-de-archivo>/` (por ejemplo `/catalogo/aretes-de-cruces/`).
  Se crea al publicar, con su título, descripción, foto para compartir (WhatsApp, Instagram, Facebook) y datos
  de producto para Google; todas van en el `sitemap.xml`. Muestra precio, «Añadir a mi cotización», WhatsApp,
  «Ver de cerca» y «También te puede gustar» (mismo tipo y material), y debajo el catálogo completo.
  Al abrir la vista ampliada, la dirección cambia a la de la pieza; «Compartir esta pieza» y los mensajes de
  WhatsApp usan esa dirección. Los enlaces viejos `?pieza=…` siguen funcionando.
- **Piezas que no se vuelven a traer:** casilla «¿No se vuelve a traer?» en cada producto. Además, las piezas
  del inventario que llevan más de 30 días agotadas (Ajustes generales → «Días agotada antes de retirarla») se
  retiran solas; si registras una compra, vuelven solas. Las retiradas salen del catálogo, las vitrinas, la
  portada y «Por comprar» (en Inventario dicen «Retirada del catálogo»). Su página sigue funcionando: dice
  «Esta pieza ya encontró dueña» y sugiere piezas parecidas disponibles.
- **Nombres parejos:** en la página los nombres se muestran con formato uniforme («ARETES CUADRADOS NEGROS» →
  «Aretes Cuadrados Negros»; los asteriscos se quitan y «18K» queda igual). En el panel quedan como se escribieron.
- **Varias fotos en la tarjeta:** si la pieza tiene más de una foto, en computador la segunda aparece al pasar
  el mouse; en el celular se desliza con el dedo entre las fotos (puntos abajo) y un toque abre la pieza.
- **Página de la pieza:** miniaturas de todas las fotos, los tres puntos de «Calidad que perdura» en piezas de
  rodio, botón «Compartir» y, en el celular, una barra fija abajo con foto, precio y «Añadir a mi cotización»
  cuando los botones quedan fuera de la pantalla.
- **Al añadir a la cotización** la tarjeta se convierte en una joya (dije con aro dorado y argolla) y viaja
  en arco hasta la bolsa dejando destellos; la bolsa brilla al recibirla. Sale siempre desde algo visible (si la
  foto quedó fuera de la pantalla, sale del botón) y también se ve con la vista ampliada abierta. Mientras carga el catálogo se ven
  tarjetas que brillan suavemente.
- **Recordatorio de la cotización:** si hay piezas en «Mi cotización», la bolsa late y brilla cada ~25 segundos
  (solo con la página a la vista, sin ventanas abiertas y si el cliente no está tocando nada). Una vez por visita,
  pasados 40 segundos, aparece además la burbuja «Tu cotización te espera · N piezas», que abre la cotización.
- **«Así llega tu pedido»** (Secciones del inicio): fotos del empaque (hasta 3), texto y detalles cortos.
  Viene apagada: actívala con «¿Mostrar?» cuando tengas las fotos.
- **Pie de página:** Tienda, Contacto (WhatsApp con número, Instagram, horario de Ajustes generales) y Entregas
  (el «Texto de entrega» de Ajustes generales).
- **«Ya encontraron dueña»:** sección (Secciones del inicio) con las piezas retiradas; se oculta sola si no hay.
- **Zoom:** clic o toque en la foto para acercar; mover el mouse o el dedo recorre los detalles.
- **Completa el look:** en la vista ampliada sugiere 3 piezas disponibles de otro tipo, de la misma
  línea y preferiblemente del mismo material.
- **Es para regalo:** casilla en «Mi cotización» con mensaje opcional; va en el WhatsApp y queda en la
  nota del pedido en Gestión.

### Loader y transiciones
- **Loader con la rosa de JOHA:** al abrir el sitio la rosa se dibuja en dorado y aparece «JOHA» (solo la primera vez
  de cada visita); al cambiar de página, volver atrás o recargar, aparece ya dibujada y se retira enseguida.
  Espera a que la primera joya de la portada esté lista (máximo 2,5 s) y se retira solo si algo falla.
- **Botones con flecha** («Ver el catálogo» y «Ver catálogo completo»): al tocarlos, el texto se desliza y se apaga,
  la píldora se recoge hacia su centro mientras el círculo dorado viaja al centro, la flecha se vuelve la rosa de
  JOHA, el medallón viaja al centro de la pantalla creciendo y desde ahí se abre el loader (unos 1,7 s en total). Los demás enlaces entre páginas muestran el loader con un fundido.
- Con «reducir movimiento» activado en el dispositivo, todo es un fundido corto, sin animaciones.

### Inicio y página del catálogo
- **Inicio:** portada, piezas destacadas y **«Regalos que brillan»** siempre visible como abrebocas (primero las
  piezas marcadas «regalo», luego destacadas, nuevas y disponibles; hasta 8), con el botón **«Ver catálogo completo»**.
  En temporada, sus textos salen de Página → Temporada.
- **Catálogo completo en `/catalogo/`** (página propia, se genera al publicar): Mujer | Hombre | Premium, buscador,
  filtros, orden y **paginación numerada** (12 por página, «Anterior / Siguiente»). La página, la línea, los
  filtros y la búsqueda quedan en la dirección: se pueden compartir (ej. `/catalogo/?para=hombre&tipo=cadenas`)
  y el botón «atrás» del navegador funciona.
- La vista ampliada tiene alto fijo: la foto queda quieta y solo se desplaza la información; la página de atrás
  no se mueve. En celular se abre como una hoja desde abajo, con el botón de cerrar siempre visible.

### Precios con descuento (antes / ahora)
- **Ajustes generales → Mostrar precios** los enciende o apaga en toda la página.
- El **precio de venta** (lo que se cobra) es el de **Gestión → Inventario** (o la columna Precio de la carga rápida).
- El **precio antes** (tachado) de cada pieza, en **Inventario → Editar**:
  - **Automático:** se calcula con el **% de descuento automático** de Ajustes generales (30 % por defecto),
    redondeado al mil. Es el que usan todas las piezas a las que no se les pone nada.
  - **Personalizado:** se escribe el precio antes o el % y se ve una vista previa.
  - **Sin descuento:** solo se muestra el precio de venta.
- Se ve en tarjetas, vista ampliada, tarjeta de la portada y «Mi cotización» (con subtotal y «Ahorras»), y va en
  el mensaje de WhatsApp. Las piezas sin precio de venta dicen «Consultar precio». Orden por precio en el catálogo.
- Los cambios de precio se ven en la página en menos de un minuto, sin publicar.

### Pedidos e inventario
- **Pedidos:** al enviar «Mi cotización» se piden nombre, celular y ciudad (con autorización de datos) y
  la cotización queda registrada en **Gestión → Pedidos** con un código (por ejemplo `JH-7K2MD`) que
  también va en el mensaje de WhatsApp. Estados: Nueva → Vendida / Cancelada.
- **Mensajes de WhatsApp con estilo JOHA:** el cliente envía su cotización con encabezado, código de pedido,
  cada pieza con su emoji y precio, total en COP, nota y regalo. En cada pedido de Gestión, el botón verde
  **«Enviar cotización por WhatsApp»** abre el chat de el cliente con la respuesta lista: saludo con su
  primer nombre, piezas y precios del inventario, TOTAL, formas de pago y entrega.
  Las formas de pago (medio y número/llave), el texto después de los pagos y el texto de entrega se editan en
  **Página → Ajustes generales**.
- **Inventario:** compradas, vendidas, en stock, mínimo, costo y precio por pieza. Las compras suman;
  marcar un pedido como **vendido** descuenta; deshacer la venta devuelve las existencias.
- **Agotado automático:** una pieza del inventario que llega a 0 se muestra «Agotado» en la página y
  vuelve a estar disponible al registrar una compra. Las piezas «sin controlar» no cambian solas.
- **Por comprar:** sugiere reponer cuando una pieza está bajo su mínimo, se acabaría en menos de 14
  días al ritmo de ventas de los últimos 30, o hay más pedidas que en stock.
- **Resumen:** cotizaciones por atender, ventas y ganancia estimada de 30 días, valor del inventario.
- **Seguridad:** «Gestión» exige la misma sesión de GitHub del panel (cuenta con permiso de escritura en
  el repositorio); costos, precios y datos de clientes nunca se envían a la página pública. El registro
  de pedidos valida las piezas contra el catálogo, limita envíos por hora y solo acepta el propio sitio.
- **Datos personales:** se guardan nombre, celular y ciudad de quien cotiza. Conviene publicar una
  política de tratamiento de datos (Ley 1581 de 2012) y revisar el texto de autorización. Los pedidos
  cancelados se pueden eliminar desde el panel.


### Identidad
- Logo JOHA recreado en vector (rosa, nombre, eslogan, corazón y líneas) con degradado dorado.
- Paleta de marca: rosa, rosa suave, rosa acento, dorado y vino. Tipografías: Bodoni Moda (títulos), Pinyon Script (frases manuscritas) y Jost (textos).
- Favicon (rosa dorada sobre vino), ícono para la pantalla de inicio del celular e imagen de vista previa al compartir el enlace (1200×630).

### Página
- **Portada** con el logo, frase, línea del rodio y tarjetas que giran como ruleta.
- **Catálogo** con selector deslizante **Mujer | Hombre** (las piezas Unisex salen en ambos). Al elegir **Hombre**, toda la página cambia a negro y dorado, la ruleta muestra piezas de hombre y la frase de la portada cambia, filtros por tipo según la línea, **12 piezas por página** con flechas y números, etiqueta «Agotado» y vista ampliada con galería. En celular se cambia de línea deslizando el dedo; `?para=hombre` abre directo el catálogo de hombre.
- **Calidad que perdura**: baño de rodio, no se oxida, no se mancha, acabado en espejo.
- **Cuida tus piezas**: guía de seis consejos.
- **Nuestra esencia** y **Cómo pedir** (tres pasos).
- **«Regalos que brillan»** se arma al azar en cada visita con las piezas disponibles (las marcadas como regalo,
  en portada o nuevas salen más seguido, pero no son las únicas). El botón **«Ver otras»** muestra otra selección.
- **Ventana de bienvenida** configurable (por ahora: precios de lanzamiento). Con «Al entrar a la página» sale
  cuando el cliente llega desde fuera (Instagram, Google, un enlace o escribiendo la dirección); no vuelve a salir
  al regresar al inicio desde el catálogo, con «atrás» ni al recargar. Si sale del sitio y vuelve a entrar, sale de nuevo.
- **Siempre en modo oscuro** (no hay botón de claro/oscuro; una elección vieja de modo claro se borra sola).
- Diseño adaptable a celular, tablet y computador; respeta la preferencia de «reducir movimiento».

### Fotos en grande
- **Celular:** al tocar la foto de una pieza se abre en pantalla completa: pellizcar o doble toque para acercar,
  un dedo para recorrer, deslizar a los lados para ver las otras fotos y hacia abajo (o la X, o «atrás») para cerrar.
  Solo se acerca la foto, no la página.
- **Computador:** clic acerca y el mouse recorre (como antes); el botón de esquinas abre la pantalla completa,
  con rueda del mouse, doble clic, arrastre y flechas del teclado.

### Mi cotización (carrito sin pagos)
- Botón **«Añadir a mi cotización»** en cada pieza y en su vista ampliada, con cantidad en el mismo lugar (máximo 5 por pieza; en 1 el «−» se vuelve basurita).
- Bolsa con contador arriba (computador) y **botón flotante** (celular y tablet).
- Carrito lateral con cantidades, basurita por pieza, nota opcional y sugerencias «Combina con tu cotización».
- **Enviar por WhatsApp** arma el mensaje con la lista y la nota; luego la cotización se vacía, con opción «Recuperar mi lista» durante 10 segundos.
- Las piezas agotadas no se pueden cotizar y salen solas de las listas guardadas.

### Panel de administración (Decap CMS)
- Inicio de sesión con GitHub mediante funciones propias del sitio (`functions/api/auth.js` y `callback.js`); solo entran cuentas con permiso de escritura en el repositorio.
- **Productos** como fichas con miniatura, búsqueda, filtros (Disponibles, Agotados, En la portada) y grupos por tipo.
- Vista previa de la tarjeta, de la ventana de bienvenida y de la portada mientras se edita.
- **Página**: portada, ventana de bienvenida, textos de las secciones y ajustes generales (WhatsApp, Instagram, modo inicial, «Mi cotización» y secciones visibles).
- **Tipos de producto** editables (Aretes, Sets, Anillos…): cada tipo crea su botón de filtro en la página.
- **Publicación directa**: Publicar → Publicar ahora (se quitaron los borradores para simplificar).
- **Asistente de subida de fotos**: limpia los nombres (tildes, ñ, espacios) y reduce las fotos grandes antes de subirlas.
- Apariencia JOHA y tipografía Atkinson Hyperlegible para facilitar la lectura, **sin cursivas** en todo el panel y en Gestión.
- **🎨 Colores y letras** (Página): 6 paletas probadas (JOHA original, Champaña y oro, Perla y plata, Esmeralda, Lavanda, Vino intenso)
  para modo claro y oscuro, colores propios opcionales y letras de títulos, frases manuscritas y texto (listas cortas de fuentes elegantes).
  La vista previa muestra cómo queda y si todo se puede leer; si un color propio deja un texto ilegible, la página usa el de la paleta.
  Solo afecta el catálogo Mujer (Hombre y Premium conservan sus colores). Se aplica al compilar (`scripts/tema.js`, `data/paletas.json`).
- **🧩 Secciones del inicio** (Página): todas las secciones debajo de la portada en una lista que se ordena arrastrando; «¿Mostrar?» oculta
  una sin borrarla. «Agregar sección» crea secciones nuevas: **texto con imagen**, **anuncio (franja)** con fechas de inicio y fin,
  y **vitrina de piezas** (nuevas, destacadas, regalo, un tipo o un material). Cada sección nueva puede tener su enlace en el menú.
  Reemplaza a «Secciones visibles» de Ajustes generales.
- Productos con resumen claro en la lista (tipo, AGOTADO, en portada) y cuadrícula de fotos compacta.
- Panel usable en el celular: menú y listas apiladas, editor a todo el ancho (sin vista previa) y barra de publicar visible.
- **Gestión**: paginación (10, 20 o 50 por página, se recuerda) en pedidos, inventario, por comprar y movimientos; búsqueda en
  inventario; en el celular las tablas se ven como tarjetas con el nombre de cada dato.

### Seguridad y rendimiento
- Cabeceras de seguridad en `public/_headers` (HSTS, anti-incrustación, `nosniff`, política de permisos) y políticas de contenido (CSP) para la página y el panel.
- Inicio de sesión protegido con `state` aleatorio en cookie segura (anti-CSRF); el token solo se entrega a una ventana del mismo sitio; el *Client secret* vive solo en Cloudflare.
- Panel alojado en el propio sitio con versión fija (Decap CMS 3.17.3), fuera de buscadores.
- Solo se publica la carpeta `dist/`: las fichas internas, scripts y configuración no son accesibles desde la web.
- La página solo muestra fotos alojadas en `images/` y trata como texto todo lo que se escribe en el panel.
- Las fotos se reducen (máx. 1200 px) y convierten a WebP al subirlas desde el panel.
- Cada cambio queda registrado en GitHub y se puede revertir.
- Formulario de pedidos protegido sin captcha: campo trampa invisible para bots, rechazo de envíos hechos a los pocos segundos de abrir
  la página, límite por visitante (8 por hora y 20 por día) y límite total de la tienda (120 por hora). «Avísame cuando vuelva» también
  tiene límite total. El código de pedido se valida (`JH-XXXXX`).
- Los botones de las secciones nuevas solo aceptan direcciones del propio sitio (`/…`) o `https://`.

---

## 2. Cómo se usa el panel

1. Entrar a **/admin** → «Iniciar sesión con GitHub».
2. **Productos** → abrir una ficha o «+ producto».
3. Elegir **¿Para quién es?** (Mujer, Hombre o Unisex), el tipo y el **Material** (Rodio, Plata o Baño en oro).
4. Para la foto: **Elige una imagen → Subir nuevo → elegir la foto → Confirmar selección**.
5. **Publicar → Publicar ahora**. Cloudflare publica en uno o dos minutos (la foto nueva se ve en el panel cuando termina).

¿Falta un tipo (por ejemplo Anillos)? Crearlo primero en **Tipos de producto** y luego elegirlo en la pieza.

Consejos:
- **Orden en el catálogo:** número menor aparece primero (10, 20, 30…; usa 15 para intercalar).
- **Portada:** activar «¿Mostrar en la portada?» en las piezas deseadas, o elegir fotos propias en Página → Portada.
- **Negrita en textos:** escribir la palabra entre `**asteriscos**`.
- **Fotos:** JPG, PNG o WebP. Las grandes se reducen solas al subirlas. Las HEIC del iPhone deben exportarse como JPG.

Para dar acceso a otra persona: GitHub → Fervelop/JOHA → Settings → Collaborators → Add people (permiso Write). Pedirle que active la verificación en dos pasos.

---

## 3. Lo que falta por hacer

### Contenido y marca
- [ ] **Logo oficial en vector** (si existe el archivo original del diseñador) para reemplazar la recreación.
- [ ] **Fotos con modelo** usando las piezas (aretes y collares puestos), para «Así se ven puestas».
- [ ] **Manual de identidad visual**: uso del logo, colores, tipografías y ejemplos correctos e incorrectos.
- [ ] **Packaging**: bolsas, cajas, tarjetas y etiquetas con la nueva identidad.
- [ ] **Plantillas para redes** (1:1, 4:5 y 9:16) con el mismo estilo de la página.
- [ ] **Colecciones** con nombre propio, cuando se definan.

### Comercial
- [ ] **Información práctica**: envíos (ciudades y tiempos), formas de pago y cambios, en una sección de preguntas frecuentes.
- [ ] **Recomendaciones de cuidado** confirmadas por JOHA (las actuales son las habituales para baño de rodio).

### Técnico
- [ ] **Dominio propio** (por ejemplo joha.com.co): conectarlo en Cloudflare → Custom domains, cambiar `SITE_URL` y la dirección de la app OAuth de GitHub.
- [ ] **Redirigir la dirección vieja** `joha-jw.netlify.app` a la nueva cuando Netlify vuelva a permitir publicaciones.
- [ ] **Google Search Console** y, si aplica, **perfil de Google Business**.
- [ ] Revisar la página con **Lighthouse** en celular y ajustar lo que salga.
- [ ] Mantener **Decap CMS** actualizado (cada pocos meses, revisar nuevas versiones).

---

## 4. Ideas de nuevas funcionalidades

**Ventas**
- **Combos o sets sugeridos**: armar desde el panel combinaciones (aretes + collar) que se añaden a la cotización con un toque.
- **Más temporadas**: reutilizar «Temporada» para Amor y Amistad o Día de la Madre con su propia paleta.
- **Datos de el cliente** (nombre y ciudad, opcionales) incluidos en el mensaje de la cotización.

**Conocer a los clientes**
- **Medición de visitas** con una herramienta sin cookies (por ejemplo GoatCounter): de dónde llegan y qué piezas se cotizan más. Revisar si se necesita aviso de privacidad (Ley 1581).
- **Registro de cotizaciones** en el panel (piezas y fecha) para ver lo más pedido (por ejemplo con una función de Cloudflare).

**Confianza y comunidad**
- **Opiniones de clientes** reales, con su permiso, editables desde el panel.
- **Galería de Instagram** o sección «Así las lucen» con fotos de clientes (con permiso).

**Experiencia**
- **Versión en inglés**, si se proyecta vender fuera de Colombia.

---

## 5. Estructura del proyecto

| Ruta | Contenido |
| --- | --- |
| `public/index.html` | La página (estructura y estilos). Al publicar se copia también como `/catalogo/`, que muestra solo el catálogo |
| `public/js/app.js` | Catálogo, ruleta, ventana de bienvenida, «Mi cotización», textos y ajustes |
| `public/js/tema.js` | Pone el modo oscuro fijo antes de pintar |
| `public/data/*.json` | Portada, ventana de bienvenida, textos, ajustes y temporada (los edita el panel) |
| `public/data/galeria.json` | Fotos de «Así se ven puestas» |
| `public/data/temporada.json` | Diseño de temporada: fechas, textos de la franja, regalos y ventana |
| `public/images/productos/` | Fotos (las sube el panel) |
| `public/admin/` | Panel: configuración, vista previa, apariencia, asistente de subida y Decap CMS |
| `public/_headers` | Cabeceras de seguridad y caché |
| `public/404.html` | Página de «no encontrada» |
| `content/tipos/*.json` | Tipos de producto (los edita el panel) |
| `content/productos/*.json` | Una ficha por pieza (la edita el panel) |
| `functions/api/auth.js`, `callback.js` | Inicio de sesión del panel con GitHub |
| `functions/api/pedidos.js` | Registra las cotizaciones enviadas (público) |
| `functions/api/aviso.js` | Registra «Avísame cuando vuelva» (público, solo pieza y fecha) |
| `functions/api/stock.js` | Piezas sin existencias, para marcar «Agotado» (público, sin cantidades) |
| `functions/api/admin/*.js` | Rutas privadas de Gestión (pedidos, inventario, movimientos) |
| `lib/admin.js`, `lib/db.js`, `lib/auth.js` | Lógica de Gestión, base de datos D1 y verificación de la sesión |
| `public/admin/gestion/` | Pantalla de Gestión (pedidos, inventario, por comprar, movimientos, carga rápida) |
| `public/admin/gestion/carga.js` | Carga rápida: fotos múltiples, Excel/CSV y publicación en un solo paso |
| `public/admin/gestion/plantilla-productos.xlsx` | Plantilla de Excel para la carga rápida |
| `scripts/build.js` | Construye `dist/` en cada publicación |
| `scripts/compilar.js` | Une tipos y fichas en `dist/data/tipos.json` y `productos.json` |

### Probar en el computador
Requisitos: Node.js 20 o superior y Git.

**Ver la página**
```
npm run build
npx serve dist -l 3000
```
Abrir http://localhost:3000. Después de cambiar archivos, volver a correr `npm run build`.

**Usar el panel en local (sin GitHub)** — en otra terminal, en la carpeta del proyecto:
```
npx decap-server
```
Abrir http://localhost:3000/admin → «Iniciar sesión». Los cambios se guardan en los archivos del
computador (no en internet). Para verlos en la página: `npm run build`. Para publicarlos: `git add`, `git commit`, `git push`.

**Simular Cloudflare** (cabeceras, funciones y base de datos local): `npx wrangler pages dev dist --d1 DB=joha` → http://localhost:8788.

### Subir cambios hechos fuera del panel
```
git pull
# copiar o editar archivos
git add -A
git commit -m "Descripción del cambio"
git push
```
Antes de hacer cambios por código, conviene no publicar desde el panel hasta terminar el `git push`.
