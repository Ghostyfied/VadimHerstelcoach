import { render, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { AskFirst } from './ask-first.tsx';
import buttonStyles from './button.module.css';

const question = 'Deactivate Kees Kracht? They are signed out everywhere at once.';
const confirmLabel = 'Yes, deactivate';
const cancelLabel = 'Cancel';

function renderQuestion() {
  const on = { onConfirm: vi.fn(), onCancel: vi.fn() };
  render(
    <AskFirst question={question} confirmLabel={confirmLabel} cancelLabel={cancelLabel} {...on} />,
  );
  return { on, user: userEvent.setup() };
}

describe('AskFirst', () => {
  it('says what the action does, in the words it is given, with a button to do it and one not to', () => {
    renderQuestion();

    expect(screen.getByText(question)).toBeVisible();
    const buttons = screen.getAllByRole('button');
    expect(buttons.map((button) => button.textContent)).toEqual([confirmLabel, cancelLabel]);
    for (const button of buttons) {
      expect(button).toHaveClass(buttonStyles.secondary ?? 'secondary');
    }
  });

  it('does the action on its first button, once per press, and nothing else', async () => {
    const { on, user } = renderQuestion();

    await user.click(screen.getByRole('button', { name: confirmLabel }));

    expect(on.onConfirm).toHaveBeenCalledTimes(1);
    expect(on.onCancel).not.toHaveBeenCalled();
  });

  it('leaves things as they are on its second button', async () => {
    const { on, user } = renderQuestion();

    await user.click(screen.getByRole('button', { name: cancelLabel }));

    expect(on.onCancel).toHaveBeenCalledTimes(1);
    expect(on.onConfirm).not.toHaveBeenCalled();
  });
});
