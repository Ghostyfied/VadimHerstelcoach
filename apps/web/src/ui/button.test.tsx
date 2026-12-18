import { render, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { describe, expect, it, vi } from 'vitest';
import styles from './button.module.css';
import { Button, FileButton, LinkButton } from './button.tsx';

const label = 'press me';
const nextPage = 'the next page';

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
    expect(button).not.toHaveAttribute('aria-expanded');
  });

  it('is of the default size unless the large one is asked for', () => {
    render(
      <>
        <Button variant="primary" onClick={() => {}}>
          {label}
        </Button>
        <Button variant="secondary" size="large" onClick={() => {}}>
          {nextPage}
        </Button>
      </>,
    );

    expect(screen.getByRole('button', { name: label })).not.toHaveClass(styles.large ?? '');
    expect(screen.getByRole('button', { name: nextPage })).toHaveClass(
      styles.button ?? '',
      styles.secondary ?? '',
      styles.large ?? '',
    );
  });

  it.each([true, false])(
    'says whether the part of the page it shows and hides is shown: %s',
    (expanded) => {
      render(
        <Button variant="secondary" expanded={expanded} onClick={() => {}}>
          {label}
        </Button>,
      );

      expect(screen.getByRole('button', { name: label })).toHaveAttribute(
        'aria-expanded',
        String(expanded),
      );
    },
  );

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

  it('acts on no click while it is disabled, and is in use again once it is not', async () => {
    const onClick = vi.fn();
    const { rerender } = render(
      <Button variant="primary" disabled onClick={onClick}>
        {label}
      </Button>,
    );

    await userEvent.click(screen.getByRole('button', { name: label }));
    expect(screen.getByRole('button', { name: label })).toBeDisabled();
    expect(onClick).not.toHaveBeenCalled();

    rerender(
      <Button variant="primary" onClick={onClick}>
        {label}
      </Button>,
    );
    await userEvent.click(screen.getByRole('button', { name: label }));
    expect(onClick).toHaveBeenCalledTimes(1);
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

describe('LinkButton', () => {
  /** `button` as the page at `/` in a router that also knows `/next`; returns the router. */
  function renderAt(button: ReactNode) {
    const router = createMemoryRouter(
      [
        { path: '/', element: button },
        { path: '/next', element: <p>{nextPage}</p> },
      ],
      { initialEntries: ['/'] },
    );
    render(<RouterProvider router={router} />);
    return router;
  }

  it.each([
    ['primary', 'secondary'],
    ['secondary', 'primary'],
  ] as const)('is a link to its address, styled as the %s button', (variant, other) => {
    renderAt(
      <LinkButton variant={variant} to="/next">
        {label}
      </LinkButton>,
    );

    const link = screen.getByRole('link', { name: label });
    expect(link).toHaveAttribute('href', '/next');
    expect(link).toHaveClass(styles.button ?? '', styles[variant] ?? '');
    expect(link).not.toHaveClass(styles[other] ?? '');
    expect(link).not.toHaveAttribute('style');
  });

  it('is of the large size when asked for, and of the default one otherwise', () => {
    renderAt(
      <>
        <LinkButton variant="primary" to="/next">
          {label}
        </LinkButton>
        <LinkButton variant="primary" size="large" to="/next">
          {nextPage}
        </LinkButton>
      </>,
    );

    expect(screen.getByRole('link', { name: label })).not.toHaveClass(styles.large ?? '');
    expect(screen.getByRole('link', { name: nextPage })).toHaveClass(
      styles.button ?? '',
      styles.primary ?? '',
      styles.large ?? '',
    );
  });

  it('opens its address on a click, within the app', async () => {
    const router = renderAt(
      <LinkButton variant="primary" to="/next">
        {label}
      </LinkButton>,
    );

    await userEvent.click(screen.getByRole('link', { name: label }));

    expect(router.state.location.pathname).toBe('/next');
    expect(screen.getByText(nextPage)).toBeVisible();
  });
});

describe('FileButton', () => {
  const video = () => new File(['abc'], 'clip.mp4', { type: 'video/mp4' });

  it('is a file input labelled by its words, inside a label styled as the button, with the kinds of file it takes', () => {
    render(
      <FileButton variant="secondary" accept="video/*" onChoose={() => {}}>
        {label}
      </FileButton>,
    );

    const input = screen.getByLabelText(label);
    expect(input).toHaveAttribute('type', 'file');
    expect(input).toHaveAttribute('accept', 'video/*');
    expect(input).not.toHaveAttribute('capture');
    const host = input.closest('label');
    expect(host).toHaveClass(styles.button ?? '', styles.secondary ?? '', styles.file ?? '');
    expect(host).not.toHaveAttribute('style');
  });

  it('asks a phone for its camera with `capture`', () => {
    render(
      <FileButton variant="secondary" accept="video/*" capture onChoose={() => {}}>
        {label}
      </FileButton>,
    );

    expect(screen.getByLabelText(label)).toHaveAttribute('capture');
  });

  it('hands each file chosen to `onChoose`, the same file chosen twice included', async () => {
    const onChoose = vi.fn();
    const user = userEvent.setup();
    render(
      <FileButton variant="secondary" accept="video/*" onChoose={onChoose}>
        {label}
      </FileButton>,
    );
    const file = video();

    await user.upload(screen.getByLabelText(label), file);
    await user.upload(screen.getByLabelText(label), file);

    expect(onChoose.mock.calls).toEqual([[file], [file]]);
  });

  it('takes focus from the keyboard', async () => {
    const user = userEvent.setup();
    render(
      <FileButton variant="secondary" accept="video/*" onChoose={() => {}}>
        {label}
      </FileButton>,
    );

    await user.tab();

    expect(screen.getByLabelText(label)).toHaveFocus();
  });
});
