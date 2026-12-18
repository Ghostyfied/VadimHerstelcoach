import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { AlertIcon } from './alert-icon.tsx';

function drawn(size: number): SVGSVGElement {
  const { container } = render(<AlertIcon size={size} />);
  const icon = container.querySelector('svg');
  if (icon === null) {
    throw new Error('No icon drawn.');
  }
  return icon;
}

describe('AlertIcon', () => {
  it('draws the alert triangle with its exclamation mark, in the colour of the text around it', () => {
    const icon = drawn(14);

    expect(icon).toHaveAttribute('viewBox', '0 0 24 24');
    expect(icon).toHaveAttribute('stroke', 'currentColor');
    expect([...icon.querySelectorAll('path')].map((path) => path.getAttribute('d'))).toEqual([
      'M12 3 2 20h20z',
      'M12 10v4M12 17h.01',
    ]);
  });

  it('is decorative: hidden from screen readers and out of the keyboard’s reach', () => {
    const icon = drawn(14);

    expect(icon).toHaveAttribute('aria-hidden', 'true');
    expect(icon).toHaveAttribute('focusable', 'false');
    expect(icon).not.toHaveAttribute('role');
    expect(icon).not.toHaveAttribute('tabindex');
  });

  it.each([14, 18])('is as wide and as high as the %i pixels its caller gives', (size) => {
    const icon = drawn(size);

    expect(icon).toHaveAttribute('width', String(size));
    expect(icon).toHaveAttribute('height', String(size));
  });
});
