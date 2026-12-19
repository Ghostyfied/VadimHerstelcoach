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
  // The values of the triangle the client list's flags drew inline before it was shared, so the
  // list keeps its look: an outline in the text's colour, 2 units wide, with rounded ends and corners.
  it('draws the alert triangle with its exclamation mark, as the client list’s flags drew it', () => {
    const icon = drawn(14);

    expect(icon).toHaveAttribute('viewBox', '0 0 24 24');
    expect(icon).toHaveAttribute('fill', 'none');
    expect(icon).toHaveAttribute('stroke', 'currentColor');
    expect(icon).toHaveAttribute('stroke-width', '2');
    expect(icon).toHaveAttribute('stroke-linecap', 'round');
    expect(icon).toHaveAttribute('stroke-linejoin', 'round');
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
