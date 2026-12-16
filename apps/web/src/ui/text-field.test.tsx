import { render, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import styles from './text-field.module.css';
import { TextArea, TextField } from './text-field.tsx';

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

  // A name written to be read is left to the browser's own capital, correction and spelling check.
  it('leaves capital, correction and spelling check to the browser in a field that holds prose', () => {
    render(<TextField label={label} type="text" prose value="" onChange={() => {}} />);

    const input = screen.getByLabelText(label);
    expect(input).not.toHaveAttribute('spellcheck');
    expect(input).not.toHaveAttribute('autocapitalize');
    expect(input).not.toHaveAttribute('autocorrect');
  });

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

function ControlledArea({ onChange }: { onChange: (value: string) => void }) {
  const [value, setValue] = useState('first');
  return (
    <TextArea
      label="Instructions"
      value={value}
      onChange={(next) => {
        setValue(next);
        onChange(next);
      }}
    />
  );
}

describe('TextArea', () => {
  it('is a text of more than one line, named by its label, showing its value, styled as a field', () => {
    render(<ControlledArea onChange={() => {}} />);

    const area = screen.getByRole('textbox', { name: 'Instructions' });
    expect(area.tagName).toBe('TEXTAREA');
    expect(area).toHaveValue('first');
    expect(area).toHaveClass(styles.input ?? '', styles.multiline ?? '');
    expect(area).not.toHaveAttribute('style');
  });

  it('hands each change to onChange, line breaks included', async () => {
    const onChange = vi.fn();
    render(<ControlledArea onChange={onChange} />);
    const area = screen.getByRole('textbox', { name: 'Instructions' });

    await userEvent.clear(area);
    await userEvent.type(area, 'a{Enter}b');

    expect(area).toHaveValue('a\nb');
    expect(onChange).toHaveBeenLastCalledWith('a\nb');
  });

  it('leaves capital, correction and spelling check to the browser', () => {
    render(<TextArea label="Instructions" value="" onChange={() => {}} />);

    const area = screen.getByRole('textbox', { name: 'Instructions' });
    expect(area).not.toHaveAttribute('spellcheck');
    expect(area).not.toHaveAttribute('autocapitalize');
    expect(area).not.toHaveAttribute('autocorrect');
  });

  it('gives a text area beside a field a label of its own', () => {
    render(
      <>
        <TextField label="Name" type="text" prose value="" onChange={() => {}} />
        <TextArea label="Instructions" value="" onChange={() => {}} />
      </>,
    );

    expect(screen.getByLabelText('Name')).not.toBe(screen.getByLabelText('Instructions'));
    expect(screen.getByLabelText('Instructions').tagName).toBe('TEXTAREA');
  });
});
