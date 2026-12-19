import { createTranslator, languages } from '@herstelcoach/shared';
import { render, screen, within } from '@testing-library/react';
import { I18nextProvider } from 'react-i18next';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { NavigationRail } from './navigation-rail.tsx';

function renderRail({ isOwner, at = '/clients' }: { isOwner: boolean; at?: string }) {
  const translator = createTranslator('en');
  render(
    <I18nextProvider i18n={translator}>
      <MemoryRouter initialEntries={[at]}>
        <NavigationRail isOwner={isOwner} />
      </MemoryRouter>
    </I18nextProvider>,
  );
  const rail = screen.getByRole('navigation', { name: translator.t('rail.label') });
  return { rail, t: translator.t };
}

function entriesOf(rail: HTMLElement): Array<[string | null, string | null]> {
  return within(rail)
    .getAllByRole('link')
    .map((link) => [link.textContent, link.getAttribute('href')]);
}

describe('NavigationRail', () => {
  it('holds, for a practitioner, the client list and the library, and no owner’s page', () => {
    const { rail, t } = renderRail({ isOwner: false });

    expect(entriesOf(rail)).toEqual([
      [t('rail.clients'), '/clients'],
      [t('rail.library'), '/library'],
    ]);
  });

  it('holds, for the owner, the client list, the library, the practitioners, the team overview and the practice settings', () => {
    const { rail, t } = renderRail({ isOwner: true });

    expect(entriesOf(rail)).toEqual([
      [t('rail.clients'), '/clients'],
      [t('rail.library'), '/library'],
      [t('rail.practitioners'), '/practitioners'],
      [t('rail.teamOverview'), '/team-overview'],
      [t('rail.practiceSettings'), '/practice'],
    ]);
  });

  it.each([
    ['/clients', 'rail.clients'],
    ['/clients/3c5e0a7d-2b1f-4e8a-9d6c-7f0b1a2c3d4e', 'rail.clients'],
    ['/library', 'rail.library'],
    ['/library/3c5e0a7d-2b1f-4e8a-9d6c-7f0b1a2c3d4e', 'rail.library'],
    ['/practitioners', 'rail.practitioners'],
    ['/team-overview', 'rail.teamOverview'],
    ['/practice', 'rail.practiceSettings'],
  ])('marks, at %s, the entry %s as the current page, and no other', (at, key) => {
    const { rail, t } = renderRail({ isOwner: true, at });

    const current = within(rail)
      .getAllByRole('link')
      .filter((link) => link.getAttribute('aria-current') === 'page');
    expect(current.map((link) => link.textContent)).toEqual([t(key)]);
  });

  it.each(languages)('has a text for each entry in %s', (language) => {
    const { t } = createTranslator(language);

    for (const key of [
      'rail.label',
      'rail.clients',
      'rail.library',
      'rail.practitioners',
      'rail.teamOverview',
      'rail.practiceSettings',
    ]) {
      expect(t(key)).not.toBe(key);
    }
  });
});
