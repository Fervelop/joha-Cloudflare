/* Modo oscuro por defecto. Si la persona eligió otro modo, se respeta.
   Se ejecuta antes de pintar la página para evitar parpadeo. */
try {
  var t = localStorage.getItem("joha-tema");
  if (t === "dark" || t === "light") document.documentElement.dataset.theme = t;
} catch (e) {}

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
