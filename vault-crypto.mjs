/** NIÚMI vault cryptography v1.
 * Browser WebCrypto only. Password/recovery material never leaves the device.
 * The data-encryption key (DEK) is random; credentials only wrap the DEK.
 */
const VERSION = 1;
const ITERATIONS = 310000;
const encoder = new TextEncoder();
const decoder = new TextDecoder();
const subtle = () => {
  if (!globalThis.crypto?.subtle) throw new Error("Este dispositivo no ofrece WebCrypto seguro.");
  return globalThis.crypto.subtle;
};
const random = n => crypto.getRandomValues(new Uint8Array(n));
const b64 = bytes => {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
};
const unb64 = value => {
  if (typeof value !== "string" || value.length > 2_000_000) throw new Error("Paquete de bóveda inválido.");
  const s = atob(value);
  return Uint8Array.from(s, c => c.charCodeAt(0));
};
const hex = bytes => [...bytes].map(x => x.toString(16).padStart(2, "0")).join("");
const unhex = value => {
  if (typeof value !== "string" || !/^[0-9a-f]{64}$/i.test(value)) throw new Error("Clave de recuperación inválida.");
  return Uint8Array.from(value.match(/.{2}/g), x => parseInt(x, 16));
};
function assertPassword(password) {
  if (typeof password !== "string" || [...password].length < 8) throw new Error("La contraseña de la bóveda debe tener al menos 8 caracteres.");
  if (encoder.encode(password).length > 1024) throw new Error("La contraseña es demasiado larga.");
}
async function passwordKey(password, salt) {
  assertPassword(password);
  const material = await subtle().importKey("raw", encoder.encode(password), "PBKDF2", false, ["deriveKey"]);
  return subtle().deriveKey({name:"PBKDF2",salt,iterations:ITERATIONS,hash:"SHA-256"}, material,
    {name:"AES-GCM",length:256}, false, ["encrypt","decrypt"]);
}
async function wrap(rawDek, wrappingKey, purpose) {
  const iv = random(12);
  const ciphertext = await subtle().encrypt({name:"AES-GCM",iv,additionalData:encoder.encode(`NIUMI-VAULT:${VERSION}:${purpose}`)}, wrappingKey, rawDek);
  return {iv:b64(iv),data:b64(new Uint8Array(ciphertext))};
}
async function unwrap(wrapped, wrappingKey, purpose) {
  try {
    const raw = await subtle().decrypt({name:"AES-GCM",iv:unb64(wrapped.iv),additionalData:encoder.encode(`NIUMI-VAULT:${VERSION}:${purpose}`)}, wrappingKey, unb64(wrapped.data));
    if (raw.byteLength !== 32) throw new Error("Clave maestra inválida.");
    return new Uint8Array(raw);
  } catch { throw new Error("Contraseña o clave de recuperación incorrecta, o bóveda dañada."); }
}
async function importDek(raw) {
  return subtle().importKey("raw", raw, {name:"AES-GCM",length:256}, false, ["encrypt","decrypt"]);
}
async function passwordWrapper(rawDek, password) {
  const salt = random(16), key = await passwordKey(password, salt);
  return {kdf:"PBKDF2-SHA256",iterations:ITERATIONS,salt:b64(salt),...(await wrap(rawDek,key,"password"))};
}
async function recoveryWrapper(rawDek, recoveryBytes) {
  const key = await subtle().importKey("raw", recoveryBytes, {name:"AES-GCM"}, false, ["encrypt","decrypt"]);
  return {...(await wrap(rawDek,key,"recovery"))};
}
function validateVault(vault) {
  if (!vault || vault.application !== "NIUMI-VAULT" || vault.version !== VERSION ||
      vault.cipher !== "AES-256-GCM" || vault.passwordWrap?.kdf !== "PBKDF2-SHA256" ||
      vault.passwordWrap.iterations !== ITERATIONS || !vault.recoveryWrap) throw new Error("Formato de bóveda no compatible.");
  const salt = unb64(vault.passwordWrap.salt);
  if (salt.length !== 16) throw new Error("Salt de bóveda inválido.");
}
export async function createVault(password) {
  assertPassword(password);
  const rawDek = random(32), recoveryBytes = random(32);
  const vault = {application:"NIUMI-VAULT",version:VERSION,cipher:"AES-256-GCM",
    passwordWrap:await passwordWrapper(rawDek,password), recoveryWrap:await recoveryWrapper(rawDek,recoveryBytes),
    createdAt:new Date().toISOString()};
  const key = await importDek(rawDek);
  const recoveryKey = hex(recoveryBytes);
  rawDek.fill(0);
  recoveryBytes.fill(0);
  return {vault,key,recoveryKey};
}
export async function unlockVaultWithPassword(vault,password) {
  validateVault(vault);
  const key = await passwordKey(password,unb64(vault.passwordWrap.salt));
  return importDek(await unwrap(vault.passwordWrap,key,"password"));
}
export async function rotateVaultRecoveryKey(vault,password) {
  validateVault(vault);
  const wrappingKey = await passwordKey(password,unb64(vault.passwordWrap.salt));
  const rawDek = await unwrap(vault.passwordWrap,wrappingKey,"password");
  const recoveryBytes = random(32);
  try {
    const recoveryWrap = await recoveryWrapper(rawDek,recoveryBytes);
    return { vault:{...vault,recoveryWrap,recoveryUpdatedAt:new Date().toISOString()}, recoveryKey:hex(recoveryBytes) };
  } finally { rawDek.fill(0); recoveryBytes.fill(0); }
}
export async function unlockVaultWithRecovery(vault,recoveryKey) {
  validateVault(vault);
  const raw = unhex(recoveryKey);
  const key = await subtle().importKey("raw",raw,{name:"AES-GCM"},false,["encrypt","decrypt"]);
  raw.fill(0);
  return importDek(await unwrap(vault.recoveryWrap,key,"recovery"));
}
export async function changeVaultPassword(vault, currentPassword, newPassword) {
  validateVault(vault); assertPassword(newPassword);
  const oldWrappingKey = await passwordKey(currentPassword, unb64(vault.passwordWrap.salt));
  const rawDek = await unwrap(vault.passwordWrap, oldWrappingKey, "password");
  try { return {...vault,passwordWrap:await passwordWrapper(rawDek,newPassword),updatedAt:new Date().toISOString()}; }
  finally { rawDek.fill(0); }
}
export async function encryptVaultValue(key,value,context) {
  if (typeof context !== "string" || !context || context.length > 512) throw new Error("Contexto de cifrado inválido.");
  const iv = random(12), aad = encoder.encode(`NIUMI-VAULT:${VERSION}:${context}`);
  const plaintext = encoder.encode(JSON.stringify(value));
  const ciphertext = await subtle().encrypt({name:"AES-GCM",iv,additionalData:aad},key,plaintext);
  return {application:"NIUMI-VAULT-DATA",version:VERSION,cipher:"AES-256-GCM",iv:b64(iv),data:b64(new Uint8Array(ciphertext))};
}
export async function decryptVaultValue(key,envelope,context) {
  if (!envelope || envelope.application !== "NIUMI-VAULT-DATA" || envelope.version !== VERSION || envelope.cipher !== "AES-256-GCM") throw new Error("Registro cifrado no compatible.");
  try {
    const plain = await subtle().decrypt({name:"AES-GCM",iv:unb64(envelope.iv),additionalData:encoder.encode(`NIUMI-VAULT:${VERSION}:${context}`)},key,unb64(envelope.data));
    return JSON.parse(decoder.decode(plain));
  } catch { throw new Error("No se pudo autenticar o descifrar este registro."); }
}
export const VAULT_CRYPTO_INFO = Object.freeze({version:VERSION,kdf:"PBKDF2-SHA256",iterations:ITERATIONS,cipher:"AES-256-GCM",minimumPasswordLength:8});
