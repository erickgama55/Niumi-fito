const ITERATIONS = 310000;
const encoder = new TextEncoder();
const decoder = new TextDecoder();

function toBase64(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}
function fromBase64(value) {
  if (typeof value !== "string" || value.length > 40_000_000) throw new Error("Archivo cifrado inválido.");
  const binary = atob(value);
  return Uint8Array.from(binary, char => char.charCodeAt(0));
}
async function deriveKey(passphrase, salt) {
  const material = await crypto.subtle.importKey("raw", encoder.encode(passphrase), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", salt, iterations: ITERATIONS, hash: "SHA-256" },
    material,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"]
  );
}

export async function encryptBackupEnvelope(payload, passphrase) {
  if (typeof passphrase !== "string" || passphrase.length < 12) throw new Error("La contraseña debe tener al menos 12 caracteres.");
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(passphrase, salt);
  const plaintext = encoder.encode(JSON.stringify(payload));
  const ciphertext = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, plaintext);
  return {
    application: "NIÚMI-ENCRYPTED",
    formatVersion: 1,
    kdf: "PBKDF2-SHA256",
    iterations: ITERATIONS,
    cipher: "AES-256-GCM",
    salt: toBase64(salt),
    iv: toBase64(iv),
    data: toBase64(new Uint8Array(ciphertext)),
    createdAt: new Date().toISOString()
  };
}

export async function decryptBackupEnvelope(envelope, passphrase) {
  if (!envelope || envelope.application !== "NIÚMI-ENCRYPTED" || envelope.formatVersion !== 1 ||
      envelope.kdf !== "PBKDF2-SHA256" || envelope.cipher !== "AES-256-GCM" || envelope.iterations !== ITERATIONS) {
    throw new Error("Formato de respaldo cifrado no reconocido.");
  }
  const salt = fromBase64(envelope.salt);
  const iv = fromBase64(envelope.iv);
  if (salt.length !== 16 || iv.length !== 12) throw new Error("Parámetros criptográficos inválidos.");
  const key = await deriveKey(passphrase, salt);
  try {
    const plaintext = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, fromBase64(envelope.data));
    return JSON.parse(decoder.decode(plaintext));
  } catch {
    throw new Error("Contraseña incorrecta o archivo dañado.");
  }
}
