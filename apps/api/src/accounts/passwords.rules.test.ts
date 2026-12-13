import { passwordLengthOf } from '@herstelcoach/shared';
import { describe, expect, it } from 'vitest';
import { checkNewPassword, passwordForm } from './passwords.rules.ts';

// An invented list, in the form the real one is kept in: lower-cased.
const common = new Set(['wachtwoord-voorbeeld', 'koffie-café-ochtend']);

// One code point, two UTF-16 code units.
const emoji = '\u{1F600}';
const loneHighSurrogate = '\uD800';
const loneLowSurrogate = '\uDC00';

describe('checkNewPassword', () => {
  it.each([
    [11, 'too_short'],
    [12, 'ok'],
    [128, 'ok'],
    [129, 'too_long'],
  ])('judges an uncommon password of %i characters %s', (length, expected) => {
    expect(checkNewPassword('k'.repeat(length), common)).toBe(expected);
  });

  it.each([11, 12, 128, 129])(
    'counts %i emoji as the shared length rule does, in code points',
    (length) => {
      const text = emoji.repeat(length);

      expect(checkNewPassword(text, common)).toBe(passwordLengthOf(text));
    },
  );

  it.each([
    'wachtwoord-voorbeeld',
    'Wachtwoord-Voorbeeld',
    'WACHTWOORD-VOORBEELD',
    'wAcHtWoOrD-vOoRbEeLd',
  ])('judges the listed password %s too common, in any capitals', (text) => {
    expect(checkNewPassword(text, common)).toBe('too_common');
  });

  it('judges a listed password typed in full-width letters too common', () => {
    expect(checkNewPassword('ｗａｃｈｔｗｏｏｒｄ－ｖｏｏｒｂｅｅｌｄ', common)).toBe('too_common');
  });

  it('judges a listed password with a letter typed as letter and accent too common', () => {
    const decomposed = 'koffie-café-ochtend';

    expect(decomposed).not.toBe('koffie-café-ochtend');
    expect(checkNewPassword(decomposed, common)).toBe('too_common');
  });

  it('judges a password of an allowed length that is not on the list ok', () => {
    expect(checkNewPassword('wachtwoord-voorbeeld2', common)).toBe('ok');
  });

  it('judges a listed password that is too short by its length', () => {
    expect(checkNewPassword('kort-woord', new Set(['kort-woord']))).toBe('too_short');
  });

  it.each([
    ['a lone high surrogate', `geheim-wachtwoord${loneHighSurrogate}`],
    ['a lone low surrogate', `${loneLowSurrogate}geheim-wachtwoord`],
  ])('refuses a password holding %s as not well-formed', (_what, text) => {
    expect(checkNewPassword(text, common)).toBe('not_well_formed');
  });

  it.each([
    ['too short', loneHighSurrogate],
    ['too long', `${'k'.repeat(128)}${loneHighSurrogate}`],
  ])(
    'judges a text that is not well-formed before its length, when it is also %s',
    (_what, text) => {
      expect(checkNewPassword(text, common)).toBe('not_well_formed');
    },
  );
});

describe('passwordForm', () => {
  it('brings a letter typed as letter and accent to the one composed letter', () => {
    expect(passwordForm('café')).toBe('café');
  });

  it('brings full-width letters and a ligature to their plain letters', () => {
    expect(passwordForm('ＡＢＣﬁ')).toBe('ABCfi');
  });

  it('keeps capitals, since a password is case-sensitive', () => {
    expect(passwordForm('Geheim-Wachtwoord')).toBe('Geheim-Wachtwoord');
  });

  it.each([
    ['a lone high surrogate', `abc${loneHighSurrogate}`],
    ['a lone low surrogate', `abc${loneLowSurrogate}`],
  ])('gives no form for a text holding %s', (_what, text) => {
    expect(passwordForm(text)).toBeUndefined();
  });

  it('keeps a pair of surrogates that is one character', () => {
    expect(passwordForm(emoji)).toBe(emoji);
  });
});
