import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import styles from './top-bar.module.css';
import { TopBar } from './top-bar.tsx';

describe('TopBar', () => {
  it('renders the title and its content in the page’s banner', () => {
    render(
      <TopBar title="An app">
        <span data-testid="action" />
      </TopBar>,
    );

    const banner = screen.getByRole('banner');
    expect(banner).toHaveClass(styles.topBar ?? '');
    expect(banner).not.toHaveAttribute('style');
    expect(within(banner).getByText('An app')).toBeInTheDocument();
    expect(within(banner).getByTestId('action')).toBeInTheDocument();
  });
});
