import { config } from 'zod';

// Zod otherwise probes, when it makes an object schema, whether it may compile code with
// `Function`. The web app's content security policy refuses that, and the browser reports the
// refusal as a violation even though Zod catches it.
// The setting holds only for schemas made after it runs, so the web app reaches Zod only through
// this package, whose index imports this file first. The server imports values from this package
// too, so the setting also holds there, for every schema made after the server first loads it.
config({ jitless: true });
