export function timestampOf(value) {
  const raw = value?.updatedAt || value?.createdAt || value?.deletedAt || 0;
  const parsed = typeof raw === "number" ? raw : Date.parse(raw);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function compareUpdatedAt(a, b) {
  return timestampOf(a) - timestampOf(b);
}

// Regla de conflicto: gana la versión con fecha de modificación más reciente.
// En empate se conserva la nube para evitar que cada dispositivo se sobrescriba.
export function shouldPreferLocal(local, remote) {
  return !remote || compareUpdatedAt(local, remote) > 0;
}

export function makeDeleteTombstone(id, updatedAt) {
  if (typeof id !== "string" || !id.trim()) throw new TypeError("Se requiere un identificador.");
  if (typeof updatedAt !== "string" || !Number.isFinite(Date.parse(updatedAt))) throw new TypeError("Se requiere una fecha válida.");
  return { id, _deleted: true, updatedAt, deletedAt: updatedAt };
}
