import { type PracticeSettings, practiceSettingsSchema } from '@herstelcoach/shared';
import { requestBody } from '../http/request-body.ts';
import { defineRoutes } from '../http/routes.ts';
import { practiceSettings, setPracticeSettings } from './overview.service.ts';

/**
 * The owner's practice settings; a change asks for a fresh code.
 * `GET /practice-settings`: `{ inactivityDays }`, after how many days without a logged training a
 * client is flagged; changes nothing.
 * `PUT /practice-settings`: the whole `{ inactivityDays }`, a whole number from 1 to 90; 204.
 */
export const practiceSettingsRoutes = defineRoutes()
  .ownerRead('GET', '/practice-settings', async (c, { db }, actor, scope) => {
    const settings = await db.inOrganisation(actor, (ctx) => practiceSettings(ctx, scope));
    const body: PracticeSettings = { inactivityDays: settings.inactivityDays };
    return c.json(body);
  })
  .ownerChange('PUT', '/practice-settings', async (c, { db }, actor, scope) => {
    const { inactivityDays } = await requestBody(c, practiceSettingsSchema);
    await db.inOrganisation(actor, (ctx) => setPracticeSettings(ctx, scope, inactivityDays));
    return c.body(null, 204);
  });
