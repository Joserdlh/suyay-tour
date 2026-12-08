// Cloudflare Pages Function — /reclamaciones
// Libro de Reclamaciones virtual de Suyay Tours E.I.R.L.
//
// Recibe el formulario de MINCETUR/libro-reclamaciones.html (POST, JSON) y:
//   1) Asigna un número correlativo por año: LR-2026-0001, LR-2026-0002, ...
//   2) Guarda el reclamo completo en Cloudflare KV (registro permanente).
//   3) Envía una copia al cliente (en su idioma) y otra a suyaytour@gmail.com (en español).
//
// Requisitos en Cloudflare Pages → Settings → Bindings:
//   KV namespace con Variable name = RECLAMOS  (namespace: suyay-reclamos)
// Usa las mismas variables de Resend que /api:
//   RESEND_API_KEY
//
// Claves guardadas en KV:
//   contador:<año>     → último número usado en ese año
//   reclamo:<número>   → JSON con todos los datos del reclamo

const CORREO_EMPRESA = "suyaytour@gmail.com";
const REMITENTE = "Suyay Tours <reservas@suyaytour.com>";
const PROVEEDOR = {
  razonSocial: "Suyay Tours E.I.R.L.",
  ruc: "20609251639",
  domicilio: "Calle Quiquijana 245, San Miguel, Lima, Perú"
};

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type"
};

function json(obj, status) {
  return new Response(JSON.stringify(obj), {
    status: status || 200,
    headers: Object.assign({ "Content-Type": "application/json; charset=utf-8" }, CORS_HEADERS)
  });
}

function esc(v) {
  return String(v == null ? "" : v)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/\n/g, "<br>");
}

function limpiar(v, max) {
  return String(v == null ? "" : v).trim().slice(0, max || 300);
}

function fechaLima() {
  var ahora = new Date();
  var fecha = new Intl.DateTimeFormat("es-PE", { timeZone: "America/Lima", day: "2-digit", month: "2-digit", year: "numeric" }).format(ahora);
  var hora = new Intl.DateTimeFormat("es-PE", { timeZone: "America/Lima", hour: "2-digit", minute: "2-digit", hour12: false }).format(ahora);
  var anio = new Intl.DateTimeFormat("en-US", { timeZone: "America/Lima", year: "numeric" }).format(ahora);
  return { fecha: fecha, hora: hora, anio: anio, iso: ahora.toISOString() };
}

const T = {
  es: {
    asunto: "Copia de su Hoja de Reclamación",
    hola: "Hemos recibido su hoja de reclamación. Esta es su copia:",
    plazo: "Le responderemos en un plazo máximo de 15 días hábiles.",
    indecopi: "La formulación del reclamo no impide acudir a otras vías de solución de controversias ni es requisito previo para interponer una denuncia ante el INDECOPI.",
    tipos: { reclamo: "Reclamo", queja: "Queja" },
    bienes: { servicio: "Servicio", producto: "Producto" }
  },
  en: {
    asunto: "Copy of your Complaint Form",
    hola: "We have received your complaint form. This is your copy:",
    plazo: "We will reply within 15 business days.",
    indecopi: "Filing a complaint does not prevent you from using other means of dispute resolution, nor is it a prerequisite for filing a complaint with INDECOPI.",
    tipos: { reclamo: "Claim (Reclamo)", queja: "Complaint (Queja)" },
    bienes: { servicio: "Service", producto: "Product" }
  },
  pt: {
    asunto: "Cópia da sua Folha de Reclamação",
    hola: "Recebemos a sua folha de reclamação. Esta é a sua cópia:",
    plazo: "Responderemos em até 15 dias úteis.",
    indecopi: "A apresentação da reclamação não impede o uso de outras vias de solução de controvérsias nem é requisito prévio para apresentar uma denúncia ao INDECOPI.",
    tipos: { reclamo: "Reclamação (Reclamo)", queja: "Queixa (Queja)" },
    bienes: { servicio: "Serviço", producto: "Produto" }
  }
};

