import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import styles from './panel.module.css';
import { Panel } from './panel.tsx';

describe('Panel', () => {
  it('renders its content inside the panel', () => {
    render(
      <Panel>
        <span data-testid="content" />
      </Panel>,
    );

    const content = screen.getByTestId('content');
    expect(content.parentElement).toHaveClass(styles.panel ?? '');
    expect(content.parentElement).not.toHaveAttribute('style');
  });
});
