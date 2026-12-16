import { render, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import styles from './text-field.module.css';
import { TextField } from './text-field.tsx';

const label = 'Email address';

function Controlled({ onChange }: { onChange?: (value: string) => void }) {
  const [value, setValue] = useState('first');
  return (
    <TextField
      label={label}
      type="email"
      autoComplete="username"
      value={value}
      onChange={(next) => {
        setValue(next);
        onChange?.(next);
      }}
    />
  );
}

describe('TextField', () => {
  it('is an input of its type, named by its label, showing its value', () => {
    render(<Controlled />);

    const input = screen.getByLabelText(label);
    expect(input.tagName).toBe('INPUT');
    expect(input).toHaveAttribute('type', 'email');
    expect(input).toHaveAttribute('autocomplete', 'username');
    expect(input).toHaveValue('first');
    expect(input).toHaveClass(styles.input ?? '');
    expect(input).not.toHaveAttribute('style');
  });

  // An address, a password and a code are typed exactly: a keyboard that corrects or capitalises
  // would change them, and a spelling checker may send what is typed to its maker.
  it.each(['text', 'email', 'password'] as const)(
    'leaves what is typed in a field of type %s as typed',
    (type) => {
      render(<TextField label={label} type={type} value="" onChange={() => {}} />);

      const input = screen.getByLabelText(label);
      expect(input).toHaveAttribute('spellcheck', 'false');
      expect(input).toHaveAttribute('autocapitalize', 'off');
      expect(input).toHaveAttribute('autocorrect', 'off');
    },
  );

  it('asks a phone for its keys for numbers only when told to', () => {
    render(
      <>
        <TextField label="Code" type="text" inputMode="numeric" value="" onChange={() => {}} />
        <TextField label="Name" type="text" value="" onChange={() => {}} />
      </>,
    );

    expect(screen.getByLabelText('Code')).toHaveAttribute('inputmode', 'numeric');
    expect(screen.getByLabelText('Name')).not.toHaveAttribute('inputmode');
  });

  it('hands each change to onChange', async () => {
    const onChange = vi.fn();
    render(<Controlled onChange={onChange} />);
    const input = screen.getByLabelText(label);

    await userEvent.clear(input);
    await userEvent.type(input, 'ab');

    expect(input).toHaveValue('ab');
    expect(onChange).toHaveBeenLastCalledWith('ab');
  });

  it('gives two fields on one page labels of their own', () => {
    render(
      <>
        <TextField label="One" type="text" value="" onChange={() => {}} />
        <TextField label="Two" type="password" value="" onChange={() => {}} />
      </>,
    );

    expect(screen.getByLabelText('One')).not.toBe(screen.getByLabelText('Two'));
    expect(screen.getByLabelText('Two')).toHaveAttribute('type', 'password');
  });
});
