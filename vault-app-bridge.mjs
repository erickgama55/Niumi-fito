import { VaultAppRouter } from './vault-app-router.mjs';
import { VaultRuntime } from './vault-runtime.mjs';

/**
 * Composes the verified runtime and fail-closed router for the application shell.
 * This bridge is deliberately explicit: callers must supply the legacy adapter,
 * and the bridge never touches legacy IndexedDB stores itself.
 */
export function createVaultAppBridge({ db, getMigrationStatus, isConfigured, legacy }) {
  if (typeof getMigrationStatus !== 'function') throw new TypeError('Falta el lector del estado de migración.');
  if (typeof isConfigured !== 'function') throw new TypeError('Falta el detector de bóveda configurada.');
  const runtime = new VaultRuntime({ db, migrationStatus: getMigrationStatus });
  const router = new VaultAppRouter({
    isConfigured,
    getEncryptedStorage: () => runtime.getStorage(),
    legacy
  });
  return Object.freeze({
    runtime,
    router,
    async unlock(key) { return runtime.unlock(key); },
    lock() { runtime.lock(); },
    get state() { return runtime.state; },
    getStorage() { return runtime.getStorage(); }
  });
}
