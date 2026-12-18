import { todayViewSchema } from '@herstelcoach/shared';
import { apiErrorCodeOf, apiRequest } from '../../api/api-client.ts';

/**
 * Sends a save of a training. The server refuses one as `conflict` while the client's trajectory
 * is not running, and for reasons of its own; today is read again to tell them apart. Answers
 * `false` when the trajectory is not running, so the page can say why and keep what was entered.
 * Any other refusal is thrown on, for the page's own handling — the `conflict` itself too when the
 * trajectory runs, or when today cannot be read, whatever that reading failed with.
 */
export async function savedWhileRunning(save: () => Promise<unknown>): Promise<boolean> {
  try {
    await save();
    return true;
  } catch (error) {
    if (apiErrorCodeOf(error) !== 'conflict') {
      throw error;
    }
    const today = await apiRequest(todayViewSchema, '/me/today').catch(() => null);
    if (today === null || today.trajectory.state === 'running') {
      throw error;
    }
    return false;
  }
}
