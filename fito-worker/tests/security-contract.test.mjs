import fs from 'node:fs';
import assert from 'node:assert/strict';
import { webcrypto } from 'node:crypto';
const source = fs.readFileSync(new URL('../worker.js', import.meta.url), 'utf8');
const { default: worker } = await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
const projectId = 'niumioax';
const get = await worker.fetch(new Request('https://fito.test/'), { FIREBASE_PROJECT_ID: projectId });
assert.equal(get.status, 200);
const ready = await get.json();
assert.equal(ready.status, 'ready');
assert.equal(ready.memory, 'hybrid');
assert.equal(ready.authentication, 'verified-firebase-id-token-and-active-membership-required');
const denied = await worker.fetch(new Request('https://fito.test/', { method: 'POST', headers: { 'Origin': 'https://app.test', 'Content-Type': 'application/json' }, body: JSON.stringify({ message: 'Hola' }) }), { ALLOWED_ORIGINS: 'https://app.test', AI: { run: async () => { throw new Error('AI must not run without auth'); } } });
assert.equal(denied.status, 401);

const pair = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1,0,1]), hash: 'SHA-256' }, true, ['sign','verify']);
const publicJwk = await crypto.subtle.exportKey('jwk', pair.publicKey);
publicJwk.kid = 'test-key'; publicJwk.use = 'sig'; publicJwk.alg = 'RS256';
const b64url = value => Buffer.from(value).toString('base64url');
const now = Math.floor(Date.now()/1000);
const head = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT', kid: 'test-key' }));
const payload = b64url(JSON.stringify({ aud: projectId, iss: `https://securetoken.google.com/${projectId}`, sub: 'test-user-uid', email: 'member@example.test', email_verified: true, iat: now, exp: now+3600, auth_time: now }));
const signingInput = `${head}.${payload}`;
const signature = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', pair.privateKey, new TextEncoder().encode(signingInput));
const token = `${signingInput}.${b64url(signature)}`;
const originalFetch = globalThis.fetch;
let membershipStatus = 'active';
let consentEnabled = true, queryCalls = 0, contextReads = 0;
const makeFirestoreDoc = (id, kind, createdAt, data) => ({
  document: {
    name: `projects/${projectId}/databases/(default)/documents/users/test-user-uid/records/${id}`,
    fields: {
      kind: { stringValue: kind },
      source: { stringValue: data.__source || "" },
      source: { stringValue: data.__source || "" },
      profileId: { stringValue: 'owner' },
      createdAt: { stringValue: createdAt },
      updatedAt: { stringValue: createdAt },
      data: { mapValue: { fields: Object.fromEntries(Object.entries(data).filter(([k]) => k !== "__source").map(([k,v]) => [k, typeof v === 'number' ? { integerValue: String(v) } : { stringValue: String(v) }])) } }
    }
  }
});
globalThis.fetch = async (url, options = {}) => {
  const target = String(url);
  if (target === 'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com') return new Response(JSON.stringify({ keys: [publicJwk] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  assert.equal(options.headers.Authorization, `Bearer ${token}`);
  if (target.includes('/documents/groups/niumioax-main/members/test-user-uid')) return new Response(JSON.stringify({ fields: { status: { stringValue: membershipStatus }, role: { stringValue: 'member' } } }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  if (target.includes('/documents/users/test-user-uid/consents/fitoIA')) return new Response(JSON.stringify({ fields: { enabled: { booleanValue: consentEnabled } } }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  if (target.includes('/documents/users/test-user-uid:runQuery')) {
    queryCalls++; contextReads++;
    const query = JSON.parse(options.body);
    assert.equal(query.structuredQuery.where.fieldFilter.field.fieldPath, 'profileId', 'Firestore must filter records by profile before returning them to the Worker.');
    assert.equal(query.structuredQuery.where.fieldFilter.op, 'EQUAL');
    assert.equal(query.structuredQuery.where.fieldFilter.value.stringValue, 'owner');
    assert.ok(query.structuredQuery.select.fields.some(field => field.fieldPath === 'source'), 'The Worker must preserve record provenance.');
    assert.equal(query.structuredQuery.orderBy[0].field.fieldPath, 'updatedAt', 'The Worker must query by updatedAt so legacy records saved without createdAt are not omitted by Firestore orderBy.');
    const legacyMeal = makeFirestoreDoc('meal-legacy', 'nutricion', '2026-12-12T14:00:00.000Z', { food: 'Comida legacy actualizada', calories: 650 });
    delete legacyMeal.document.fields.createdAt;
    legacyMeal.document.fields.updatedAt = { stringValue: '2026-12-18T14:00:00.000Z' };
    const recentlyEditedOldMeal = makeFirestoreDoc('meal-edited-old', 'nutricion', '2026-12-01T08:00:00.000Z', { food: 'Comida antigua editada recientemente', calories: 320 });
    recentlyEditedOldMeal.document.fields.updatedAt = { stringValue: '2026-12-18T18:00:00.000Z' };
    const oversizedOldMeal = makeFirestoreDoc('meal-old-large', 'nutricion', '2026-12-10T08:00:00.000Z', { food: 'REGISTRO ANTIGUO VOLUMINOSO', notes: 'x'.repeat(18000) });
    return new Response(JSON.stringify([
      makeFirestoreDoc('meal-1', 'nutricion', '2026-12-12T12:00:00.000Z', { food: 'Comida guardada', calories: 1800 }),
      makeFirestoreDoc('planned-1', 'plansemanal', '2026-12-12T12:30:00.000Z', { dish: 'Cena planeada', nutritionSnapshot: { calories: 700 } }),
      makeFirestoreDoc('smart-estimate', 'nutricion', '2026-12-12T12:45:00.000Z', { food: 'Receta estimada', calories: 420, notes: 'Estimación de receta NIÚMI; revisar cantidades reales.', __source: 'smart-meals' }),
      makeFirestoreDoc('chat-1', 'fitoDiario', '2026-12-12T13:00:00.000Z', { question: 'Pregunta guardada', action: 'Respuesta guardada' }),
      legacyMeal,
      recentlyEditedOldMeal,
      oversizedOldMeal
    ]), { status: 200, headers: { 'Content-Type': 'application/json' } });
  }
  if (target.includes('/preferences/profile%3Aowner%3AfitoMemory')) { contextReads++; return new Response(JSON.stringify({ fields: { value: { stringValue: 'Memoria de servidor' } } }), { status: 200, headers: { 'Content-Type': 'application/json' } }); }
  if (target.includes('/preferences/profile%3Aowner%3Aprofile')) { contextReads++; return new Response(JSON.stringify({ fields: { value: { mapValue: { fields: { age: { integerValue: '33' }, height: { integerValue: '170' }, goal: { stringValue: 'Perder grasa conservando músculo' }, displayName: { stringValue: 'Nombre que no debe enviarse' } } } } } }), { status: 200, headers: { 'Content-Type': 'application/json' } }); }
  if (target.includes('/preferences/profile%3Aowner%3Asettings')) { contextReads++; return new Response(JSON.stringify({ fields: { value: { mapValue: { fields: { units: { stringValue: 'metric' } } } } } }), { status: 200, headers: { 'Content-Type': 'application/json' } }); }
  if (target.includes('/preferences/profile%3Aowner%3AassessmentResponses')) { contextReads++; return new Response(JSON.stringify({ fields: { value: { mapValue: { fields: { primaryGoal: { stringValue: 'Mejorar composición corporal' }, dislikes: { arrayValue: { values: [{ stringValue: 'Cebolla cruda' }] } } } } } } }), { status: 200, headers: { 'Content-Type': 'application/json' } }); }
  if (target.includes('/preferences/profile%3Aowner%3ApersonalizationConfig')) { contextReads++; return new Response(JSON.stringify({ fields: { value: { mapValue: { fields: { confirmed: { booleanValue: true }, evaluation: { stringValue: 'review_required' } } } } } }), { status: 200, headers: { 'Content-Type': 'application/json' } }); }
  throw new Error(`Unexpected Firestore URL: ${target}`);
};
let captured, aiCalls = 0, capturedOptions;
const env = { FIREBASE_PROJECT_ID: projectId, ALLOWED_ORIGINS: 'https://app.test', AI: { run: async (model, args, options) => { aiCalls++; captured = { model, args }; capturedOptions = options; return { response: 'Resumen de prueba.' }; } } };
const invalidSignatureToken = `${head}.${payload}.${b64url(new Uint8Array(256))}`;
const invalidSignature = await worker.fetch(new Request('https://fito.test/', { method: 'POST', headers: { Origin: 'https://app.test', Authorization: `Bearer ${invalidSignatureToken}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ message: 'No debe pasar' }) }), env);
assert.equal(invalidSignature.status, 401);
const expiredPayload = b64url(JSON.stringify({ aud: projectId, iss: `https://securetoken.google.com/${projectId}`, sub: 'expired-user', email: 'expired@example.test', email_verified: true, iat: now-7200, exp: now-3600, auth_time: now-7200 }));
const expiredInput = `${head}.${expiredPayload}`;
const expiredSignature = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', pair.privateKey, new TextEncoder().encode(expiredInput));
const expiredToken = `${expiredInput}.${b64url(expiredSignature)}`;
const expired = await worker.fetch(new Request('https://fito.test/', { method: 'POST', headers: { Origin: 'https://app.test', Authorization: `Bearer ${expiredToken}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ message: 'No debe pasar' }) }), env);
assert.equal(expired.status, 401);
const post = await worker.fetch(new Request('https://fito.test/', {
  method: 'POST', headers: { 'Origin': 'https://app.test', 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
  body: JSON.stringify({ message: 'Analiza mi semana', profileId: 'owner', profile: 'PERFIL FALSIFICADO DEL CLIENTE', memory: 'MEMORIA FALSIFICADA DEL CLIENTE', records: [{ kind: 'privado-ajeno', data: { secret: 'NO DEBE APARECER' } }], history: [{ role: 'user', content: 'HISTORIAL FALSIFICADO' }] })
}), env);
assert.equal(post.status, 200);
const result = await post.json();
assert.equal(result.reply, 'Resumen de prueba.');
assert.equal(result.context.profileId, 'owner');
assert.equal(result.context.records, 6);
assert.equal(result.context.history, 2);
assert.ok(captured.args.messages.some(m => m.content.includes('Memoria de servidor')));
assert.ok(captured.args.messages.some(m => m.content.includes('Perder grasa conservando músculo')));
assert.ok(captured.args.messages.some(m => m.content.includes('metric')));
assert.ok(captured.args.messages.some(m => m.content.includes('Mejorar composición corporal')));
assert.ok(captured.args.messages.some(m => m.content.includes('Cebolla cruda')));
assert.ok(captured.args.messages.some(m => m.content.includes('review_required')));
assert.ok(!captured.args.messages.some(m => m.content.includes('PERFIL FALSIFICADO')));
assert.ok(!captured.args.messages.some(m => m.content.includes('Nombre que no debe enviarse')));
assert.ok(captured.args.messages.some(m => m.content.includes('Comida guardada')));
assert.ok(captured.args.messages.some(m => m.content.includes('Cena planeada')));
assert.ok(captured.args.messages.some(m => m.content.includes('Receta estimada')));
assert.ok(captured.args.messages.some(m => m.content.includes('smart-meals')));
assert.ok(captured.args.messages.some(m => m.content.includes('plansemanal')));
assert.ok(captured.args.messages.some(m => m.content.includes('Comida antigua editada recientemente')), 'Recently edited older records must be prioritized by updatedAt rather than their original creation date.');
assert.ok(captured.args.messages.some(m => m.content.includes('Comida legacy actualizada')), 'Records without createdAt must still reach Fito through their updatedAt timestamp.');
assert.ok(!captured.args.messages.some(m => m.content.includes('REGISTRO ANTIGUO VOLUMINOSO')), 'Oversized older records must not truncate and displace newer nutrition records from the context.');
assert.ok(captured.args.messages.some(m => m.content.includes('Pregunta guardada')));
assert.ok(!captured.args.messages.some(m => m.content.includes('MEMORIA FALSIFICADA')));
assert.ok(!captured.args.messages.some(m => m.content.includes('NO DEBE APARECER')));
assert.ok(!captured.args.messages.some(m => m.content.includes('DATO DE OTRO PERFIL')));
assert.equal(result.context.records, 5, 'Records from other local family profiles must be excluded while current-profile nutrition and planning records remain available.');
const callsBeforeFamilyProfile = aiCalls;
const readsBeforeFamilyProfile = contextReads;
const familyProfileDenied = await worker.fetch(new Request('https://fito.test/', {
  method: 'POST', headers: { Origin: 'https://app.test', Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
  body: JSON.stringify({ message: 'No consultes otro perfil', profileId: 'family-paty' })
}), env);
assert.equal(familyProfileDenied.status, 409, 'A Firebase UID must not implicitly authorize a family profile.');
assert.equal(aiCalls, callsBeforeFamilyProfile, 'No AI inference may run for an unauthorized local family profile.');
assert.equal(contextReads, readsBeforeFamilyProfile, 'No profile data may be read for an unauthorized family profile.');
const missingProfileId = await worker.fetch(new Request('https://fito.test/', {
  method: 'POST', headers: { Origin: 'https://app.test', Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
  body: JSON.stringify({ message: 'Sin selector explícito' })
}), env);
assert.equal(missingProfileId.status, 400, 'The caller must explicitly identify the profile scope.');

assert.ok(!captured.args.messages.some(m => m.content.includes('HISTORIAL FALSIFICADO')));
assert.equal(captured.args.messages.at(-1).content, 'Analiza mi semana');
const callsAfterSuccess = aiCalls;
const contextReadsAfterSuccess = contextReads;
const nonTextMessage = await worker.fetch(new Request('https://fito.test/', {
  method: 'POST', headers: { 'Origin': 'https://app.test', 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
  body: JSON.stringify({ message: { prompt: 'not a string' }, memory: 'forged' })
}), env);
assert.equal(nonTextMessage.status, 400, 'Message must be a plain string.');
assert.equal(aiCalls, callsAfterSuccess);

const oversized = await worker.fetch(new Request('https://fito.test/', {
  method: 'POST', headers: { 'Origin': 'https://app.test', 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
  body: 'x'.repeat(90_001)
}), env);
assert.equal(oversized.status, 413, 'Chunked/unknown-length oversized bodies must be rejected.');
assert.equal(aiCalls, callsAfterSuccess);
consentEnabled = false;
const noConsent = await worker.fetch(new Request('https://fito.test/', { method: 'POST', headers: { Origin: 'https://app.test', Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ message: 'No debe ejecutarse sin consentimiento', profileId: 'owner' }) }), env);
assert.equal(noConsent.status, 403);
assert.equal(aiCalls, callsAfterSuccess);
assert.equal(queryCalls, 1, 'Private records must not be read when consent is absent.');
assert.equal(contextReads, contextReadsAfterSuccess, 'No private profile, settings, memory or records may be read without consent.');
consentEnabled = true;
membershipStatus = 'revoked';
const revoked = await worker.fetch(new Request('https://fito.test/', { method: 'POST', headers: { Origin: 'https://app.test', Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ message: 'No debe llegar al modelo' }) }), env);
assert.equal(revoked.status, 401);
assert.equal(aiCalls, callsAfterSuccess);
const unverifiedPayload = b64url(JSON.stringify({ aud: projectId, iss: `https://securetoken.google.com/${projectId}`, sub: 'unverified-user', email: 'unverified@example.test', email_verified: false, iat: now, exp: now+3600, auth_time: now }));
const unverifiedInput = `${head}.${unverifiedPayload}`;
const unverifiedSig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', pair.privateKey, new TextEncoder().encode(unverifiedInput));
const unverifiedToken = `${unverifiedInput}.${b64url(unverifiedSig)}`;
const unverified = await worker.fetch(new Request('https://fito.test/', { method: 'POST', headers: { Origin: 'https://app.test', Authorization: `Bearer ${unverifiedToken}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ message: 'No debe llegar al modelo' }) }), env);
assert.equal(unverified.status, 401);
assert.equal(aiCalls, callsAfterSuccess);
const wrongOrigin = await worker.fetch(new Request('https://fito.test/', { method: 'POST', headers: { Origin: 'https://evil.test', Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ message: 'Hola' }) }), env);
assert.equal(wrongOrigin.status, 403);
const wildcardOrigin = await worker.fetch(new Request('https://fito.test/', { method: 'POST', headers: { Origin: 'https://app.test', Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ message: 'No debe pasar' }) }), { ...env, ALLOWED_ORIGINS: '*' });
assert.equal(wildcardOrigin.status, 403, 'Wildcard CORS must be rejected even if misconfigured.');
// The in-memory per-instance limiter allows 20 authenticated requests per minute and then returns HTTP 429.
membershipStatus = 'active';
consentEnabled = true;
let rateLimited;
for (let i = 0; i < 18; i++) {
  rateLimited = await worker.fetch(new Request('https://fito.test/', { method: 'POST', headers: { Origin: 'https://app.test', Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ message: `Consulta ${i}` }) }), env);
}
assert.equal(rateLimited.status, 429);
globalThis.fetch = originalFetch;
console.log('PASS: Worker readiness, valid and invalid Firebase RS256 token handling, active Firestore membership, UID- and owner-profile-scoped server profile/preferences/records/history context; Firestore filters records by explicit profileId before returning them to the Worker, server-side consent enforcement, rejection of client-forged memory/records/history, revoked-member denial, unverified-email denial, origin allowlist, 90 KB body limit, string-only input, and HTTP 429 rate limiting.');
