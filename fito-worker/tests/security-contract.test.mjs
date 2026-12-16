import test from "node:test";
import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import { readFileSync } from "node:fs";
const workerSource = readFileSync(new URL("../worker.js", import.meta.url), "utf8");
const workerModule = await import(`data:text/javascript;base64,${Buffer.from(workerSource).toString("base64")}`);
const worker = workerModule.default;

const ORIGIN = "https://niumi-app.erickgm55.workers.dev";
const ENV = {
  FIREBASE_PROJECT_ID: "niumioax",
  ALLOWED_ORIGINS: ORIGIN,
  AI: { run: async () => ({ response: "respuesta de prueba" }) }
};

function response(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" }
  });
}

test("GET publica estado mínimo sin exponer datos personales", async () => {
  const res = await worker.fetch(new Request("https://niumi-fito.workers.dev/"), ENV);
  const body = await res.json();
  assert.equal(res.status, 200);
  assert.equal(body.status, "ready");
  assert.equal(body.projectId, "niumioax");
  assert.equal(body.authentication, "verified-firebase-id-token-and-active-membership-required");
  assert.equal("records" in body, false);
});

test("CORS permite únicamente el origen configurado", async () => {
  const allowed = await worker.fetch(new Request("https://niumi-fito.workers.dev/", {
    method: "OPTIONS",
    headers: { Origin: ORIGIN }
  }), ENV);
  assert.equal(allowed.status, 204);
  assert.equal(allowed.headers.get("Access-Control-Allow-Origin"), ORIGIN);
  assert.equal(allowed.headers.get("Access-Control-Allow-Headers"), "Content-Type,Authorization");

  const denied = await worker.fetch(new Request("https://niumi-fito.workers.dev/", {
    method: "OPTIONS",
    headers: { Origin: "https://attacker.example" }
  }), ENV);
  assert.equal(denied.status, 403);
  assert.notEqual(denied.headers.get("Access-Control-Allow-Origin"), "*");
});

test("POST rechaza origen no autorizado y solicitudes sin token", async () => {
  const foreignOrigin = await worker.fetch(new Request("https://niumi-fito.workers.dev/", {
    method: "POST",
    headers: { Origin: "https://attacker.example", "Content-Type": "application/json" },
    body: JSON.stringify({ message: "hola", profileId: "owner" })
  }), ENV);
  assert.equal(foreignOrigin.status, 403);

  const noToken = await worker.fetch(new Request("https://niumi-fito.workers.dev/", {
    method: "POST",
    headers: { Origin: ORIGIN, "Content-Type": "application/json" },
    body: JSON.stringify({ message: "hola", profileId: "owner" })
  }), ENV);
  assert.equal(noToken.status, 401);
});

test("POST rechaza perfiles familiares antes de consultar sus datos o ejecutar IA", async (t) => {
  globalThis.crypto = webcrypto;
  const { publicKey, privateKey } = await webcrypto.subtle.generateKey({
    name: "RSASSA-PKCS1-v1_5",
    modulusLength: 2048,
    publicExponent: new Uint8Array([1, 0, 1]),
    hash: "SHA-256"
  }, true, ["sign", "verify"]);
  const jwk = await webcrypto.subtle.exportKey("jwk", publicKey);
  jwk.kid = "test-key";
  jwk.use = "sig";

  const encode = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const now = Math.floor(Date.now() / 1000);
  const header = encode({ alg: "RS256", typ: "JWT", kid: "test-key" });
  const payload = encode({
    aud: "niumioax",
    iss: "https://securetoken.google.com/niumioax",
    sub: "test-user-123",
    email: "test@example.com",
    email_verified: true,
    iat: now,
    auth_time: now - 10,
    exp: now + 3600
  });
  const unsigned = `${header}.${payload}`;
  const signature = await webcrypto.subtle.sign(
    "RSASSA-PKCS1-v1_5",
    privateKey,
    new TextEncoder().encode(unsigned)
  );
  const token = `${unsigned}.${Buffer.from(signature).toString("base64url")}`;

  const originalFetch = globalThis.fetch;
  let aiCalls = 0;
  ENV.AI.run = async () => { aiCalls += 1; return { response: "no debe ejecutarse" }; };
  globalThis.fetch = async (url) => {
    const target = String(url);
    if (target.includes("securetoken@system.gserviceaccount.com")) return response({ keys: [jwk] });
    if (target.includes("/groups/niumioax-main/members/test-user-123")) {
      return response({ fields: { status: { stringValue: "active" }, role: { stringValue: "member" } } });
    }
    throw new Error(`Consulta inesperada: ${target}`);
  };
  t.after(() => { globalThis.fetch = originalFetch; });

  const res = await worker.fetch(new Request("https://niumi-fito.workers.dev/", {
    method: "POST",
    headers: {
      Origin: ORIGIN,
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`
    },
    body: JSON.stringify({ message: "hola", profileId: "family-1" })
  }), ENV);
  const body = await res.json();
  assert.equal(res.status, 409);
  assert.equal(body.error, "Remote profile not authorized");
  assert.equal(aiCalls, 0);
});
