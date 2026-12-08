// Test-only entry file, started by server.int.test.ts: installs the server's handlers for an
// error nothing catches, then throws one — or rejects with one — whose message is the marker.
// Arguments: `exception` or `rejection`, then the marker.
import { writeLog } from './log.ts';
import { exitOnUncaught } from './server.ts';

class MarkerCarryingError extends Error {}

const [how, marker] = process.argv.slice(2);

exitOnUncaught(writeLog);

if (how === 'rejection') {
  void Promise.reject(new MarkerCarryingError(marker));
} else {
  setTimeout(() => {
    throw new MarkerCarryingError(marker);
  });
}
