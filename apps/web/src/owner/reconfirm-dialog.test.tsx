import { createTranslator, type Language, languages } from '@herstelcoach/shared';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { StrictMode, useState } from 'react';
import { I18nextProvider } from 'react-i18next';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  type Answer,
  errorOf,
  fakeApi,
  noAnswer,
  noContentAnswer,
  pendingAnswer,
  requestsTo,
} from '../../test-support/fake-api.ts';
import { requestTimeLimitMs } from '../api/api-client.ts';
import { ReconfirmDialog } from './reconfirm-dialog.tsx';

const leakedMessage = 'A developer message that must never reach the screen';

function handlers() {
  return { onConfirmed: vi.fn(), onCancel: vi.fn(), onSessionOver: vi.fn() };
}

/** The dialog alone, its texts in `language`, the API answering `answers` in order. */
function renderDialog(language: Language, ...answers: Answer[]) {
  const fake = fakeApi(...answers);
  const translator = createTranslator(language);
  const on = handlers();
  render(
    <I18nextProvider i18n={translator}>
      <ReconfirmDialog {...on} />
    </I18nextProvider>,
  );
  const dialog = screen.getByRole('dialog', { name: translator.t('reconfirm.heading') });
  return { fake, on, dialog, t: translator.t, user: userEvent.setup() };
}

async function giveCode(
  dialog: HTMLElement,
  t: (key: string) => string,
  user: ReturnType<typeof userEvent.setup>,
  code: string,
) {
  const field = within(dialog).getByLabelText(t('reconfirm.code'));
  await user.clear(field);
  await user.type(field, code);
  await user.click(within(dialog).getByRole('button', { name: t('reconfirm.submit') }));
}

/** The help below the buttons, in the order it is read. */
const helpKeys = ['reconfirm.justUsed', 'reconfirm.counted', 'reconfirm.noRecoveryCode'];

const openerLabel = 'Open';

/** A button that opens the dialog, as a page's action does, and a dialog that goes once it ends. */
function Opener() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        {openerLabel}
      </button>
      {open && (
        <ReconfirmDialog
          onConfirmed={() => setOpen(false)}
          onCancel={() => setOpen(false)}
          onSessionOver={() => setOpen(false)}
        />
      )}
    </>
  );
}

