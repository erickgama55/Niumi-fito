/**
 * NIÚMI Fito Worker · Cloudflare Workers AI
 * Deploy as a separate Worker. Bind Workers AI as `AI` in Settings > Bindings.
 * Uses the Workers AI free allocation where available; usage limits and model
 * availability are controlled by Cloudflare and can change. No API key in app.js.
 */
const MODEL = "@cf/meta/llama-3.1-8b-instruct";
const cors = {"Access-Control-Allow-Origin":"*","Access-Control-Allow-Methods":"GET,POST,OPTIONS","Access-Control-Allow-Headers":"Content-Type"};
export default {
 async fetch(request, env) {
  if (request.method === "OPTIONS") return new Response(null,{headers:cors});
  if (request.method === "GET") return Response.json({service:"NIÚMI Fito",status:"ready",model:MODEL},{headers:cors});
  if (request.method !== "POST") return Response.json({error:"Method not allowed"},{status:405,headers:cors});
  if (!env.AI) return Response.json({error:"Workers AI binding AI is missing"},{status:503,headers:cors});
  let body; try { body=await request.json(); } catch { return Response.json({error:"Invalid JSON"},{status:400,headers:cors}); }
  const message=String(body.message||"").slice(0,2000);
  if (!message.trim()) return Response.json({error:"Message required"},{status:400,headers:cors});
  const records=Array.isArray(body.records)?body.records.slice(0,80):[];
  const context=JSON.stringify(records).slice(0,14000);
  const system=`Eres Fito, asistente de bienestar de NIÚMI. Responde en español claro y práctico. Usa los registros suministrados solo como contexto del perfil actual. Distingue datos registrados de inferencias; no inventes datos ni valores nutricionales. No diagnostiques ni prescribas medicamentos, suplementos o tratamientos. En señales de urgencia recomienda atención médica inmediata. Protege la privacidad y no afirmes que eres profesional de salud. Si faltan datos, dilo. No uses el nombre de otro perfil.`;
  try {
   const result=await env.AI.run(MODEL,{messages:[{role:"system",content:system},{role:"user",content:`Perfil: ${String(body.profile||"usuario").slice(0,60)}\nRegistros disponibles (JSON): ${context}\n\nConsulta: ${message}`}],max_tokens:700,temperature:0.35});
   const reply=result?.response||result?.choices?.[0]?.message?.content;
   if(!reply) throw new Error("Empty model response");
   return Response.json({reply:String(reply)},{headers:{...cors,"Cache-Control":"no-store"}});
  } catch(e) { return Response.json({error:"AI request failed",detail:String(e.message||e).slice(0,180)},{status:502,headers:cors}); }
 }
};
