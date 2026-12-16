/* La página es siempre en modo oscuro (ya no hay botón de claro/oscuro).
   Se borra la elección guardada de antes para que nadie quede en modo claro. */
document.documentElement.dataset.theme = "dark";
try { localStorage.removeItem("joha-tema"); } catch (e) {}

/* Línea Hombre o Premium si el enlace lo pide: ?para=hombre · ?para=premium */
try {
  var l = new URLSearchParams(location.search).get("para");
  if (l === "hombre" || l === "premium") document.documentElement.dataset.linea = l;
} catch (e) {}

/* Loader: la rosa se dibuja completa solo la primera vez de cada visita; al cambiar de página,
   volver atrás o recargar, aparece ya dibujada y se retira rápido. */
try {
  if (sessionStorage.getItem("joha-trans") || sessionStorage.getItem("joha-visto")) document.documentElement.classList.add("cg-ya");
  sessionStorage.removeItem("joha-trans");
  sessionStorage.setItem("joha-visto", "1");
} catch (e) {}
