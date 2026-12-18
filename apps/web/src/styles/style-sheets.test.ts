// @vitest-environment node
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, relative, resolve } from 'node:path';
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

// The lint test writes a component into src for a moment, so a listed file may be gone when read.
function componentsImportingSheets(): Array<{ path: string; source: string }> {
  const components: Array<{ path: string; source: string }> = [];
  const files = readdirSync(sourceRoot, { recursive: true, encoding: 'utf8' })
    .filter((path) => /\.tsx?$/.test(path) && !/\.test\.tsx?$/.test(path))
    .sort();
  for (const file of files) {
    const path = join(sourceRoot, file);
    let source: string;
    try {
      source = readFileSync(path, 'utf8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        continue;
      }
      throw error;
    }
    if (anySheetNamed.test(source)) {
      components.push({ path, source });
    }
  }
  return components;
}

function withoutComments(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//g, '');
}

const anySheetNamed = /['"][^'"]+\.module\.css['"]/;

function sheetImport(): RegExp {
  return /import\s+([A-Za-z_$][\w$]*)\s+from\s+['"]([^'"]+\.module\.css)['"]/g;
}

/** The class selectors a style sheet defines, in any of its rules. */
function classesOf(css: string): Set<string> {
  const classes = new Set<string>();
  for (const [, selector] of withoutComments(css).matchAll(/([^{};]*)\{/g)) {
    for (const [, name] of (selector ?? '').matchAll(/\.(-?[_a-zA-Z][\w-]*)/g)) {
      classes.add(name ?? '');
    }
  }
  return classes;
}

// `styles[variant]` is resolved through the string-literal union the file gives `variant`.
function namesOfKey(key: string, source: string): string[] | undefined {
  const literal = /^(['"])([^'"]*)\1$/.exec(key);
  if (literal) {
    return [literal[2] ?? ''];
  }
  if (!/^[A-Za-z_$][\w$]*$/.test(key)) {
    return undefined;
  }
  const union = new RegExp(
    `(?<![\\w$])${key}\\??\\s*:\\s*((?:'[^']*'|"[^"]*")(?:\\s*\\|\\s*(?:'[^']*'|"[^"]*"))*)`,
  ).exec(source);
  return union
    ? [...(union[1] ?? '').matchAll(/(['"])([^'"]*)\1/g)].map((m) => m[2] ?? '')
    : undefined;
}

/**
 * The class names a component reads from the style sheets it imports that the sheet does not
 * define, and the reads by a computed name it cannot list.
 */
function classReadsMissing(source: string, sheetOf: (specifier: string) => string): string[] {
  const missing: string[] = [];
  const named = source.match(new RegExp(anySheetNamed, 'g'))?.length ?? 0;
  if (named !== [...source.matchAll(sheetImport())].length) {
    missing.push('a style sheet is imported other than as `import <name> from`');
  }
  for (const [statement, name, specifier] of source.matchAll(sheetImport())) {
    const defined = classesOf(sheetOf(specifier ?? ''));
    const identifier = `(?<![\\w$.])${(name ?? '').replaceAll('$', '\\$')}`;
    const reads = new RegExp(
      `${identifier}(?:\\.([A-Za-z_$][\\w$]*)|\\[\\s*([^\\]]*?)\\s*\\])`,
      'g',
    );
    const otherUses = new RegExp(`${identifier}(?![\\w$])(?!\\.[A-Za-z_$]|\\[)`, 'g');
    if (otherUses.test(source.replace(statement, ''))) {
      missing.push(`${name} is used other than as ${name}.<class> or ${name}[…] (${specifier})`);
    }
    for (const [read, dotted, key] of source.matchAll(reads)) {
      const names = dotted === undefined ? namesOfKey(key ?? '', source) : [dotted];
      if (names === undefined) {
        missing.push(`${read} reads a class by a name that cannot be listed (${specifier})`);
        continue;
      }
      for (const className of names.filter((each) => !defined.has(each))) {
        missing.push(`.${className} read as ${read} is not in ${specifier}`);
      }
    }
  }
  return missing;
}

/** The declarations of the top-level rule whose selector is exactly `.<className>`, in their order. */
function ruleOf(css: string, className: string): Declaration[] {
  const text = withoutComments(css);
  const depthAt = (index: number) =>
    [...text.slice(0, index)].reduce((depth, c) => depth + (c === '{' ? 1 : c === '}' ? -1 : 0), 0);
  const rule = [
    ...text.matchAll(new RegExp(`(?<=^|[{};])\\s*\\.${className}\\s*\\{([^{}]*)\\}`, 'g')),
  ].find((match) => depthAt(match.index) === 0);
  expect(rule, `.${className} has a top-level rule of its own`).toBeDefined();
  return declarationsOf(rule?.[1] ?? '');
}

/** The value of the last declaration in a rule that sets one of the given properties. */
function lastValueOf(declarations: Declaration[], properties: string[]): string | undefined {
  return declarations.filter(({ property }) => properties.includes(property)).at(-1)?.value;
}

interface Declaration {
  property: string;
  value: string;
}

// A declaration starts after `{`, `;` or a nested rule's `}` and ends at `;` or `}`; a selector ends
// at `{` and never matches.
function declarationsOf(css: string): Declaration[] {
  const pattern = /(?<=^|[{;}])\s*(--[\w-]+|-?[a-z][a-z0-9-]*)\s*:\s*([^;{}]*?)\s*(?=[;}])/gi;
  return [...withoutComments(css).matchAll(pattern)].map((match) => {
    const property = match[1] ?? '';
    return {
      property: property.startsWith('--') ? property : property.toLowerCase(),
      value: match[2] ?? '',
    };
  });
}

const colourLiteral =
  /#[0-9a-f]{3,8}\b|(?<![\w-])(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color|color-mix)\(/i;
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

// The named colours of CSS Color; `transparent` and `currentcolor` are keywords, not named colours.
const namedColours = new Set(
  `aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet
  brown burlywood cadetblue chartreuse chocolate coral cornflowerblue cornsilk crimson cyan darkblue
  darkcyan darkgoldenrod darkgray darkgreen darkgrey darkkhaki darkmagenta darkolivegreen darkorange
  darkorchid darkred darksalmon darkseagreen darkslateblue darkslategray darkslategrey darkturquoise
  darkviolet deeppink deepskyblue dimgray dimgrey dodgerblue firebrick floralwhite forestgreen
  fuchsia gainsboro ghostwhite gold goldenrod gray green greenyellow grey honeydew hotpink indianred
  indigo ivory khaki lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral lightcyan
  lightgoldenrodyellow lightgray lightgreen lightgrey lightpink lightsalmon lightseagreen
  lightskyblue lightslategray lightslategrey lightsteelblue lightyellow lime limegreen linen magenta
  maroon mediumaquamarine mediumblue mediumorchid mediumpurple mediumseagreen mediumslateblue
  mediumspringgreen mediumturquoise mediumvioletred midnightblue mintcream mistyrose moccasin
  navajowhite navy oldlace olive olivedrab orange orangered orchid palegoldenrod palegreen
  paleturquoise palevioletred papayawhip peachpuff peru pink plum powderblue purple rebeccapurple
  red rosybrown royalblue saddlebrown salmon sandybrown seagreen seashell sienna silver skyblue
  slateblue slategray slategrey snow springgreen steelblue tan teal thistle tomato turquoise violet
  wheat white whitesmoke yellow yellowgreen`.split(/\s+/),
);

// A whole word of a value, outside a `url(...)` and a quoted string; a hyphen belongs to the word,
// so a custom property's name such as `--colour-brand` holds none.
function namesAColour(value: string): boolean {
  const bare = value.replace(/(['"])(?:\\.|(?!\1).)*\1/g, ' ').replace(/url\([^)]*\)/gi, ' ');
  return [...bare.matchAll(/(?<![\w-])[a-z]+(?![\w-])/gi)].some(([word]) =>
    namedColours.has(word.toLowerCase()),
  );
}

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
      colourLiteral.test(value) ||
      namesAColour(value) ||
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
    ['a declaration after a nested rule', '.a { &:hover { color: inherit } background: #fff; }'],
    ['a property written in capitals', '.a { COLOR: #fff; }'],
    ['a vendor-prefixed property', '.a { -webkit-text-fill-color: #fff; }'],
    ['a colour in an outline', '.a { outline: 2px solid #000; }'],
    ['an hsl colour', '.a { color: hsl(180 50% 30%); }'],
    ['an oklch colour', '.a { color: oklch(50% 0.1 200); }'],
    ['a colour mix', '.a { color: color-mix(in srgb, var(--colour-brand), white); }'],
    ['a colour of one border side', '.a { border-top-color: #000; }'],
    ['a fill', '.a { fill: rgb(0 0 0); }'],
    ['a stroke', '.a { stroke: black; }'],
    ['a text shadow', '.a { text-shadow: 0 1px 0 #000; }'],
    ['a gradient in a background image', '.a { background-image: linear-gradient(#fff, #000); }'],
    ['a colour in a border image', '.a { border-image: linear-gradient(#fff, #000) 1; }'],
    ['a colour in a mask', '.a { mask: linear-gradient(rgb(0 0 0), transparent); }'],
    ['a colour in a filter', '.a { filter: drop-shadow(0 1px 2px #000); }'],
    ['a named colour in a gradient', '.a { background-image: linear-gradient(red, blue); }'],
    ['a named colour in a filter', '.a { filter: drop-shadow(0 1px red); }'],
    ['a named colour in a border image', '.a { border-image: linear-gradient(White, tan) 1; }'],
    ['a named colour in a text stroke', '.a { -webkit-text-stroke: 1px rebeccapurple; }'],
    [
      'a colour in a value over two lines',
      '.a {\n  background-image:\n    linear-gradient(\n      #fff,\n      #000\n    );\n}',
    ],
  ])('reports %s', (_, css) => {
    expect(findLiteralValues(css)).toHaveLength(1);
  });

  it('knows the 148 named colours of CSS Color', () => {
    expect(namedColours.size).toBe(148);
    expect(namedColours.has('transparent') || namedColours.has('currentcolor')).toBe(false);
  });

  it('accepts tokens, widths, keywords, and properties it does not govern', () => {
    const css = `
      .a:focus-visible { outline: 2px solid var(--colour-brand); outline-offset: 2px; }
      .b { border: var(--border-width) solid var(--colour-line); border-radius: var(--radius-button); }
      .c { font: inherit; color: inherit; background: none; font-size: var(--font-size-button); }
      .d { padding: 6px 11px; display: flex; font-weight: var(--font-weight-strong); }
      .e { color: currentColor; border-color: transparent; }
      .f { border: 0; } .g { border: none; }
      .h { &:hover { text-decoration: underline } background-image: none; }
      .i { background-image: linear-gradient(var(--colour-brand), var(--colour-surface)); }
      .m { padding: var(--red) var(--space-white); }
      .j { font-family: "Tan", 'Linen', sans-serif; border-style: solid; }
      .k { background-image: url("red.svg"); mask: url(white-mask.svg); cursor: pointer; }
      .l { display: inline-flex; justify-content: space-between; content: "black"; }`;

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
        'ui/navigation-rail.module.css',
      ]),
    );
  });

  it('hide text from the eye, for a screen reader alone, in one shared rule', () => {
    const hiding = styleSheetsUnderSource().filter((path) =>
      /clip-path\s*:\s*inset\(\s*50%\s*\)/.test(withoutComments(readFileSync(path, 'utf8'))),
    );

    expect(hiding.map((path) => relative(sourceRoot, path))).toEqual([
      'ui/screen-reader.module.css',
    ]);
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

describe('the checker of class reads', () => {
  const sheet =
    '.button { display: flex; }\n.primary { color: inherit; }\n.wide :focus-visible { }';
  const component = (body: string) =>
    `import styles from './x.module.css';\ninterface P { variant: 'primary' | 'secondary' }\n${body}`;

  it('reports a class the sheet does not define, by its name and its sheet', () => {
    expect(classReadsMissing(component('styles.button; styles.missing;'), () => sheet)).toEqual([
      '.missing read as styles.missing is not in ./x.module.css',
    ]);
  });

  it('reports a variant of a computed read that the sheet does not define', () => {
    expect(classReadsMissing(component('styles[variant];'), () => sheet)).toEqual([
      '.secondary read as styles[variant] is not in ./x.module.css',
    ]);
  });

  it('reports a read by a computed name it cannot list', () => {
    expect(classReadsMissing(component('styles[variant + size];'), () => sheet)).toHaveLength(1);
  });

  it('reports a sheet imported in a form whose reads it cannot follow', () => {
    const source = "import * as styles from './x.module.css';\nstyles.missing;";

    expect(classReadsMissing(source, () => sheet)).toHaveLength(1);
  });

  it.each([
    ['taken apart', 'const { missing } = styles;'],
    ['under another name', 'const s = styles;\ns.missing;'],
    ['passed whole', 'render(styles);'],
  ])('reports a sheet used %s, whose reads it cannot follow', (_, body) => {
    expect(classReadsMissing(component(body), () => sheet)).toHaveLength(1);
  });

  it('accepts classes the sheet defines, in any selector', () => {
    const reads = "styles.button; styles['primary']; styles.wide;";

    expect(classReadsMissing(component(reads), () => sheet)).toEqual([]);
  });
});

describe('the reader of a rule', () => {
  it('reads the top-level rule of a class, not one inside @media', () => {
    const css =
      '@media (width > 1px) { .primary { background: var(--colour-ink) } }\n' +
      '.primary { background: var(--colour-brand); }';

    expect(lastValueOf(ruleOf(css, 'primary'), ['background'])).toBe('var(--colour-brand)');
  });
});

describe('the components under apps/web/src', () => {
  it('include every component that imports a style sheet of its own', () => {
    const listed = componentsImportingSheets().map(({ path }) => relative(sourceRoot, path));

    expect(listed).toEqual(
      expect.arrayContaining([
        'ui/button.tsx',
        'ui/panel.tsx',
        'ui/page-heading.tsx',
        'ui/top-bar.tsx',
        'ui/navigation-rail.tsx',
        'layouts/public-layout.tsx',
        'layouts/signed-in-layout.tsx',
      ]),
    );
  });

  it('read only classes that their style sheets define', () => {
    for (const { path, source } of componentsImportingSheets()) {
      const sheetOf = (specifier: string) =>
        readFileSync(resolve(dirname(path), specifier), 'utf8');

      expect(classReadsMissing(source, sheetOf), relative(sourceRoot, path)).toEqual([]);
    }
  });

  it('give the top bar and the primary button the brand colour, and the secondary button the line colour', () => {
    const topBar = readFileSync(join(sourceRoot, 'ui', 'top-bar.module.css'), 'utf8');
    const button = readFileSync(join(sourceRoot, 'ui', 'button.module.css'), 'utf8');
    const background = ['background', 'background-color'];

    expect(lastValueOf(ruleOf(topBar, 'topBar'), background)).toBe('var(--colour-brand)');
    expect(lastValueOf(ruleOf(button, 'primary'), background)).toBe('var(--colour-brand)');
    expect(lastValueOf(ruleOf(button, 'secondary'), ['border', 'border-color'])).toMatch(
      /var\(--colour-line\)/,
    );
  });

  it('turn the rail into a bar and the layout into a column at the same width', () => {
    const widthOf = (file: string) =>
      [
        ...readFileSync(join(sourceRoot, file), 'utf8').matchAll(/@media \(max-width: (\d+px)\)/g),
      ].map(([, width]) => width);
    const rail = widthOf('ui/navigation-rail.module.css');
    const layout = widthOf('layouts/signed-in-layout.module.css');

    expect(rail).toHaveLength(1);
    expect(layout).toEqual(rail);
  });

  it('give the headings of the client’s workout card and training blocks the concept’s heading rule', () => {
    const sheetOf = (...path: string[]) =>
      readFileSync(join(sourceRoot, 'screens', ...path), 'utf8');
    const headings = {
      'today card': ruleOf(sheetOf('client-home', 'today-section.module.css'), 'title'),
      'training block': ruleOf(sheetOf('training', 'training-page.module.css'), 'blockHeading'),
    };

    for (const [heading, declarations] of Object.entries(headings)) {
      expect(lastValueOf(declarations, ['letter-spacing']), heading).toBe('-0.01em');
      expect(lastValueOf(declarations, ['text-wrap', 'text-wrap-style']), heading).toBe('balance');
    }
  });

  it('give the navigation rail its width from the token, on a white surface', () => {
    const rail = readFileSync(join(sourceRoot, 'ui', 'navigation-rail.module.css'), 'utf8');
    const declarations = ruleOf(rail, 'rail');

    expect(lastValueOf(declarations, ['width'])).toBe('var(--rail-width)');
    expect(lastValueOf(declarations, ['background', 'background-color'])).toBe(
      'var(--colour-surface)',
    );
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
      '--colour-brand-tint': 'rgb(221, 233, 234)',
      '--colour-brand-ink': 'rgb(12, 76, 82)',
      '--colour-ink-2': 'rgb(74, 83, 92)',
      '--colour-ink-3': 'rgb(100, 108, 117)',
      '--colour-surface-2': 'rgb(245, 246, 247)',
      '--colour-surface-3': 'rgb(233, 235, 238)',
      '--colour-good': 'rgb(6, 118, 71)',
      '--colour-good-soft': 'rgb(236, 253, 243)',
      '--colour-crit': 'rgb(180, 35, 24)',
      '--colour-crit-soft': 'rgb(254, 243, 242)',
      '--colour-brand-soft': 'rgb(238, 244, 244)',
      '--colour-warn': 'rgb(181, 71, 8)',
      '--colour-warn-soft': 'rgb(255, 248, 235)',
      '--colour-overlay': 'rgba(16, 24, 40, 0.32)',
      '--shadow-dialog': '0 12px 32px rgba(16, 24, 40, 0.1)',
      '--shadow-raised': '0 1px 2px rgba(16, 24, 40, 0.06)',
      '--font-family': '"Figtree", system-ui, sans-serif',
      '--font-size-body': '15px',
      '--line-height-body': '1.5',
      '--font-size-app-name': '18px',
      '--font-size-button': '13px',
      '--font-size-button-large': '15px',
      '--font-size-small': '14px',
      '--font-size-heading': '22px',
      '--font-size-panel-title': '16px',
      '--font-size-table-head': '12.5px',
      '--font-size-unit': '12px',
      '--font-size-entry': '16px',
      '--font-size-reading': '24px',
      '--line-height-heading': '1.25',
      '--font-weight-medium': '500',
      '--font-weight-strong': '600',
      '--font-weight-bold': '700',
      '--border-width': '1px',
      '--radius-button': '9px',
      '--radius-tool': '6px',
      '--radius-cell-field': '8px',
      '--radius-pill': '999px',
      '--radius-button-large': '12px',
      '--radius-field': '10px',
      '--radius-icon': '7px',
      '--radius-media': '12px',
      '--radius-card': '12px',
      '--radius-panel': '16px',
      '--panel-padding-block': '18px',
      '--panel-padding-inline': '20px',
      '--top-bar-height': '60px',
      '--rail-width': '84px',
      '--width-form': '37.5rem',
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
