import type { PracticeSettings } from '@herstelcoach/shared';
import { isOwnerScope, type OwnerChangeScope, type OwnerScope } from '../access/authorise.ts';
import {
  practiceInactivityDays,
  setPracticeInactivityDays,
} from '../accounts/organisations.data.ts';
import type { OrganisationContext } from '../db/database.ts';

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