// Etiquetas de la copia (siempre bilingüe: español + idioma del cliente)
const ETIQ = {
  numero: { es: "N° de hoja", en: "Form No.", pt: "N° da folha" },
  fecha: { es: "Fecha", en: "Date", pt: "Data" },
  proveedor: { es: "Proveedor", en: "Provider", pt: "Fornecedor" },
  nombre: { es: "Nombre", en: "Name", pt: "Nome" },
  documento: { es: "Documento", en: "ID document", pt: "Documento" },
  domicilio: { es: "Domicilio", en: "Address", pt: "Endereço" },
  telefono: { es: "Teléfono", en: "Phone", pt: "Telefone" },
  correo: { es: "Correo", en: "Email", pt: "E-mail" },
  apoderado: { es: "Padre, madre o apoderado", en: "Parent or guardian", pt: "Pai, mãe ou responsável" },
  bien: { es: "Bien contratado", en: "Item contracted", pt: "Bem contratado" },
  monto: { es: "Monto reclamado", en: "Amount claimed", pt: "Valor reclamado" },
  descripcion: { es: "Descripción", en: "Description", pt: "Descrição" },
  tipo: { es: "Tipo", en: "Type", pt: "Tipo" },
  detalle: { es: "Detalle", en: "Details", pt: "Detalhe" },
  pedido: { es: "Pedido del cliente", en: "Customer's request", pt: "Pedido do cliente" }
};

function filas(r, lang) {
  var t = T[lang];
  var lista = [
    ["numero", r.numero],
    ["fecha", r.fecha + " " + r.hora],
    ["proveedor", PROVEEDOR.razonSocial + " · RUC " + PROVEEDOR.ruc + " · " + PROVEEDOR.domicilio],
    ["nombre", r.nombre],
    ["documento", r.tipoDocumento + " " + r.numeroDocumento],
    ["domicilio", r.domicilio],
    ["telefono", r.telefono],
    ["correo", r.correo],
    r.menor ? ["apoderado", r.apoderado] : null,
    ["bien", t.bienes[r.bien] || r.bien],
    r.monto ? ["monto", r.moneda + " " + r.monto] : null,
    ["descripcion", r.descripcion],
    ["tipo", t.tipos[r.tipo] || r.tipo],
    ["detalle", r.detalle],
    ["pedido", r.pedido]
  ].filter(Boolean);
  return lista.map(function (f) {
    var lbl = lang === "es" ? ETIQ[f[0]].es : ETIQ[f[0]][lang] + " / " + ETIQ[f[0]].es;
    return '<tr><td style="padding:6px 10px;font-weight:700;color:#333;border-bottom:1px solid #eee;vertical-align:top;width:38%;">' + esc(lbl) +
      '</td><td style="padding:6px 10px;color:#444;border-bottom:1px solid #eee;">' + esc(f[1]) + '</td></tr>';
  }).join("");
}

function htmlCorreo(r, lang, intro) {
  var t = T[lang];
  return '<div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;color:#222;">' +
    '<h2 style="color:#E8520A;margin-bottom:4px;">Libro de Reclamaciones — Hoja ' + esc(r.numero) + '</h2>' +
    '<p>' + esc(intro) + '</p>' +
    '<table style="width:100%;border-collapse:collapse;font-size:14px;">' + filas(r, lang) + '</table>' +
    '<p style="margin-top:16px;">' + esc(t.plazo) + '</p>' +
    '<p style="font-size:12px;color:#777;">' + esc(t.indecopi) + '</p>' +
    '<p style="font-size:12px;color:#777;">' + esc(PROVEEDOR.razonSocial) + ' · RUC ' + PROVEEDOR.ruc + ' · ' + esc(PROVEEDOR.domicilio) + ' · ' + CORREO_EMPRESA + '</p>' +
    '</div>';
}

async function enviar(env, to, subject, html, replyTo) {
  if (!env.RESEND_API_KEY) return { enviado: false, motivo: "Falta RESEND_API_KEY" };
  try {
    var resp = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Authorization": "Bearer " + env.RESEND_API_KEY },
      body: JSON.stringify({ from: REMITENTE, to: [to], reply_to: replyTo || undefined, subject: subject, html: html })
    });
    if (!resp.ok) return { enviado: false, motivo: "Resend " + resp.status + ": " + (await resp.text()) };
    return { enviado: true };
  } catch (e) {
    return { enviado: false, motivo: e.message };
  }
}

