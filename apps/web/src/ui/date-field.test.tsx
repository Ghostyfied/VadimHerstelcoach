import { FIRST_DATE, LAST_DATE } from '@herstelcoach/shared';
import { render, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { DateField } from './date-field.tsx';
import styles from './marked-field.module.css';

const label = 'Start date';

function Controlled({ held, wrong = false }: { held: string; wrong?: boolean }) {
  const [value, setValue] = useState(held);
  return <DateField label={label} value={value} onChange={setValue} wrong={wrong} />;
}

describe('DateField', () => {
  it('is a date input named by its label, offering the days the shared date schema takes, holding the day entered', async () => {
    const user = userEvent.setup();
    render(<Controlled held="2027-01-04" />);

    const input = screen.getByLabelText(label);
    expect(input).toHaveAttribute('type', 'date');
    expect(input).toHaveAttribute('min', FIRST_DATE);
    expect(input).toHaveAttribute('max', LAST_DATE);
    expect(input).toHaveValue('2027-01-04');
    expect(input).toHaveClass(styles.input ?? 'input');
    expect(input).not.toHaveAttribute('aria-invalid');

    await user.clear(input);
    await user.type(input, '2028-02-29');
    expect(input).toHaveValue('2028-02-29');
  });

  it('marks a refused day: invalid to a screen reader, outlined by the shared field’s class', () => {
    render(<Controlled held="1999-12-31" wrong />);

    const input = screen.getByLabelText(label);
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input).toHaveClass(styles.wrong ?? 'wrong');
  });

  it('has the look of the shared field: its label and input take the shared sheet’s classes', () => {
    render(<Controlled held="" />);

    const input = screen.getByLabelText(label);
    expect(screen.getByText(label)).toHaveClass(styles.label ?? 'label');
    expect(input.parentElement).toHaveClass(styles.field ?? 'field');
  });
});
