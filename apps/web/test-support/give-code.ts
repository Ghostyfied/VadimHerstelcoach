import { screen, within } from '@testing-library/react';
import type { userEvent } from '@testing-library/user-event';

/**
 * Types `code` into the dialog that asks the owner for a fresh code, in place of whatever the
 * field held, and presses its button to confirm. Given no `dialog`, it waits for the one on the
 * screen. `t` gives the dialog's texts in the language it is shown in.
 */
export async function giveCode(
  t: (key: string) => string,
  user: ReturnType<typeof userEvent.setup>,
  { code = '123456', dialog }: { code?: string; dialog?: HTMLElement } = {},
): Promise<void> {
  const asked = dialog ?? (await screen.findByRole('dialog', { name: t('reconfirm.heading') }));
  const field = within(asked).getByLabelText(t('reconfirm.code'));
  await user.clear(field);
  await user.type(field, code);
  await user.click(within(asked).getByRole('button', { name: t('reconfirm.submit') }));
}
