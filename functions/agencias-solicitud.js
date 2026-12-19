// Cloudflare Pages Function — /agencias-solicitud
// Recibe el formulario "Solicite nuestras tarifas para agencias" (agencias.html, en/agencies.html, pt/agencias.html)
// y envía la solicitud a suyaytour@gmail.com desde reservas@suyaytour.com (Resend).
// Usa la misma variable de entorno que /api y /reclamaciones: RESEND_API_KEY.

const DESTINO = "suyaytour@gmail.com";
const REMITENTE = "Suyay Tours <reservas@suyaytour.com>";
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "POST, OPTIONS", "Access-Control-Allow-Headers": "Content-Type" };

function json(o, status) {
  return new Response(JSON.stringify(o), { status: status || 200, headers: Object.assign({ "Content-Type": "application/json; charset=utf-8" }, CORS) });
}
function esc(v) {
  return String(v == null ? "" : v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/\n/g, "<br>");
}
function limpiar(v, max) { return String(v == null ? "" : v).trim().slice(0, max || 300); }

export async function onRequest(context) {
  var request = context.request, env = context.env;
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (request.method !== "POST") return json({ ok: false, error: "Método no permitido" }, 405);

  var d;
  try { d = await request.json(); } catch (e) { return json({ ok: false, error: "Datos inválidos" }, 400); }
  if (d.sitio_web) return json({ ok: true }); // campo trampa contra robots

  var r = {
    lang: ["es", "en", "pt"].indexOf(d.lang) >= 0 ? d.lang : "es",
    nombre: limpiar(d.nombre, 150), agencia: limpiar(d.agencia, 150), pais: limpiar(d.pais, 80),
    tax: limpiar(d.tax, 80), web: limpiar(d.web, 200), correo: limpiar(d.correo, 150),
    whatsapp: limpiar(d.whatsapp, 40), mensaje: limpiar(d.mensaje, 3000),
    servicios: Array.isArray(d.servicios) ? d.servicios.map(function (s) { return limpiar(s, 60); }).slice(0, 10) : []
  };
  if (!r.nombre || !r.agencia || !r.pais || !r.tax || !r.correo) return json({ ok: false, error: "Faltan campos obligatorios" }, 400);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(r.correo)) return json({ ok: false, error: "Correo inválido" }, 400);
  if (!d.aceptaPrivacidad) return json({ ok: false, error: "Debe aceptar la Política de privacidad" }, 400);
  if (!env.RESEND_API_KEY) return json({ ok: false, error: "Falta RESEND_API_KEY" }, 500);

  var filas = [
    ["Nombre", r.nombre], ["Agencia o empresa", r.agencia], ["País", r.pais], ["N.° tributario / IATA / CLIA", r.tax],
    ["Página web", r.web], ["Correo", r.correo], ["WhatsApp", r.whatsapp],
    ["Servicios de interés", r.servicios.join(", ")], ["Mensaje", r.mensaje], ["Idioma de la página", r.lang.toUpperCase()]
  ].filter(function (f) { return f[1]; });
  var html = '<div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;color:#222;">' +
    '<h2 style="color:#E8520A;">Nueva solicitud de tarifas para agencias</h2>' +
    '<table style="width:100%;border-collapse:collapse;font-size:14px;">' +
    filas.map(function (f) {
      return '<tr><td style="padding:6px 10px;font-weight:700;border-bottom:1px solid #eee;width:38%;vertical-align:top;">' + esc(f[0]) +
        '</td><td style="padding:6px 10px;border-bottom:1px solid #eee;">' + esc(f[1]) + '</td></tr>';
    }).join("") + '</table><p style="font-size:12px;color:#777;">Responder a esta solicitud en menos de 24 horas.</p></div>';

  try {
    var resp = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Authorization": "Bearer " + env.RESEND_API_KEY },
      body: JSON.stringify({ from: REMITENTE, to: [DESTINO], reply_to: r.correo, subject: "Agencia: " + r.agencia + " (" + r.pais + ") — solicitud de tarifas", html: html })
    });
    if (!resp.ok) return json({ ok: false, error: "Resend " + resp.status }, 502);
  } catch (e) {
    return json({ ok: false, error: e.message }, 502);
  }
  return json({ ok: true });
}
