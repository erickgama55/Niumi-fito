/** Lifecycle guard for the in-memory vault key. */
export function createVaultLifecycle({ lock, onLock = () => {} }) {
  if (typeof lock !== 'function') throw new TypeError('Se requiere una función de bloqueo.');
  let disposed = false;
  let locked = false;
  const applyLock = reason => {
    if (disposed || locked) return false;
    locked = true;
    lock();
    onLock(reason);
    return true;
  };
  return {
    pageHide() { return applyLock('pagehide'); },
    visibilityChange(state) {
      if (state === 'hidden') return applyLock('visibilitychange-hidden');
      return false;
    },
    accountChanged(previousUid, nextUid) {
      if (disposed || previousUid === nextUid) return false;
      return applyLock('account-change');
    },
    signOut() { return applyLock('signout'); },
    reset() { if (!disposed) locked = false; },
    dispose() { disposed = true; }
  };
}
