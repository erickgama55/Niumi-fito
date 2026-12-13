
/**
 * NIÚMI Fito Worker
 * Cloudflare Workers AI
 * Requiere binding AI
 */

const MODEL = "@cf/google/gemma-4-26b-a4b-it";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
  "Cache-Control": "no-store"
};

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      ...cors,
      "Content-Type": "application/json; charset=utf-8"
    }
  });
}

export default {
  async fetch(request, env) {
    if (request.method === "OPTIONS") {
      return new Response(null, { headers: cors });
    }

    if (request.method === "GET") {
      return json({
        service: "NIÚMI Fito",
        status: "ready",
        model: MODEL
      });
    }

    if (request.method !== "POST") {
      return json({ error: "Method not allowed" }, 405);
    }

    if (!env.AI) {
      return json({
        error: "Missing AI binding",
        detail: "Configura el binding AI en Cloudflare."
      }, 503);
    }

    let body;

    try {
      body = await request.json();
    } catch {
      return json({ error: "Invalid JSON" }, 400);
    }

    const message = String(body.message || "").slice(0, 2000).trim();

    if (!message) {
      return json({ error: "Message required" }, 400);
    }

    const profile = String(body.profile || "usuario").slice(0, 60);
    const records = Array.isArray(body.records)
      ? body.records.slice(0, 80)
      : [];

    const context = JSON.stringify(records).slice(0, 12000);

    const system = `
Eres Fito, asistente de bienestar de NIÚMI.

Responde siempre en español claro, natural y práctico.
Ayuda a comprender registros de nutrición, actividad,
sueño, hidratación y progreso.

Usa exclusivamente los registros proporcionados como
datos personales del perfil actual. Distingue los datos
registrados de las inferencias. Nunca inventes valores.

No diagnostiques ni prescribas medicamentos,
suplementos o tratamientos.

Si faltan datos, dilo claramente.
Si hay señales de urgencia, recomienda atención médica.
No afirmes ser profesional de salud.
No uses información de otros perfiles.
`;

    try {
      const result = await env.AI.run(MODEL, {
        messages: [
          {
            role: "system",
            content: system
          },
          {
            role: "user",
            content:
              `Perfil: ${profile}\n` +
              `Registros disponibles: ${context}\n\n` +
              `Consulta: ${message}`
          }
        ],
        max_tokens: 700,
        temperature: 0.35,
        chat_template_kwargs: {
          enable_thinking: false
        }
      });

      const reply =
        result?.response ||
        result?.choices?.[0]?.message?.content ||
        result?.result?.response;

      if (!reply) {
        return json({
          error: "Empty model response",
          detail: "El modelo no devolvió texto.",
          model: MODEL
        }, 502);
      }

      return json({
        reply: String(reply),
        model: MODEL
      });

    } catch (error) {
      return json({
        error: "AI request failed",
        detail: String(error?.message || error).slice(0, 500),
        model: MODEL
      }, 502);
    }
  }
};
