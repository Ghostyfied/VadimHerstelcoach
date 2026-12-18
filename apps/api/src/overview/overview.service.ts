import type { PracticeSettings } from '@herstelcoach/shared';
import {
  type ClientTeamScope,
  isOwnerScope,
  type OwnerChangeScope,
  type OwnerScope,
} from '../access/authorise.ts';
import {
  practiceInactivityDays,
  setPracticeInactivityDays,
} from '../accounts/organisations.data.ts';
import type { Clock } from '../clock.ts';
import type { OrganisationContext } from '../db/database.ts';
import { setInactivityDays } from './inactivity-days.data.ts';

/**
 * The practice's settings, for the owner. A value that is not a real `OwnerScope` is refused with
 * a plain error before any query.
 */
export async function practiceSettings(
  ctx: OrganisationContext,
  scope: OwnerScope,
): Promise<PracticeSettings> {
  if (!isOwnerScope(scope)) {
    throw new Error('Not an owner scope.');
  }
  return { inactivityDays: await practiceInactivityDays(ctx) };
}

/** Sets the practice's inactivity days, for the owner with a fresh code. */
export function setPracticeSettings(
  ctx: OrganisationContext,
  scope: OwnerChangeScope,
  days: number,
): Promise<void> {
  return setPracticeInactivityDays(ctx, scope, days);
}

/**
 * Sets the scope's client's own inactivity days, or clears them with null so the practice's apply,
 * by the scope's practitioner at the clock's time. A value that is not a real `ClientTeamScope` is
 * refused before any query.
 */
export function setDays(
  ctx: OrganisationContext,
  scope: ClientTeamScope,
  days: number | null,
  clock: Clock,
): Promise<void> {
  return setInactivityDays(ctx, scope, days, clock.now());
}