/** A dialog that is open at once and that its page removes when the code was accepted. */
function GoneOnceConfirmed({ onCancel }: { onCancel: () => void }) {
  const [open, setOpen] = useState(true);
  return open ? (
    <ReconfirmDialog
      onConfirmed={() => setOpen(false)}
      onCancel={onCancel}
      onSessionOver={() => setOpen(false)}
    />
  ) : null;
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('ReconfirmDialog', () => {
  it.each(languages)(
    'is a modal dialog named by its heading, in %s, that asks for the code from the authenticator app and offers no recovery code',
    (language) => {
      const showModal = vi.spyOn(HTMLDialogElement.prototype, 'showModal');
      const { dialog, t } = renderDialog(language);

      expect(dialog.tagName).toBe('DIALOG');
      expect(dialog).toHaveAttribute('open');
      expect(showModal).toHaveBeenCalledTimes(1);
      expect(within(dialog).getByRole('heading', { level: 2 })).toHaveTextContent(
        t('reconfirm.heading'),
      );
      for (const key of helpKeys) {
        expect(within(dialog).getByText(t(key))).toBeVisible();
        expect(t(key)).not.toBe(key);
      }
      expect(within(dialog).getByText(t('reconfirm.ask'))).toBeVisible();
      expect(within(dialog).getByLabelText(t('reconfirm.code'))).toHaveAttribute(
        'autocomplete',
        'one-time-code',
      );
      // Six digits: a phone shows its keys for numbers.
      expect(within(dialog).getByLabelText(t('reconfirm.code'))).toHaveAttribute(
        'inputmode',
        'numeric',
      );
      expect(within(dialog).getByRole('button', { name: t('reconfirm.submit') })).toBeVisible();
      expect(within(dialog).getByRole('button', { name: t('reconfirm.cancel') })).toBeVisible();
    },
  );

  it.each(languages)(
    'asks for the code first, in %s: one line, the field and the buttons, and the help below them in its order',
    (language) => {
      const { dialog, t } = renderDialog(language);
      const before = (first: HTMLElement, second: HTMLElement) =>
        (first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
      const ask = within(dialog).getByText(t('reconfirm.ask'));
      const field = within(dialog).getByLabelText(t('reconfirm.code'));
      const cancel = within(dialog).getByRole('button', { name: t('reconfirm.cancel') });
      const help = helpKeys.map((key) => within(dialog).getByText(t(key)));

      expect(before(within(dialog).getByRole('heading', { level: 2 }), ask)).toBe(true);
      expect(before(ask, field)).toBe(true);
      expect(
        before(field, within(dialog).getByRole('button', { name: t('reconfirm.submit') })),
      ).toBe(true);
      // Nothing but the one line stands between the heading and the field.
      expect(help.every((paragraph) => before(cancel, paragraph))).toBe(true);
      expect(
        help.every((paragraph, at) => at === 0 || before(help[at - 1] ?? paragraph, paragraph)),
      ).toBe(true);
    },
  );

  it('moves the focus to the code field as it opens', () => {
    const { dialog, t } = renderDialog('en');

    expect(within(dialog).getByLabelText(t('reconfirm.code'))).toHaveFocus();
  });

  it('gives the focus back to where it was once it is gone', async () => {
    const user = userEvent.setup();
    const { t } = createTranslator('en');
    render(
      <I18nextProvider i18n={createTranslator('en')}>
        <Opener />
      </I18nextProvider>,
    );
    const opener = screen.getByRole('button', { name: openerLabel });

    await user.click(opener);
    expect(screen.getByLabelText(t('reconfirm.code'))).toHaveFocus();
    await user.click(screen.getByRole('button', { name: t('reconfirm.cancel') }));

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(opener).toHaveFocus();
  });

  it.each([
    ['five digits', '12345'],
    ['seven digits', '1234567'],
    ['letters', 'abcdef'],
    ['a recovery code', 'ABCD EFGH IJKL MNOP'],
    ['nothing', ' '],
  ])(
    'sends nothing for %s, which is no code of the app, and says what to type',
    async (_what, typed) => {
      const { dialog, fake, on, t, user } = renderDialog('nl');

      await giveCode(dialog, t, user, typed);

      expect(within(dialog).getByRole('alert')).toHaveTextContent(t('reconfirm.notSixDigits'));
      expect(requestsTo(fake)).toEqual([]);
      expect(on.onConfirmed).not.toHaveBeenCalled();
      expect(on.onCancel).not.toHaveBeenCalled();
    },
  );

  it('posts the six digits, spaces left out, to the re-confirmation route, and says the code was accepted', async () => {
    const { dialog, fake, on, t, user } = renderDialog('en', noContentAnswer(204));

    await giveCode(dialog, t, user, '123 456');

    await waitFor(() => expect(on.onConfirmed).toHaveBeenCalledTimes(1));
    expect(requestsTo(fake)).toEqual([
      { method: 'POST', path: '/api/me/reconfirm', body: { code: '123456' } },
    ]);
    expect(on.onCancel).not.toHaveBeenCalled();
    expect(on.onSessionOver).not.toHaveBeenCalled();
  });

  it.each(languages)(
    'shows, in %s, that a code was not accepted, keeps the dialog open, and sends the next code typed',
    async (language) => {
      const { dialog, fake, on, t, user } = renderDialog(
        language,
        errorOf('code_not_accepted', leakedMessage),
        noContentAnswer(204),
      );

      await giveCode(dialog, t, user, '111111');

      expect(await within(dialog).findByRole('alert')).toHaveTextContent(
        t('errors.code_not_accepted'),
      );
      expect(screen.queryByText(leakedMessage)).toBeNull();
      expect(within(dialog).getByLabelText(t('reconfirm.code'))).toHaveValue('111111');
      expect(on.onConfirmed).not.toHaveBeenCalled();

      await giveCode(dialog, t, user, '222222');

      await waitFor(() => expect(on.onConfirmed).toHaveBeenCalledTimes(1));
      expect(requestsTo(fake).map(({ body }) => body)).toEqual([
        { code: '111111' },
        { code: '222222' },
      ]);
    },
  );

  it('hands over, saying nothing, when the session is over: the fifth wrong code ends it', async () => {
    const { dialog, on, t, user } = renderDialog('en', errorOf('not_signed_in'));

    await giveCode(dialog, t, user, '333333');

    await waitFor(() => expect(on.onSessionOver).toHaveBeenCalledTimes(1));
    expect(within(dialog).queryByRole('alert')).toBeNull();
    expect(on.onConfirmed).not.toHaveBeenCalled();
    expect(on.onCancel).not.toHaveBeenCalled();
  });

  it('shows the text of any other failure in the dialog, and the owner may try again', async () => {
    const { dialog, on, t, user } = renderDialog('en', noAnswer, noContentAnswer(204));

    await giveCode(dialog, t, user, '444444');
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(t('errors.unreachable'));

    await giveCode(dialog, t, user, '444444');
    await waitFor(() => expect(on.onConfirmed).toHaveBeenCalledTimes(1));
  });

  it('sends one code at a time: a second press while one is on its way sends nothing', async () => {
    const { dialog, fake, t, user } = renderDialog('en', pendingAnswer);
    await user.type(within(dialog).getByLabelText(t('reconfirm.code')), '555555');
    const confirm = within(dialog).getByRole('button', { name: t('reconfirm.submit') });

    await user.click(confirm);
    await user.click(confirm);

    expect(requestsTo(fake)).toHaveLength(1);
  });

  it('is closed without a code by its cancel button, and sends nothing', async () => {
    const { dialog, fake, on, t, user } = renderDialog('nl');

    await user.click(within(dialog).getByRole('button', { name: t('reconfirm.cancel') }));

    expect(on.onCancel).toHaveBeenCalledTimes(1);
    expect(on.onConfirmed).not.toHaveBeenCalled();
    expect(requestsTo(fake)).toEqual([]);
  });

  it('is closed without a code by Escape, and sends nothing', async () => {
    const { fake, on, user } = renderDialog('en');

    await user.keyboard('{Escape}');

    expect(on.onCancel).toHaveBeenCalledTimes(1);
    expect(requestsTo(fake)).toEqual([]);
  });

  it('stays open while a code is being checked: neither its cancel button nor Escape closes it, and the answer that then comes is handled once', async () => {
    let answer: ((response: Response) => void) | undefined;
    const held: Answer = () =>
      new Promise<Response>((resolve) => {
        answer = resolve;
      });
    const { dialog, fake, on, t, user } = renderDialog('en', held);
    await giveCode(dialog, t, user, '123456');
    await waitFor(() => expect(requestsTo(fake)).toHaveLength(1));

    await user.click(within(dialog).getByRole('button', { name: t('reconfirm.cancel') }));
    await user.keyboard('{Escape}');
    const cancel = new Event('cancel', { cancelable: true });
    dialog.dispatchEvent(cancel);

    // The browser is kept from closing it too: the dialog waits for the answer.
    expect(cancel.defaultPrevented).toBe(true);
    expect(on.onCancel).not.toHaveBeenCalled();

    answer?.(await noContentAnswer(204)());

    await waitFor(() => expect(on.onConfirmed).toHaveBeenCalledTimes(1));
    expect(on.onCancel).not.toHaveBeenCalled();
    expect(on.onSessionOver).not.toHaveBeenCalled();
    expect(requestsTo(fake)).toHaveLength(1);
  });

  it('can be closed again once a code was not accepted', async () => {
    const { dialog, on, t, user } = renderDialog('en', errorOf('code_not_accepted'));
    await giveCode(dialog, t, user, '111111');
    await within(dialog).findByRole('alert');

    await user.keyboard('{Escape}');

    expect(on.onCancel).toHaveBeenCalledTimes(1);
  });

  it('can be closed again once a check has run out of time, which is shown as a failure', async () => {
    // Only the two timers the request's time limit is made of are faked. Testing Library's own
    // waits rest on a timer too, so this test waits for nothing: it lets the time pass itself.
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const { dialog, fake, on, t } = renderDialog('en', pendingAnswer);
    fireEvent.change(within(dialog).getByLabelText(t('reconfirm.code')), {
      target: { value: '123456' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: t('reconfirm.submit') }));
    expect(requestsTo(fake)).toHaveLength(1);
    const cancel = within(dialog).getByRole('button', { name: t('reconfirm.cancel') });

    await act(() => vi.advanceTimersByTimeAsync(requestTimeLimitMs - 1));
    fireEvent.click(cancel);
    expect(on.onCancel).not.toHaveBeenCalled();
    expect(within(dialog).queryByRole('alert')).toBeNull();

    await act(() => vi.advanceTimersByTimeAsync(1));

    expect(within(dialog).getByRole('alert')).toHaveTextContent(t('errors.unreachable'));
    fireEvent.click(cancel);
    expect(on.onCancel).toHaveBeenCalledTimes(1);
    expect(on.onConfirmed).not.toHaveBeenCalled();
  });

  it('takes a close of the browser’s own, made while no code is being checked, as a cancel', () => {
    const { dialog, fake, on } = renderDialog('en');

    (dialog as HTMLDialogElement).close();

    expect(on.onCancel).toHaveBeenCalledTimes(1);
    expect(on.onConfirmed).not.toHaveBeenCalled();
    expect(requestsTo(fake)).toEqual([]);
  });

  it('shows itself again when the browser closed it while a code is being checked, and still takes the answer', async () => {
    let answer: ((response: Response) => void) | undefined;
    const held: Answer = () =>
      new Promise<Response>((resolve) => {
        answer = resolve;
      });
    const showModal = vi.spyOn(HTMLDialogElement.prototype, 'showModal');
    const { dialog, fake, on, t, user } = renderDialog('en', held);
    await giveCode(dialog, t, user, '123456');
    await waitFor(() => expect(requestsTo(fake)).toHaveLength(1));
    expect(showModal).toHaveBeenCalledTimes(1);

    (dialog as HTMLDialogElement).close();

    expect(dialog).toHaveAttribute('open');
    expect(showModal).toHaveBeenCalledTimes(2);
    expect(on.onCancel).not.toHaveBeenCalled();

    answer?.(await noContentAnswer(204)());

    await waitFor(() => expect(on.onConfirmed).toHaveBeenCalledTimes(1));
    expect(on.onCancel).not.toHaveBeenCalled();
  });

  it('opens and stays open where React runs its effects twice: its own close in between is no cancel', () => {
    fakeApi();
    const on = handlers();
    const translator = createTranslator('en');
    render(
      <StrictMode>
        <I18nextProvider i18n={translator}>
          <ReconfirmDialog {...on} />
        </I18nextProvider>
      </StrictMode>,
    );

    expect(screen.getByRole('dialog', { name: translator.t('reconfirm.heading') })).toHaveAttribute(
      'open',
    );
    expect(on.onCancel).not.toHaveBeenCalled();
  });

  it('takes no notice of a close that is reported while it is shown, as a browser reports one late', () => {
    const { dialog, on } = renderDialog('en');

    // A browser reports a close in a later turn: by then the dialog may be shown again.
    dialog.dispatchEvent(new Event('close'));

    expect(dialog).toHaveAttribute('open');
    expect(on.onCancel).not.toHaveBeenCalled();
  });

  it('is closed by the page that removes it without that close being taken as a cancel', async () => {
    const user = userEvent.setup();
    fakeApi(noContentAnswer(204));
    const onCancel = vi.fn();
    const translator = createTranslator('en');
    render(
      <I18nextProvider i18n={translator}>
        <GoneOnceConfirmed onCancel={onCancel} />
      </I18nextProvider>,
    );
    const dialog = screen.getByRole('dialog', { name: translator.t('reconfirm.heading') });

    await giveCode(dialog, translator.t, user, '123456');

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(onCancel).not.toHaveBeenCalled();
  });

  it('is closed once when the browser cancels it, as it does on Escape for a modal dialog', () => {
    const { dialog, on } = renderDialog('en');

    const cancel = new Event('cancel', { cancelable: true });
    dialog.dispatchEvent(cancel);

    expect(on.onCancel).toHaveBeenCalledTimes(1);
    // The dialog is left to the page, which removes it; the browser does not close it by itself.
    expect(cancel.defaultPrevented).toBe(true);
  });
});
