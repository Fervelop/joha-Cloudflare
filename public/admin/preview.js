/* Vista previa del panel: muestra cada producto como se verá en la página. */
(function () {
  if (!window.CMS || !window.h || !window.createClass) return;
  var CAT = { aretes: "Aretes", sets: "Set de collar y aretes", collares: "Collares y pulseras" };
  // nombres actuales de los tipos (publicados)
  fetch("/data/tipos.json", { cache: "no-cache" }).then(function (r) { return r.ok ? r.json() : null; }).then(function (d) {
    if (d && d.tipos) d.tipos.forEach(function (t) { CAT[t.slug] = t.etiqueta || t.nombre; });
  }).catch(function () {});

  var Producto = createClass({
    asset: function (p) { return p ? String(this.props.getAsset(p)) : ""; },
    render: function () {
      var e = this.props.entry;
      var d = function (k) { return e.getIn(["data", k]); };
      var self = this;
      var img = this.asset(d("image"));
      var gal = d("galeria");
      var extras = gal && gal.toJS ? gal.toJS().map(function (g) { return self.asset(g && g.foto); }).filter(Boolean) : [];
      var fotos = (img ? [img] : []).concat(extras);
      var agotado = d("agotado") === true, destacado = d("destacado") === true;
      var nombre = d("nombre") || "Nombre de la pieza";

      var foto = function (src, cls) {
        return src
          ? h("div", { className: "ph " + (cls || "") },
              h("img", { className: "fill", src: src, alt: "" }),
              h("img", { className: "main", src: src, alt: "" }))
          : h("div", { className: "ph vacio" }, "Sube la foto principal");
      };

      return h("div", { className: "pv" },
        h("p", { className: "rot" }, "Así se verá en el catálogo"),
        h("div", { className: "card" },
          h("div", { className: "tarjeta" },
            agotado ? h("span", { className: "badge" }, "Agotado") : null,
            foto(img, agotado ? "gris" : ""),
            fotos.length > 1 ? h("span", { className: "mas" }, fotos.length + " fotos") : null),
          h("h3", null, nombre),
          h("span", { className: "cat" }, CAT[d("tipo")] || d("tipo") || "Elige el tipo")),
        h("ul", { className: "estado" },
          h("li", { className: agotado ? "no" : "si" }, agotado ? "Agotado: se muestra con etiqueta y no sale en la portada" : "Disponible"),
          h("li", { className: destacado && !agotado ? "si" : "off" },
            destacado ? (agotado ? "Marcado para la portada, pero no saldrá porque está agotado" : "Sale en la ruleta de la portada") : "No sale en la portada"),
          h("li", { className: d("material") === "plata" || d("material") === "oro" ? "si" : "off" },
            "Material: " + ({ rodio: "Rodio", plata: "Plata (línea Premium)", oro: "Baño en oro (línea Premium)" }[d("material") || "rodio"])),
          d("regalo") === true ? h("li", { className: "si" }, "Sugerido como regalo de temporada") : null,
          h("li", { className: "off" }, "Catálogo: " + ({ mujer: "Mujer", hombre: "Hombre", unisex: "Mujer y Hombre (unisex)" }[d("para") || "mujer"] || "Mujer")),
          h("li", { className: "off" }, "Posición en el catálogo: " + (d("orden") != null ? d("orden") : "100"))),
        fotos.length > 1
          ? h("div", null,
              h("p", { className: "rot" }, "Fotos al abrir la pieza"),
              h("div", { className: "galeria" }, fotos.map(function (f, i) {
                return h("div", { key: i, className: "mini" }, h("img", { src: f, alt: "" }));
              })))
          : null
      );
    }
  });

  CMS.registerPreviewStyle("/admin/preview.css");
  CMS.registerPreviewTemplate("productos", Producto);
  /* ---------- ventana de bienvenida ---------- */
  var Promo = createClass({
    render: function () {
      var e = this.props.entry, d = function (k) { return e.getIn(["data", k]); };
      var img = d("imagen") ? String(this.props.getAsset(d("imagen"))) : "";
      var frec = { visita: "cada vez que abren la página", sesion: "una vez por visita", una_vez: "solo la primera vez" }[d("frecuencia")] || "cada vez que abren la página";
      return h("div", { className: "pv" },
        h("p", { className: "rot" }, d("activa") === false ? "La ventana está apagada: no se mostrará." : "Así se verá la ventana (" + frec + ")"),
        h("div", { className: "promo" + (d("activa") === false ? " off" : "") },
          img ? h("img", { className: "promo-img", src: img, alt: "" }) : h("img", { className: "promo-logo", src: "/admin/logo-joha.svg", alt: "" }),
          h("h2", null, d("titulo") || "Título"),
          d("frase") ? h("p", { className: "frase" }, d("frase")) : null,
          h("p", { className: "txt" }, d("texto") || ""),
          h("span", { className: "b1" }, d("boton_catalogo") || "Ver el catálogo"),
          d("mostrar_whatsapp") === false ? null : h("span", { className: "b2" }, d("boton_whatsapp") || "Pedir por WhatsApp")),
        d("hasta") ? h("p", { className: "rot" }, "Se deja de mostrar después del " + String(d("hasta"))) : null
      );
    }
  });

  /* ---------- portada ---------- */
  var Portada = createClass({
    render: function () {
      var e = this.props.entry, self = this;
      var r = e.getIn(["data", "ruleta"]);
      var origen = r && r.get("origen");
      var fotos = r && r.get("fotos") ? r.get("fotos").toJS() : [];
      return h("div", { className: "pv" },
        h("p", { className: "rot" }, "Frase de la portada"),
        h("p", { className: "lede" }, e.getIn(["data", "texto"]) || ""),
        h("p", { className: "rodio" }, "◆ " + (e.getIn(["data", "rodio"]) || "")),
        h("p", { className: "rot" }, origen === "fotos"
          ? (fotos.length ? "Tarjetas que giran: tus fotos" : "Elegiste fotos propias pero no hay ninguna: se usarán las piezas marcadas")
          : "Tarjetas que giran: las piezas marcadas «Mostrar en la portada» que no estén agotadas"),
        origen === "fotos" && fotos.length
          ? h("div", { className: "galeria" }, fotos.map(function (f, i) {
              return h("div", { key: i, className: "mini grande" }, f.foto ? h("img", { src: String(self.props.getAsset(f.foto)), alt: "" }) : null);
            }))
          : null,
        h("p", { className: "rot" }, "Cambian cada " + ((r && r.get("segundos")) || 4) + " segundos")
      );
    }
  });

  /* ---------- colores y letras ---------- */
  var PAL = null;
  fetch("/data/paletas.json", { cache: "no-cache" }).then(function (r) { return r.ok ? r.json() : null; }).then(function (d) { PAL = d; }).catch(function () {});
  function hex6(c) {
    c = String(c || "").trim();
    if (!/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(c)) return null;
    if (c.length === 4) c = "#" + c.slice(1).split("").map(function (x) { return x + x; }).join("");
    return c.toUpperCase();
  }
  function lum(c) {
    var n = parseInt(c.slice(1), 16);
    var ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map(function (v) { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); });
    return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
  }
  function contraste(a, b) { var x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); }
  var Tema = createClass({
    componentDidMount: function () { var self = this; if (!PAL) setTimeout(function () { self.forceUpdate(); }, 700); },
    render: function () {
      var e = this.props.entry, d = function (k) { var v = e.getIn(["data", k]); return v && v.toJS ? v.toJS() : v; };
      if (!PAL) return h("div", { className: "pv" }, h("p", { className: "rot" }, "Cargando paletas…"));
      var base = PAL.paletas[d("paleta")] || PAL.paletas.joha;
      var C = Object.assign({}, base.claro), O = Object.assign({}, base.oscuro);
      if (d("personalizar") === true) {
        var pc = d("claro") || {}, po = d("oscuro") || {};
        Object.keys(C).forEach(function (k) { var v = hex6(pc[k]); if (v) C[k] = v; });
        Object.keys(O).forEach(function (k) { var v = hex6(po[k]); if (v) O[k] = v; });
      }
      var chk = [
        ["Texto sobre el fondo · claro", contraste(C.texto, C.fondo), 4.5],
        ["Texto sobre tarjetas · claro", contraste(C.texto, C.tarjetas), 4.5],
        ["Texto secundario · claro", contraste(C.texto_suave, C.fondo), 3.5],
        ["Texto sobre el fondo · oscuro", contraste(O.texto, O.fondo), 4.5],
        ["Texto sobre tarjetas · oscuro", contraste(O.texto, O.tarjetas), 4.5],
        ["Texto secundario · oscuro", contraste(O.texto_suave, O.fondo), 3.5],
        ["Botones rosados", contraste(C.texto, C.rosa), 3]
      ];
      var ft = d("fuente_titulos") || "Bodoni Moda", fm = d("fuente_manuscrita") || "Pinyon Script", fx = d("fuente_texto") || "Jost";
      var F = PAL.fuentes, url = "https://fonts.googleapis.com/css2?" + [F.titulos[ft], F.texto[fx], F.manuscrita[fm]].filter(Boolean).map(function (f) { return "family=" + f; }).join("&") + "&display=swap";
      var muestra = function (modo, M, oscuro) {
        var fondo = M.fondo, tar = M.tarjetas, tx = M.texto, sv = M.texto_suave;
        return h("div", { className: "tm", style: { background: fondo, color: tx, fontFamily: "'" + fx + "',sans-serif" } },
          h("span", { className: "tm-modo", style: { color: sv } }, modo),
          h("p", { className: "tm-script", style: { fontFamily: "'" + fm + "',cursive", color: C.acento } }, "Para alguien especial"),
          h("h2", { style: { fontFamily: "'" + ft + "',serif" } }, "Regalos que brillan"),
          h("p", { style: { color: sv } }, "Una selección de piezas para regalar, o para regalarte."),
          h("div", { className: "tm-card", style: { background: tar, borderColor: C.dorado } },
            h("div", { className: "tm-foto", style: { background: oscuro ? O.fondo : C.rosa_suave } }),
            h("b", { style: { fontFamily: "'" + ft + "',serif" } }, "Aretes Flor Dorada"),
            h("span", { style: { color: sv } }, "$45.000")),
          h("span", { className: "tm-btn", style: oscuro ? { background: C.rosa, color: C.texto } : { background: C.texto, color: C.fondo } }, "Ver catálogo completo"));
      };
      return h("div", { className: "pv ancho" },
        h("link", { rel: "stylesheet", href: url }),
        h("p", { className: "rot" }, "Así se verá la página (catálogo Mujer)"),
        h("div", { className: "tm-par" }, muestra("Modo claro", C, false), muestra("Modo oscuro", O, true)),
        h("p", { className: "rot" }, "¿Se puede leer bien?"),
        h("ul", { className: "estado" }, chk.map(function (c, i) {
          var ok = c[1] >= c[2];
          return h("li", { key: i, className: ok ? "si" : "no" }, (ok ? "Bien · " : "Difícil de leer · ") + c[0] + " (" + c[1].toFixed(1) + ")" + (ok ? "" : ": la página usará el color de la paleta"));
        })),
        h("div", { className: "tm-sw" }, ["fondo", "tarjetas", "texto", "texto_suave", "rosa_suave", "rosa", "acento", "dorado"].map(function (k) {
          return h("span", { key: k, title: k }, h("i", { style: { background: C[k] } }), k.replace("_", " "));
        })));
    }
  });
  CMS.registerPreviewTemplate("tema", Tema);
  CMS.registerPreviewTemplate("promo", Promo);
  CMS.registerPreviewTemplate("portada", Portada);
})();