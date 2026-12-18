import { todayViewSchema } from '@herstelcoach/shared';
import { apiErrorCodeOf, apiRequest } from '../../api/api-client.ts';

/**
 * Sends a save of a training. The server refuses one as `conflict` while the client's trajectory
 * is not running, and for reasons of its own; today is read again to tell them apart. Answers
 * `false` when the trajectory is not running, so the page can say why and keep what was entered;
 * any other refusal is thrown on, for the page's own handling.
 */
export async function savedWhileRunning(save: () => Promise<unknown>): Promise<boolean> {
  try {
    await save();
    return true;
  } catch (error) {
    if (apiErrorCodeOf(error) !== 'conflict') {
      throw error;
    }
    const today = await apiRequest(todayViewSchema, '/me/today');
    if (today.trajectory.state === 'running') {
      throw error;
    }
    return false;
  }
}
