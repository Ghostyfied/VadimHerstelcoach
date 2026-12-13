import { render, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import styles from './button.module.css';
import { Button } from './button.tsx';

const label = 'press me';

describe('Button', () => {
  it('renders as primary', () => {
    render(
      <Button variant="primary" onClick={() => {}}>
        {label}
      </Button>,
    );

    const button = screen.getByRole('button', { name: label });
    expect(button).toHaveClass(styles.button ?? '', styles.primary ?? '');
    expect(button).not.toHaveClass(styles.secondary ?? '');
  });

  it('renders as secondary', () => {
    render(
      <Button variant="secondary" onClick={() => {}}>
        {label}
      </Button>,
    );

    const button = screen.getByRole('button', { name: label });
    expect(button).toHaveClass(styles.button ?? '', styles.secondary ?? '');
    expect(button).not.toHaveClass(styles.primary ?? '');
  });

  it('is a real button that submits no form and sets no inline style', () => {
    render(
      <Button variant="primary" onClick={() => {}}>
        {label}
      </Button>,
    );

    const button = screen.getByRole('button', { name: label });
    expect(button.tagName).toBe('BUTTON');
    expect(button).toHaveAttribute('type', 'button');
    expect(button).not.toHaveAttribute('style');
  });

  it('acts on a click', async () => {
    const onClick = vi.fn();
    render(
      <Button variant="primary" onClick={onClick}>
        {label}
      </Button>,
    );

    await userEvent.click(screen.getByRole('button', { name: label }));

    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['Enter', '{Enter}'],
    ['Space', ' '],
  ])('takes focus from the keyboard and acts on %s', async (_, key) => {
    const onClick = vi.fn();
    const user = userEvent.setup();
    render(
      <Button variant="secondary" onClick={onClick}>
        {label}
      </Button>,
    );

    await user.tab();
    expect(screen.getByRole('button', { name: label })).toHaveFocus();

    await user.keyboard(key);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('submits its form, once, as a submit button without an onClick of its own', async () => {
    const onSubmit = vi.fn((event: SubmitEvent) => event.preventDefault());
    render(
      <form onSubmit={(event) => onSubmit(event.nativeEvent as SubmitEvent)}>
        <Button variant="primary" type="submit">
          {label}
        </Button>
      </form>,
    );

    const button = screen.getByRole('button', { name: label });
    expect(button).toHaveAttribute('type', 'submit');
    await userEvent.click(button);

    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it('submits no form as a plain button inside one', async () => {
    const onSubmit = vi.fn((event: SubmitEvent) => event.preventDefault());
    const onClick = vi.fn();
    render(
      <form onSubmit={(event) => onSubmit(event.nativeEvent as SubmitEvent)}>
        <Button variant="secondary" onClick={onClick}>
          {label}
        </Button>
      </form>,
    );

    await userEvent.click(screen.getByRole('button', { name: label }));

    expect(onClick).toHaveBeenCalledTimes(1);
    expect(onSubmit).not.toHaveBeenCalled();
  });
});
