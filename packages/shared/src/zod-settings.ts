import { config } from 'zod';

// Zod otherwise probes, when it makes an object schema, whether it may compile code with
// `Function`. The web app's content security policy refuses that, and the browser reports the
// refusal as a violation even though Zod catches it.
config({ jitless: true });
