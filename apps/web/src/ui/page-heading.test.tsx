import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import styles from './page-heading.module.css';
import { PageHeading } from './page-heading.tsx';

describe('PageHeading', () => {
  it('renders its content as the page’s first-level heading', () => {
    render(<PageHeading>{'A page'}</PageHeading>);

    const heading = screen.getByRole('heading', { level: 1, name: 'A page' });
    expect(heading).toHaveClass(styles.heading ?? '');
    expect(heading).not.toHaveAttribute('style');
  });
});
