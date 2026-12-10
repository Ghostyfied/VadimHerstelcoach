// @vitest-environment node
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

const webRoot = join(import.meta.dirname, '..', '..');
const sourceRoot = join(webRoot, 'src');
const tokensPath = join(sourceRoot, 'styles', 'tokens.css');
const fontsPath = join(sourceRoot, 'styles', 'fonts.css');
// A scheme followed by `//`, or `//` alone, which the browser reads as the page's scheme.
const otherHost = /(?:[a-z][a-z0-9+.-]*:)?\/\/[^\s'")]+/i;

// Other tests write files of other kinds into src for a moment, so only style sheets are listed.
function styleSheetsUnderSource(): string[] {
  return readdirSync(sourceRoot, { recursive: true, encoding: 'utf8' })
    .filter((path) => path.endsWith('.css'))
    .map((path) => join(sourceRoot, path))
    .sort();
}

function withoutComments(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//g, '');
}

interface Declaration {
  property: string;
  value: string;
}

// A declaration starts after `{` or `;` and ends at `;` or `}`; a selector ends at `{` and never matches.
function declarationsOf(css: string): Declaration[] {
  const pattern = /(?<=^|[{;])\s*(--[\w-]+|[a-z][a-z-]*)\s*:\s*([^;{}]*?)\s*(?=[;}])/g;
  return [...withoutComments(css).matchAll(pattern)].map((match) => ({
    property: (match[1] ?? '').toLowerCase(),
    value: match[2] ?? '',
  }));
}

const colourOnly = /(^|-)color$|^(fill|stroke)$/;
const colourShorthand =
  /^(background|border(-(top|right|bottom|left|block|inline)(-(start|end))?)?|outline|box-shadow|text-shadow|text-decoration|column-rule)$/;
const sizeOnly = /^font-size$|radius$/;
const length = /^-?(\d+|\d*\.\d+)(px|rem|em|%)?$/;
const shorthandWords = new Set([
  'none',
  'solid',
  'dashed',
  'dotted',
  'double',
  'inset',
  'underline',
  'transparent',
  'currentcolor',
  'inherit',
]);

function wordsBesideTokens(value: string): string[] {
  return value
    .replace(/!important/gi, '')
    .replace(/var\(\s*--[\w-]+\s*\)/g, ' ')
    .split(/[\s,]+/)
    .filter((word) => word !== '')
    .map((word) => word.toLowerCase());
}

/** The declarations of a style sheet that state a colour, a font size or a radius of their own. */
function findLiteralValues(css: string): string[] {
  const found: string[] = [];
  for (const { property, value } of declarationsOf(css)) {
    const words = wordsBesideTokens(value);
    const literal =
      property.startsWith('--') ||
      (property === 'font' && value.trim() !== 'inherit') ||
      (sizeOnly.test(property) && words.some((word) => word !== 'inherit')) ||
      (colourOnly.test(property) &&
        words.some((word) => !['transparent', 'currentcolor', 'inherit'].includes(word))) ||
      (colourShorthand.test(property) &&
        words.some((word) => !length.test(word) && !shorthandWords.has(word)));
    if (literal) {
      found.push(`${property}: ${value}`);
    }
  }
  return found;
}

function tokensDeclared(): Map<string, string> {
  const tokens = new Map<string, string>();
  for (const { property, value } of declarationsOf(readFileSync(tokensPath, 'utf8'))) {
    expect(tokens.has(property), `${property} is declared twice in tokens.css`).toBe(false);
    tokens.set(property, value);
  }
  return tokens;
}

describe('the checker of literal values', () => {
  it.each([
    ['a hex colour', '.a { color: #fff; }'],
    ['a colour function', '.a { background-color: rgb(1, 2, 3); }'],
    ['a named colour', '.a { color: red; }'],
    ['a colour in a shorthand', '.a { border: 1px solid #e7e9ec; }'],
    ['a named colour in a shorthand', '.a { background: white; }'],
    ['a colour in a shadow', '.a { box-shadow: 0 1px 2px rgba(0, 0, 0, 0.1); }'],
    ['a font size', '.a { font-size: 13px; }'],
    ['a font size in the font shorthand', '.a { font: 600 13px sans-serif; }'],
    ['a radius', '.a { border-radius: 9px; }'],
    ['a radius of one corner', '.a { border-top-left-radius: 0.5rem; }'],
    ['a token with a literal fallback', '.a { color: var(--colour-ink, red); }'],
    ['a token of its own', '.a { --colour-local: red; color: var(--colour-local); }'],
    ['a declaration inside a nested rule', '@media (width > 1px) { .a:hover { color: red } }'],
    ['an important literal', '.a { color: red !important; }'],
  ])('reports %s', (_, css) => {
    expect(findLiteralValues(css)).toHaveLength(1);
  });

  it('accepts tokens, widths, keywords, and properties it does not govern', () => {
    const css = `
      .a:focus-visible { outline: 2px solid var(--colour-brand); outline-offset: 2px; }
      .b { border: var(--border-width) solid var(--colour-line); border-radius: var(--radius-button); }
      .c { font: inherit; color: inherit; background: none; font-size: var(--font-size-button); }
      .d { padding: 6px 11px; display: flex; font-weight: var(--font-weight-strong); }`;

    expect(findLiteralValues(css)).toEqual([]);
  });
});

describe('the style sheets under apps/web/src', () => {
  it('lists every style sheet by its extension, the components’ and the shared ones', () => {
    const listed = styleSheetsUnderSource().map((path) => relative(sourceRoot, path));

    expect(listed).toEqual(
      expect.arrayContaining([
        'styles/tokens.css',
        'styles/fonts.css',
        'styles/base.css',
        'ui/button.module.css',
        'ui/panel.module.css',
        'ui/page-heading.module.css',
        'ui/top-bar.module.css',
      ]),
    );
  });

  it('state no colour, font size or radius of their own outside tokens.css', () => {
    const sheets = styleSheetsUnderSource().filter((path) => path !== tokensPath);

    for (const path of sheets) {
      expect(findLiteralValues(readFileSync(path, 'utf8')), relative(sourceRoot, path)).toEqual([]);
    }
  });

  it('read only tokens that tokens.css declares', () => {
    const declared = tokensDeclared();

    for (const path of styleSheetsUnderSource()) {
      const css = withoutComments(readFileSync(path, 'utf8'));
      for (const [, name] of css.matchAll(/var\(\s*(--[\w-]+)/g)) {
        expect(declared.has(name ?? ''), `${relative(sourceRoot, path)} reads ${name}`).toBe(true);
      }
    }
  });

  it('show focus with an outline in the brand colour', () => {
    const base = withoutComments(readFileSync(join(sourceRoot, 'styles', 'base.css'), 'utf8'));

    expect(base).toMatch(/:focus-visible\s*\{[^}]*outline:[^;}]*var\(--colour-brand\)/);
  });
});

describe('tokens.css', () => {
  it('holds the values of the binding elements of the look, each once', () => {
    expect(Object.fromEntries(tokensDeclared())).toEqual({
      '--colour-brand': 'rgb(15, 95, 102)',
      '--colour-on-brand': 'rgb(255, 255, 255)',
      '--colour-ink': 'rgb(28, 33, 38)',
      '--colour-surface': 'rgb(255, 255, 255)',
      '--colour-line': 'rgb(231, 233, 236)',
      '--font-family': '"Figtree", system-ui, sans-serif',
      '--font-size-body': '15px',
      '--line-height-body': '1.5',
      '--font-size-app-name': '18px',
      '--font-size-button': '13px',
      '--font-size-heading': '22px',
      '--font-weight-strong': '600',
      '--border-width': '1px',
      '--radius-button': '9px',
      '--radius-panel': '16px',
      '--panel-padding-block': '18px',
      '--panel-padding-inline': '20px',
      '--top-bar-height': '60px',
    });
  });
});

describe('the font and the addresses the style sheets name', () => {
  it('declares the family Figtree from files inside @fontsource-variable/figtree', () => {
    const css = withoutComments(readFileSync(fontsPath, 'utf8'));
    const faces = [...css.matchAll(/@font-face\s*\{([^}]*)\}/g)].map((match) => match[1] ?? '');
    const fromWebApp = createRequire(join(webRoot, 'package.json'));

    expect(faces.length).toBeGreaterThan(0);
    for (const face of faces) {
      expect(face).toMatch(/font-family:\s*(['"])Figtree\1\s*;/);
      const sources = [...face.matchAll(/url\(\s*(['"])(.*?)\1\s*\)/g)].map(
        (match) => match[2] ?? '',
      );
      expect(sources.length).toBeGreaterThan(0);
      for (const source of sources) {
        expect(source).toMatch(/^@fontsource-variable\/figtree\/files\/[\w-]+\.woff2$/);
        expect(existsSync(fromWebApp.resolve(source)), source).toBe(true);
      }
    }
  });

  it('name no address on another host, in a style sheet or in the page', () => {
    const files = [...styleSheetsUnderSource(), join(webRoot, 'index.html')];
    for (const path of files) {
      const text = readFileSync(path, 'utf8');
      expect(text, relative(webRoot, path)).not.toMatch(otherHost);
      expect(text, relative(webRoot, path)).not.toMatch(/@import/i);
    }
  });

  it('would notice an address on another host', () => {
    expect("@import url('https://fonts.example.com/css');").toMatch(otherHost);
    expect("src: url('//fonts.example.com/a.woff2');").toMatch(otherHost);
  });
});
