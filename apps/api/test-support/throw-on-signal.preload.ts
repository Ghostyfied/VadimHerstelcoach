// Test-only preload, loaded before the real server entry by server.int.test.ts
// (`node --import <this file> server.ts`). On SIGUSR2 it throws an error where nothing catches
// it, or rejects with one that nothing handles, whose message is the marker. The settings
// THROW_ON_SIGNAL (`exception` or `rejection`) and THROW_MARKER choose which and with what.
class MarkerCarryingError extends Error {}

process.on('SIGUSR2', () => {
  const error = new MarkerCarryingError(process.env.THROW_MARKER);
  if (process.env.THROW_ON_SIGNAL === 'rejection') {
    void Promise.reject(error);
    return;
  }
  throw error;
});