export async function onRequest(context) {
  var request = context.request, env = context.env;

  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS_HEADERS });
  if (request.method !== "POST") return json({ ok: false, error: "Método no permitido" }, 405);
  if (!env.RECLAMOS) return json({ ok: false, error: "Falta la conexión RECLAMOS (KV) en Cloudflare." }, 500);

  var d;
  try { d = await request.json(); } catch (e) { return json({ ok: false, error: "Datos inválidos" }, 400); }

  // Campo trampa contra robots: si viene lleno, se ignora sin avisar
  if (d.sitio_web) return json({ ok: true, numero: "LR-0000-0000" });

  var lang = ["es", "en", "pt"].indexOf(d.lang) >= 0 ? d.lang : "es";
  var r = {
    lang: lang,
    nombre: limpiar(d.nombre, 150),
    tipoDocumento: limpiar(d.tipoDocumento, 20),
    numeroDocumento: limpiar(d.numeroDocumento, 30),
    domicilio: limpiar(d.domicilio, 250),
    telefono: limpiar(d.telefono, 40),
    correo: limpiar(d.correo, 150),
    menor: !!d.menor,
    apoderado: limpiar(d.apoderado, 150),
    bien: d.bien === "producto" ? "producto" : "servicio",
    moneda: d.moneda === "PEN" ? "S/" : "USD",
    monto: limpiar(d.monto, 20),
    descripcion: limpiar(d.descripcion, 1000),
    tipo: d.tipo === "queja" ? "queja" : "reclamo",
    detalle: limpiar(d.detalle, 3000),
    pedido: limpiar(d.pedido, 2000),
    aceptaPrivacidad: !!d.aceptaPrivacidad
  };

  var obligatorios = ["nombre", "tipoDocumento", "numeroDocumento", "domicilio", "telefono", "correo", "descripcion", "detalle", "pedido"];
  for (var i = 0; i < obligatorios.length; i++) {
    if (!r[obligatorios[i]]) return json({ ok: false, error: "Falta el campo: " + obligatorios[i] }, 400);
  }
  if (r.menor && !r.apoderado) return json({ ok: false, error: "Falta el campo: apoderado" }, 400);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(r.correo)) return json({ ok: false, error: "Correo inválido" }, 400);
  if (!r.aceptaPrivacidad) return json({ ok: false, error: "Debe aceptar la Política de privacidad" }, 400);

  // Número correlativo por año
  var f = fechaLima();
  var claveContador = "contador:" + f.anio;
  var ultimo = parseInt((await env.RECLAMOS.get(claveContador)) || "0", 10);
  var siguiente = ultimo + 1;
  await env.RECLAMOS.put(claveContador, String(siguiente));
  r.numero = "LR-" + f.anio + "-" + String(siguiente).padStart(4, "0");
  r.fecha = f.fecha;
  r.hora = f.hora;
  r.registrado = f.iso;

  // Registro permanente
  await env.RECLAMOS.put("reclamo:" + r.numero, JSON.stringify(r));

  // Copias por correo
  var tc = T[lang];
  var alCliente = await enviar(env, r.correo, tc.asunto + " " + r.numero + " — Suyay Tours", htmlCorreo(r, lang, tc.hola));
  var aEmpresa = await enviar(env, CORREO_EMPRESA,
    "Nuevo " + (r.tipo === "queja" ? "QUEJA" : "RECLAMO") + " " + r.numero + " — " + r.nombre,
    htmlCorreo(r, "es", "Se registró una nueva hoja en el Libro de Reclamaciones virtual. Plazo de respuesta: 15 días hábiles."),
    r.correo);

  r.correoCliente = alCliente.enviado;
  r.correoEmpresa = aEmpresa.enviado;
  await env.RECLAMOS.put("reclamo:" + r.numero, JSON.stringify(r));

  return json({ ok: true, numero: r.numero, fecha: r.fecha, hora: r.hora, correoEnviado: alCliente.enviado });
}
