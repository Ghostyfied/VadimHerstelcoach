import { MAX_INACTIVITY_DAYS } from '@herstelcoach/shared';
import { render, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import styles from './marked-field.module.css';
import { daysIn, WholeNumberField, wholeNumberIn } from './whole-number-field.tsx';

const label = 'Signal after this many days';
const unitOf = (count: number) => (count === 1 ? 'day' : 'days');

function Controlled({ held, wrong = false }: { held: string; wrong?: boolean }) {
  const [text, setText] = useState(held);
  return (
    <WholeNumberField
      label={label}
      unitOf={unitOf}
      text={text}
      onChange={setText}
      wrong={wrong}
      fallback={7}
    />
  );
}

describe('wholeNumberIn', () => {
  it.each([
    ['0', 0],
    ['14', 14],
    [' 30 ', 30],
    ['007', 7],
  ])('reads %j, digits only around white space, as %i', (text, number) => {
    expect(wholeNumberIn(text)).toBe(number);
  });

  it.each(['', ' ', '-5', '7.5', '7,5', '1e1', '+3', 'zeven', '3 4'])(
    'reads no whole number in %j',
    (text) => {
      expect(wholeNumberIn(text)).toBeNull();
    },
  );
});

describe('daysIn', () => {
  it.each([
    ['1', 1],
    ['45', 45],
    [String(MAX_INACTIVITY_DAYS), MAX_INACTIVITY_DAYS],
    [' 30 ', 30],
  ])('takes %j, a whole number from 1 to 90, as %i', (text, days) => {
    expect(daysIn(text)).toBe(days);
  });

  it.each(['0', String(MAX_INACTIVITY_DAYS + 1), '-5', '7.5', '', 'zeven'])(
    'takes no number of days from %j',
    (text) => {
      expect(daysIn(text)).toBeNull();
    },
  );
});

describe('WholeNumberField', () => {
  it('is a text input for digits, named by its label, holding what was typed, with its unit beside it', async () => {
    const user = userEvent.setup();
    render(<Controlled held="12" />);

    const input = screen.getByLabelText(label);
    expect(input).toHaveAttribute('type', 'text');
    expect(input).toHaveAttribute('inputmode', 'numeric');
    expect(input).toHaveValue('12');
    expect(input).toHaveClass(styles.input ?? 'input');
    expect(input).toHaveClass(styles.number ?? 'number');
    expect(input).not.toHaveAttribute('aria-invalid');
    expect(screen.getByText('days')).toBeVisible();

    await user.clear(input);
    await user.type(input, 'abc');
    expect(input).toHaveValue('abc');
  });

  it('agrees its unit with the number typed, and with the fallback while no whole number is typed', async () => {
    const user = userEvent.setup();
    render(<Controlled held="1" />);
    const input = screen.getByLabelText(label);
    const unit = () => screen.getByText(/^(day|days)$/).textContent;

    expect(unit()).toBe('day');
    await user.clear(input);
    await user.type(input, '2');
    expect(unit()).toBe('days');
    await user.clear(input);
    await user.type(input, '1');
    expect(unit()).toBe('day');
    await user.clear(input);
    await user.type(input, 'x');
    expect(unit()).toBe(unitOf(7));
  });

  it('marks a wrong value: invalid to a screen reader, outlined by its own class', () => {
    render(<Controlled held="0" wrong />);

    const input = screen.getByLabelText(label);
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input).toHaveClass(styles.wrong ?? 'wrong');
  });
});
