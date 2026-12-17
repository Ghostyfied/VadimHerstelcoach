import type { ServerDependencies } from '../src/app.ts';
import { createBackground } from '../src/background.ts';
import type { AttemptStore } from '../src/db/attempts.ts';
import type { Identity } from '../src/db/identity.ts';
import type { HandlerSettings, RouteDependencies } from '../src/http/routes.ts';
import type { VideoParts } from '../src/library/exercises.routes.ts';
import type { Mailer } from '../src/mail/mailer.ts';
import { testClock } from './clock.ts';

/** The handlers' settings for a test whose routes read no second-step secret: a key nothing uses. */
export const testSettings: HandlerSettings = {
  appEnv: 'test',
  publicBaseUrl: 'http://localhost:5173',
  secondStepKey: { id: 'not-used', key: Buffer.alloc(32, 1) },
  addressHashKey: Buffer.alloc(32, 2),
};

/** The headers of a request that changes something, sent from the app's own address. */
export const fromOwnApp = {
  'Content-Type': 'application/json',
  Origin: testSettings.publicBaseUrl,
};

/** Stands for a part of the dependencies a test does not use: any call to it fails the test. */
function unused(what: string): () => Promise<never> {
  return () => Promise.reject(new Error(`This test gives the app no ${what}.`));
}

const noIdentity: Identity = {
  accountByEmail: unused('identity lookups'),
  sessionByTokenHash: unused('identity lookups'),
  invitationByTokenHash: unused('identity lookups'),
  passwordResetByTokenHash: unused('identity lookups'),
  secondStepLinkByTokenHash: unused('identity lookups'),
};

const noAttempts: AttemptStore = {
  recordFirst: unused('attempt store'),
  forget: unused('attempt store'),
  clear: unused('attempt store'),
};

const noMailer: Mailer = { send: unused('mailer') };

/** As `unused`, for a function that answers at once: any call to it throws. */
function unusedNow(what: string): () => never {
  return () => {
    throw new Error(`This test gives the app no ${what}.`);
  };
}

const noVideoParts: VideoParts = {
  store: {
    checkWritable: unused('video store'),
    receive: unused('video store'),
    place: unused('video store'),
    copy: unused('video store'),
    open: unused('video store'),
    size: unused('video store'),
    remove: unused('video store'),
    discard: unused('video store'),
    freeBytes: unused('video store'),
    clearIncoming: unused('video store'),
  },
  converter: { probe: unused('converter'), convert: unused('converter') },
  queue: {
    reserve: unusedNow('conversion queue'),
    waiting: unusedNow('conversion queue'),
    stop: unused('conversion queue'),
  },
};

/**
 * The server's dependencies for a test, from the settings, the database and the log it gives,
 * and any other part it names. The parts it does not name fail when called, except the clock,
 * which stands at a fixed time, and the background queue, a real one of the server's size on the
 * given log.
 */
export function testDependencies(
  given: Pick<RouteDependencies, 'config' | 'db' | 'log'> & Partial<ServerDependencies>,
): ServerDependencies {
  return {
    identity: noIdentity,
    attempts: noAttempts,
    clock: testClock(new Date('2026-12-11T09:00:00.000Z')),
    mailer: noMailer,
    background: createBackground({ concurrency: 2, maxQueued: 50, log: given.log }),
    videoParts: noVideoParts,
    ...given,
  };
}
