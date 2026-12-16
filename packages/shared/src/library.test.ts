import { describe, expect, it } from 'vitest';
import type { z } from 'zod';
import {
  EXERCISE_INSTRUCTIONS_MAX_LENGTH,
  EXERCISE_NAME_MAX_LENGTH,
  EXERCISE_SEARCH_MAX_LENGTH,
  exerciseChangeRequestSchema,
  exerciseCreateRequestSchema,
  exerciseCreateResponseSchema,
  exerciseFilters,
  exerciseListQuerySchema,
  exerciseListResponseSchema,
  exerciseResponseSchema,
  measures,
  parseVideoAddress,
  playerAddress,
  VIDEO_ADDRESS_MAX_LENGTH,
  type VideoLink,
  videoLinkRequestSchema,
  videoLinkSchema,
  videoStates,
  videoUploadCheckRequestSchema,
  watchAddress,
} from './library.ts';

const youtubeId = 'aB3_-xY9zQ0';
const vimeoId = '76979871';
const vimeoKey = 'a1b2c3d4e5';
const exerciseId = '6f1c2f0e-58a5-4a6e-9c53-0f6f8f1d2a10';

const youtube = { site: 'youtube', ref: youtubeId };
const vimeo = { site: 'vimeo', ref: vimeoId };
const unlistedVimeo = { site: 'vimeo', ref: vimeoId, key: vimeoKey };

describe('measures', () => {
  it('are the three measures, and no other', () => {
    expect(measures).toEqual(['repetitions', 'weighted_repetitions', 'seconds']);
  });
});

describe('videoLinkSchema', () => {
  // The id rules: docs/references/video-embeds.md, "The id" (YouTube) and "The id is a number"
  // (Vimeo); the Vimeo key is the hash of an unlisted video's address there.
  it.each([
    ['a YouTube id of all its kinds of character', youtube],
    ['a YouTube id of letters only', { site: 'youtube', ref: 'dQwAwWgXcQz' }],
    ['a Vimeo id of one digit', { site: 'vimeo', ref: '7' }],
    ['a Vimeo id of 12 digits', { site: 'vimeo', ref: '123456789012' }],
    ['a Vimeo id with a key', unlistedVimeo],
    ['a Vimeo key of one character', { site: 'vimeo', ref: vimeoId, key: 'a' }],
    ['a Vimeo key of 32 characters', { site: 'vimeo', ref: vimeoId, key: 'a1'.repeat(16) }],
  ])('accepts %s', (_case, link) => {
    expect(videoLinkSchema.parse(link)).toEqual(link);
  });

  it.each([
    ['a YouTube id of 10 characters', { site: 'youtube', ref: youtubeId.slice(1) }],
    ['a YouTube id of 12 characters', { site: 'youtube', ref: `${youtubeId}a` }],
    ['a YouTube id with a dot', { site: 'youtube', ref: 'aB3_-xY9zQ.' }],
    ['a YouTube id with a slash', { site: 'youtube', ref: 'aB3_-xY9zQ/' }],
    ['a YouTube id with a space', { site: 'youtube', ref: 'aB3_-xY9zQ ' }],
    ['a YouTube id with a non-Latin letter', { site: 'youtube', ref: 'aB3_-xY9zQé' }],
    ['a YouTube id followed by a line break', { site: 'youtube', ref: `${youtubeId}\n` }],
    ['a YouTube link with a key', { site: 'youtube', ref: youtubeId, key: vimeoKey }],
    ['an empty Vimeo id', { site: 'vimeo', ref: '' }],
    ['a Vimeo id of 13 digits', { site: 'vimeo', ref: '1234567890123' }],
    ['a Vimeo id with a letter', { site: 'vimeo', ref: '7697987a' }],
    ['a Vimeo id that is a number, not a text', { site: 'vimeo', ref: 76979871 }],
    ['an empty Vimeo key', { site: 'vimeo', ref: vimeoId, key: '' }],
    ['a Vimeo key of 33 characters', { site: 'vimeo', ref: vimeoId, key: 'a'.repeat(33) }],
    ['a Vimeo key with a capital', { site: 'vimeo', ref: vimeoId, key: 'A1b2c3d4e5' }],
    ['a Vimeo key with a dash', { site: 'vimeo', ref: vimeoId, key: 'a1b2-c3d4' }],
    ['a Vimeo key with an ampersand', { site: 'vimeo', ref: vimeoId, key: 'a1&autoplay' }],
    ['another site', { site: 'dailymotion', ref: 'x7tgad0' }],
    ['no site', { ref: youtubeId }],
    ['no ref', { site: 'youtube' }],
    ['an extra field', { site: 'youtube', ref: youtubeId, start: '10' }],
    ['an address in place of a link', 'https://youtu.be/aB3_-xY9zQ0'],
  ])('refuses %s', (_case, link) => {
    expect(videoLinkSchema.safeParse(link).success).toBe(false);
  });
});

describe('parseVideoAddress', () => {
  // Every form below is one that docs/references/video-embeds.md lists as answered by the
  // site's oEmbed address, or the player's own address it names; the source is in each name.
  it.each([
    [
      'www.youtube.com/watch?v= (YouTube, address forms)',
      `https://www.youtube.com/watch?v=${youtubeId}`,
      youtube,
    ],
    [
      'youtube.com/watch?v= (YouTube, address forms)',
      `https://youtube.com/watch?v=${youtubeId}`,
      youtube,
    ],
    [
      'watch?v= among extra query values (YouTube, address forms)',
      `https://www.youtube.com/watch?list=PLx1&v=${youtubeId}&t=42s&index=2`,
      youtube,
    ],
    ['youtu.be/ (YouTube, address forms)', `https://youtu.be/${youtubeId}`, youtube],
    [
      'youtu.be/ with si and t (YouTube, address forms)',
      `https://youtu.be/${youtubeId}?si=Ab12Cd34Ef56Gh78&t=10`,
      youtube,
    ],
    ['/shorts/ (YouTube, address forms)', `https://www.youtube.com/shorts/${youtubeId}`, youtube],
    [
      '/live/ (YouTube, address forms)',
      `https://www.youtube.com/live/${youtubeId}?si=Ab12`,
      youtube,
    ],
    [
      "/embed/ (YouTube, the player's address)",
      `https://www.youtube.com/embed/${youtubeId}`,
      youtube,
    ],
    [
      'm.youtube.com with list= (YouTube, address forms)',
      `https://m.youtube.com/watch?v=${youtubeId}&list=PLx1`,
      youtube,
    ],
    [
      'music.youtube.com (YouTube, address forms)',
      `https://music.youtube.com/watch?v=${youtubeId}&feature=share`,
      youtube,
    ],
    [
      "the privacy-enhanced host (YouTube, the player's address)",
      `https://www.youtube-nocookie.com/embed/${youtubeId}?start=5`,
      youtube,
    ],
    [
      'an address with a fragment (YouTube, address forms)',
      `https://www.youtube.com/watch?v=${youtubeId}#t=30`,
      youtube,
    ],
    [
      'a capitalised scheme and host, as a phone keyboard types them (YouTube, address forms)',
      `Https://YouTu.be/${youtubeId}`,
      youtube,
    ],
    [
      'an address with white space around it (YouTube, address forms)',
      `  https://youtu.be/${youtubeId}\n`,
      youtube,
    ],
    ['vimeo.com/<id> (Vimeo, address forms)', `https://vimeo.com/${vimeoId}`, vimeo],
    ['www.vimeo.com/<id> (Vimeo, address forms)', `https://www.vimeo.com/${vimeoId}`, vimeo],
    [
      'vimeo.com/<id>/<key> (Vimeo, address forms: an unlisted video)',
      `https://vimeo.com/${vimeoId}/${vimeoKey}`,
      unlistedVimeo,
    ],
    [
      'vimeo.com/<id>/<key> with an extra query value (Vimeo, address forms)',
      `https://vimeo.com/${vimeoId}/${vimeoKey}?share=copy`,
      unlistedVimeo,
    ],
    [
      'vimeo.com/channels/<name>/<id> (Vimeo, address forms)',
      `https://vimeo.com/channels/staffpicks/${vimeoId}`,
      vimeo,
    ],
    [
      'player.vimeo.com/video/<id> (Vimeo, address forms)',
      `https://player.vimeo.com/video/${vimeoId}`,
      vimeo,
    ],
    [
      'player.vimeo.com/video/<id>?h= (Vimeo, address forms)',
      `https://player.vimeo.com/video/${vimeoId}?h=${vimeoKey}`,
      unlistedVimeo,
    ],
    [
      'player.vimeo.com/video/<id>?h= among extra query values (Vimeo, address forms)',
      `https://player.vimeo.com/video/${vimeoId}?badge=0&h=${vimeoKey}&autopause=0`,
      unlistedVimeo,
    ],
  ])('accepts %s', (_case, address, link) => {
    expect(parseVideoAddress(address)).toEqual(link);
  });

  it.each([
    // Another scheme than https.
    ['http', `http://www.youtube.com/watch?v=${youtubeId}`],
    ['javascript', `javascript://www.youtube.com/watch?v=${youtubeId}`],
    ['ftp', `ftp://vimeo.com/${vimeoId}`],
    ['no scheme', `www.youtube.com/watch?v=${youtubeId}`],
    ['a scheme-relative address', `//www.youtube.com/watch?v=${youtubeId}`],
    ['https without its two slashes', `https:www.youtube.com/watch?v=${youtubeId}`],
    ['https with three slashes', `https:///www.youtube.com/watch?v=${youtubeId}`],
    // Another host.
    ['another video site', 'https://www.dailymotion.com/video/x7tgad0'],
    ['another host with a watch path', `https://example.test/watch?v=${youtubeId}`],
    ['another host under youtube.com', `https://studio.youtube.com/video/${youtubeId}/edit`],
    ['another host under vimeo.com', `https://api.vimeo.com/videos/${vimeoId}`],
    ['a host with a trailing dot', `https://youtube.com./watch?v=${youtubeId}`],
    ['a host given by its address', `https://142.250.179.206/watch?v=${youtubeId}`],
    // A host that only contains one of the names.
    ['youtube.com as the start of a host', `https://youtube.com.example.test/watch?v=${youtubeId}`],
    ['youtube.com as the end of a host', `https://notyoutube.com/watch?v=${youtubeId}`],
    ['youtu.be as the start of a host', `https://youtu.be.example.test/${youtubeId}`],
    ['vimeo.com as the start of a host', `https://vimeo.com.example.test/${vimeoId}`],
    [
      'player.vimeo.com as the start of a host',
      `https://player.vimeo.com.example.test/video/${vimeoId}`,
    ],
    ['youtube.com in the path', `https://example.test/www.youtube.com/watch?v=${youtubeId}`],
    ['an address in the query', `https://example.test/?next=https://youtu.be/${youtubeId}`],
    ['a backslash after the host', `https://example.test\\@www.youtube.com/watch?v=${youtubeId}`],
    // A user name or a port.
    ['a user name', `https://someone@www.youtube.com/watch?v=${youtubeId}`],
    ['a user name and password', `https://someone:secret@youtu.be/${youtubeId}`],
    ['the host as a user name', `https://www.youtube.com@example.test/watch?v=${youtubeId}`],
    ['a port', `https://www.youtube.com:8443/watch?v=${youtubeId}`],
    ['the default port written out', `https://youtu.be:443/${youtubeId}`],
    ['an empty port', `https://vimeo.com:/${vimeoId}`],
    // A channel or playlist page.
    ['a YouTube channel by handle', 'https://www.youtube.com/@SomeChannel'],
    ['a YouTube channel by id', 'https://www.youtube.com/channel/UCabcdefghijklmnopqrstuv'],
    ['a YouTube channel by name', 'https://www.youtube.com/c/SomeChannel'],
    ['a YouTube playlist page', 'https://www.youtube.com/playlist?list=PLabcdefghijklmnop'],
    [
      'a YouTube watch page of a list only',
      'https://www.youtube.com/watch?list=PLabcdefghijklmnop',
    ],
    ['a YouTube playlist player', 'https://www.youtube-nocookie.com/embed/videoseries?list=PLx1'],
    ['a YouTube playlist player on www', 'https://www.youtube.com/embed/videoseries?list=PLx1'],
    ['a Vimeo channel page', 'https://vimeo.com/channels/staffpicks'],
    ['a Vimeo channel video without a channel name', `https://vimeo.com/channels//${vimeoId}`],
    ['a Vimeo video under another kind of page', `https://vimeo.com/groups/name/${vimeoId}`],
    ['a Vimeo showcase', `https://vimeo.com/showcase/${vimeoId}`],
    ['a Vimeo user page', 'https://vimeo.com/someone'],
    ["the site's front page", 'https://www.youtube.com/'],
    // An id of the wrong length or with other characters (video-embeds.md, the id rules).
    ['a YouTube id of 10 characters', `https://www.youtube.com/watch?v=${youtubeId.slice(1)}`],
    ['a YouTube id of 12 characters', `https://youtu.be/${youtubeId}a`],
    ['a YouTube id with a dot', 'https://www.youtube.com/shorts/aB3_-xY9zQ.'],
    ['a YouTube id with a quote', 'https://youtu.be/aB3_-xY9zQ"'],
    ['a YouTube id written with a percent sign', 'https://youtu.be/%61B3_-xY9zQ0'],
    ['an empty YouTube id', 'https://www.youtube.com/watch?v='],
    ['two YouTube ids', `https://www.youtube.com/watch?v=${youtubeId}&v=dQwAwWgXcQz`],
    ['a Vimeo id of 13 digits', 'https://vimeo.com/1234567890123'],
    ['a Vimeo id with a letter', 'https://player.vimeo.com/video/7697987a'],
    ['a Vimeo key with a capital', `https://vimeo.com/${vimeoId}/A1b2c3d4e5`],
    ['a Vimeo key of 33 characters', `https://vimeo.com/${vimeoId}/${'a'.repeat(33)}`],
    [
      'a Vimeo player key with other characters',
      `https://player.vimeo.com/video/${vimeoId}?h=a1%26b2`,
    ],
    ['an empty Vimeo player key', `https://player.vimeo.com/video/${vimeoId}?h=`],
    ['two Vimeo player keys', `https://player.vimeo.com/video/${vimeoId}?h=${vimeoKey}&h=b2`],
    // Paths that are not one of the forms.
    ['an extra path segment', `https://www.youtube.com/shorts/${youtubeId}/more`],
    ['a trailing slash', `https://youtu.be/${youtubeId}/`],
    ['an old player address', `https://www.youtube.com/v/${youtubeId}`],
    [
      'a watch page on the privacy-enhanced host',
      `https://www.youtube-nocookie.com/watch?v=${youtubeId}`,
    ],
    ['a Vimeo player address on vimeo.com', `https://vimeo.com/video/${vimeoId}`],
    ['a Vimeo page address on the player host', `https://player.vimeo.com/${vimeoId}`],
    [
      'another two-part path on the privacy-enhanced host',
      `https://www.youtube-nocookie.com/shorts/${youtubeId}`,
    ],
    [
      'another two-part path on the Vimeo player host',
      `https://player.vimeo.com/channels/${vimeoId}?h=${vimeoKey}`,
    ],
    ['the player address of a live stream', 'https://www.youtube.com/embed/live_stream'],
    [
      'a host written with a letter that only lower-cases to a listed one',
      `https://www.youtube-nocooKie.com/embed/${youtubeId}`,
    ],
    ['a path written with capitals', `https://www.youtube.com/Watch?v=${youtubeId}`],
    // Text that is not an address.
    ['empty text', ''],
    ['white space', '   '],
    ['words', 'the squat video from Tuesday'],
    ['a bare YouTube id', youtubeId],
    ['a host alone', 'youtube.com'],
    ['a space inside the address', `https://www.you tube.com/watch?v=${youtubeId}`],
  ])('refuses %s', (_case, address) => {
    expect(parseVideoAddress(address)).toBeNull();
  });

  it('returns a value the link schema accepts', () => {
    const link = parseVideoAddress(`https://vimeo.com/${vimeoId}/${vimeoKey}`);

    expect(videoLinkSchema.safeParse(link).success).toBe(true);
  });
});

describe('playerAddress', () => {
  it.each([
    ['a YouTube link', youtube, `https://www.youtube-nocookie.com/embed/${youtubeId}`],
    ['a Vimeo link', vimeo, `https://player.vimeo.com/video/${vimeoId}?dnt=1`],
    [
      'a Vimeo link with a key',
      unlistedVimeo,
      `https://player.vimeo.com/video/${vimeoId}?dnt=1&h=${vimeoKey}`,
    ],
  ])('builds the player address of %s', (_case, link, address) => {
    expect(playerAddress(link as VideoLink)).toBe(address);
  });

  it.each([
    ['a YouTube ref that leaves the path', { site: 'youtube', ref: '../../x?y=z' }],
    ['a YouTube ref that is markup', { site: 'youtube', ref: '"><script>' }],
    ['a YouTube ref that is an address', { site: 'youtube', ref: 'https://evil.test/' }],
    ['a YouTube link with a key', { site: 'youtube', ref: youtubeId, key: vimeoKey }],
    ['a Vimeo ref that is not a number', { site: 'vimeo', ref: '1/../../x' }],
    ['a Vimeo key that adds a value', { site: 'vimeo', ref: vimeoId, key: 'a1&autoplay=1' }],
    ['a link with an origin of its own', { ...youtube, origin: 'https://evil.test' }],
    ['another site', { site: 'evil', ref: youtubeId }],
    ['an address', 'https://evil.test/'],
    ['nothing', null],
  ])('throws for %s', (_case, forged) => {
    expect(() => playerAddress(forged as VideoLink)).toThrow();
  });
});

describe('watchAddress', () => {
  it.each([
    ['a YouTube link', youtube, `https://www.youtube.com/watch?v=${youtubeId}`],
    ['a Vimeo link', vimeo, `https://vimeo.com/${vimeoId}`],
    ['a Vimeo link with a key', unlistedVimeo, `https://vimeo.com/${vimeoId}/${vimeoKey}`],
  ])(
    'builds the watch address of %s, which parseVideoAddress reads back to the same link',
    (_case, link, address) => {
      const built = watchAddress(link as VideoLink);

      expect(built).toBe(address);
      expect(parseVideoAddress(built)).toEqual(link);
    },
  );
});

const name = 'Squat to box';
const fields = { name, measure: 'repetitions', instructions: 'Feet flat.\nKnees out.' };

describe('the request schemas', () => {
  // Each schema with a body of its documented shape and the bodies it must refuse.
  const cases: [string, z.ZodType, Record<string, unknown>, [string, unknown][]][] = [
    [
      'exerciseCreateRequestSchema',
      exerciseCreateRequestSchema,
      fields,
      [
        ['an extra field', { ...fields, creatorId: exerciseId }],
        ['an unknown measure', { ...fields, measure: 'kilograms' }],
        ['a video address that is not a text', { ...fields, videoAddress: 1 }],
        ['a copied exercise that is not a text', { ...fields, videoOf: 1 }],
        [
          'both a video address and a copied exercise',
          { ...fields, videoAddress: `https://youtu.be/${youtubeId}`, videoOf: exerciseId },
        ],
      ],
    ],
    [
      'exerciseChangeRequestSchema',
      exerciseChangeRequestSchema,
      fields,
      [
        ['an extra field', { ...fields, archived: true }],
        ['an unknown measure', { ...fields, measure: 'minutes' }],
        ['a video address', { ...fields, videoAddress: `https://youtu.be/${youtubeId}` }],
      ],
    ],
    [
      'videoLinkRequestSchema',
      videoLinkRequestSchema,
      { address: `https://youtu.be/${youtubeId}` },
      [
        ['an extra field', { address: `https://youtu.be/${youtubeId}`, site: 'youtube' }],
        ['an address that is not a text', { address: 1 }],
        ['an address that is a link', { address: youtube }],
      ],
    ],
    [
      'videoUploadCheckRequestSchema',
      videoUploadCheckRequestSchema,
      { bytes: 1, contentType: 'video/mp4' },
      [
        ['an extra field', { bytes: 1, contentType: 'video/mp4', name: 'squat.mp4' }],
        ['a size of nothing', { bytes: 0, contentType: 'video/mp4' }],
        ['a negative size', { bytes: -1, contentType: 'video/mp4' }],
        ['a size with a fraction', { bytes: 1.5, contentType: 'video/mp4' }],
        ['a size that is a text', { bytes: '1', contentType: 'video/mp4' }],
        ['a content type that is not a text', { bytes: 1, contentType: 1 }],
      ],
    ],
    [
      'exerciseListQuerySchema',
      exerciseListQuerySchema,
      { filter: 'all', search: 'squat' },
      [
        ['an extra value', { filter: 'all', search: 'squat', creator: exerciseId }],
        ['an unknown filter', { filter: 'deleted' }],
        ['a search that is not a text', { filter: 'all', search: ['squat'] }],
      ],
    ],
  ];

  describe.each(cases)('%s', (_name, schema, valid, invalid) => {
    it('accepts its documented shape', () => {
      expect(schema.parse(valid)).toEqual(valid);
    });

    it.each(invalid)('rejects a body with %s', (_case, body) => {
      expect(schema.safeParse(body).success).toBe(false);
    });

    it.each(Object.keys(valid).filter((key) => key !== 'search'))(
      'rejects a body without %s',
      (key) => {
        const { [key]: _left, ...rest } = valid;

        expect(schema.safeParse(rest).success).toBe(false);
      },
    );
  });

  it.each([
    ['a video address', { videoAddress: `https://youtu.be/${youtubeId}` }],
    ['a copied exercise', { videoOf: exerciseId }],
  ])('exerciseCreateRequestSchema accepts %s alone', (_case, video) => {
    expect(exerciseCreateRequestSchema.parse({ ...fields, ...video })).toEqual({
      ...fields,
      ...video,
    });
  });

  it.each(measures)('an exercise can be measured in %s', (measure) => {
    expect(exerciseCreateRequestSchema.safeParse({ ...fields, measure }).success).toBe(true);
  });

  it("a video size over the upload limit is the server's to refuse, not the schema's", () => {
    const body = { bytes: 524_288_001, contentType: 'application/octet-stream' };

    expect(videoUploadCheckRequestSchema.parse(body)).toEqual(body);
  });
});

describe('the limits in the exercise form', () => {
  const bodySchemas = [
    ['exerciseCreateRequestSchema', exerciseCreateRequestSchema],
    ['exerciseChangeRequestSchema', exerciseChangeRequestSchema],
  ] as const;

  it('are 100 characters for a name, 2,000 for instructions and 100 for a search', () => {
    expect([
      EXERCISE_NAME_MAX_LENGTH,
      EXERCISE_INSTRUCTIONS_MAX_LENGTH,
      EXERCISE_SEARCH_MAX_LENGTH,
    ]).toEqual([100, 2000, 100]);
  });

  describe.each(bodySchemas)('%s', (_name, schema) => {
    it.each([
      ['a name of one character', 'n'],
      ['a name of 100 characters', 'n'.repeat(100)],
    ])('accepts %s', (_case, value) => {
      expect(schema.safeParse({ ...fields, name: value }).success).toBe(true);
    });

    it.each([
      ['an empty name', ''],
      ['a name of 101 characters', 'n'.repeat(101)],
      ['a name of white space only', ' \t '],
      ['a name holding a null character', 'Squat\u0000'],
      ['a name holding half of a surrogate pair', 'Squat \uD83D'],
    ])('refuses %s', (_case, value) => {
      expect(schema.safeParse({ ...fields, name: value }).success).toBe(false);
    });

    it('keeps a name as it was typed', () => {
      expect(schema.parse({ ...fields, name: ' Squat 🏋 ' }).name).toBe(' Squat 🏋 ');
    });

    it.each([
      ['a null character', 'Feet flat.\u0000'],
      ['half of a surrogate pair', 'Feet flat. \uDC00'],
    ])('refuses instructions holding %s', (_case, instructions) => {
      expect(schema.safeParse({ ...fields, instructions }).success).toBe(false);
    });

    it('accepts instructions of 2,000 characters as they are', () => {
      const instructions = 'i'.repeat(2000);

      expect(schema.parse({ ...fields, instructions }).instructions).toBe(instructions);
    });

    it('refuses instructions of 2,001 characters', () => {
      expect(schema.safeParse({ ...fields, instructions: 'i'.repeat(2001) }).success).toBe(false);
    });

    it('keeps the line breaks and the spaces of instructions', () => {
      const instructions = '  Feet flat.\n\nKnees out.\n';

      expect(schema.parse({ ...fields, instructions }).instructions).toBe(instructions);
    });

    it.each([
      ['empty instructions', ''],
      ['instructions of white space only', ' \n\t '],
    ])('turns %s into none', (_case, instructions) => {
      const parsed = schema.parse({ ...fields, instructions });

      expect(parsed.instructions).toBeUndefined();
    });
  });

  it.each([
    ['an empty search', ''],
    ['a search of 100 characters', 's'.repeat(100)],
  ])('the list accepts %s', (_case, search) => {
    expect(exerciseListQuerySchema.parse({ filter: 'mine', search })).toEqual({
      filter: 'mine',
      search,
    });
  });

  it('the list refuses a search of 101 characters', () => {
    const query = { filter: 'mine', search: 's'.repeat(101) };

    expect(exerciseListQuerySchema.safeParse(query).success).toBe(false);
  });

  it.each([
    ['a null character', 'squat\u0000'],
    ['half of a surrogate pair', 'squat\uD83D'],
  ])('the list refuses a search holding %s', (_case, search) => {
    expect(exerciseListQuerySchema.safeParse({ filter: 'mine', search }).success).toBe(false);
  });

  describe('the lengths of the other texts a body carries', () => {
    const address = (length: number) => `https://vimeo.com/${'1'.repeat(length - 18)}`;
    const cases = [
      [
        'a video address when creating',
        (value: string) =>
          exerciseCreateRequestSchema.safeParse({ ...fields, videoAddress: value }),
        VIDEO_ADDRESS_MAX_LENGTH,
        address,
      ],
      [
        'a video link address',
        (value: string) => videoLinkRequestSchema.safeParse({ address: value }),
        VIDEO_ADDRESS_MAX_LENGTH,
        address,
      ],
      [
        'the exercise a copy starts from',
        (value: string) => exerciseCreateRequestSchema.safeParse({ ...fields, videoOf: value }),
        64,
        (length: number) => 'e'.repeat(length),
      ],
      [
        'the content type of an upload',
        (value: string) =>
          videoUploadCheckRequestSchema.safeParse({ bytes: 1, contentType: value }),
        255,
        (length: number) => `video/${'m'.repeat(length - 6)}`,
      ],
    ] as const;

    it('allow a video address of at most 2,048 characters', () => {
      expect(VIDEO_ADDRESS_MAX_LENGTH).toBe(2048);
    });

    it.each(cases)(
      '%s is accepted at its limit and refused one past it',
      (_case, parse, limit, text) => {
        expect(text(limit)).toHaveLength(limit);
        expect(parse(text(limit)).success).toBe(true);
        expect(parse(text(limit + 1)).success).toBe(false);
      },
    );
  });

  it.each(exerciseFilters)('the list can be asked for with the filter %s', (filter) => {
    expect(exerciseListQuerySchema.parse({ filter })).toEqual({ filter });
  });

  it('the filters are the four of the library', () => {
    expect(exerciseFilters).toEqual(['all', 'mine', 'favourites', 'archived']);
  });
});

const entry = {
  id: exerciseId,
  name,
  measure: 'seconds',
  creatorName: 'Sanne de Vries',
  video: 'none',
  favourite: false,
  archived: false,
};

const opened = {
  id: exerciseId,
  name,
  measure: 'weighted_repetitions',
  instructions: 'Feet flat.',
  creatorName: 'Sanne de Vries',
  createdAt: '2026-12-16T09:30:00.000Z',
  archived: false,
  favourite: true,
  canChange: true,
  video: null,
};

describe('the response schemas', () => {
  const cases: [string, z.ZodType, Record<string, unknown>, [string, unknown][]][] = [
    [
      'exerciseListResponseSchema',
      exerciseListResponseSchema,
      { exercises: [entry] },
      [
        ['an extra field', { exercises: [], total: 0 }],
        ['an entry with an extra field', { exercises: [{ ...entry, instructions: 'x' }] }],
        ['an entry with an unknown video mark', { exercises: [{ ...entry, video: 'file' }] }],
        ['an entry with a link as its video', { exercises: [{ ...entry, video: youtube }] }],
        ['an entry with an unknown measure', { exercises: [{ ...entry, measure: 'metres' }] }],
        ['an entry whose favourite mark is a text', { exercises: [{ ...entry, favourite: 'no' }] }],
      ],
    ],
    [
      'exerciseCreateResponseSchema',
      exerciseCreateResponseSchema,
      { id: exerciseId, videoCopied: false },
      [
        ['an extra field', { id: exerciseId, videoCopied: false, videoId: exerciseId }],
        ['a copy mark that is not a boolean', { id: exerciseId, videoCopied: 'no' }],
      ],
    ],
    [
      'exerciseResponseSchema',
      exerciseResponseSchema,
      opened,
      [
        ['an extra field', { ...opened, createdBy: exerciseId }],
        ['a time that is not one', { ...opened, createdAt: 'yesterday' }],
        ['an unknown measure', { ...opened, measure: 'metres' }],
        ['a video mark of a list', { ...opened, video: 'link' }],
        ['a link without its kind', { ...opened, video: youtube }],
        ['a link with an address', { ...opened, video: { kind: 'link', ...youtube, url: 'x' } }],
        [
          'a link with a ref the link schema refuses',
          { ...opened, video: { kind: 'link', site: 'youtube', ref: '"><script>' } },
        ],
        [
          'a YouTube link with a key',
          { ...opened, video: { kind: 'link', ...youtube, key: vimeoKey } },
        ],
        ['an upload in an unknown state', { ...opened, video: { kind: 'upload', state: 'gone' } }],
        ['an upload without a state', { ...opened, video: { kind: 'upload' } }],
        [
          'an upload with a file name',
          { ...opened, video: { kind: 'upload', state: 'ready', file: 'a.mp4' } },
        ],
      ],
    ],
  ];

  describe.each(cases)('%s', (_name, schema, valid, invalid) => {
    it('accepts its documented shape', () => {
      expect(schema.parse(valid)).toEqual(valid);
    });

    it.each(invalid)('rejects a body with %s', (_case, body) => {
      expect(schema.safeParse(body).success).toBe(false);
    });

    it.each(Object.keys(valid))('rejects a body without %s', (key) => {
      const { [key]: _left, ...rest } = valid;

      expect(schema.safeParse(rest).success).toBe(false);
    });
  });

  it('the list accepts no exercises', () => {
    expect(exerciseListResponseSchema.parse({ exercises: [] })).toEqual({ exercises: [] });
  });

  it.each(['none', 'link', 'upload'])('a list entry can have the video mark %s', (video) => {
    const body = { exercises: [{ ...entry, video }] };

    expect(exerciseListResponseSchema.parse(body)).toEqual(body);
  });

  it('an opened exercise may have no instructions', () => {
    const body = { ...opened, instructions: null };

    expect(exerciseResponseSchema.parse(body)).toEqual(body);
  });

  it.each<[string, unknown]>([
    ['no video', null],
    ['a YouTube link', { kind: 'link', ...youtube }],
    ['a Vimeo link', { kind: 'link', ...vimeo }],
    ['a Vimeo link with a key', { kind: 'link', ...unlistedVimeo }],
    ...videoStates.map((state): [string, unknown] => [
      `an upload ${state}`,
      { kind: 'upload', state },
    ]),
  ])('an opened exercise can have %s', (_case, video) => {
    const body = { ...opened, video };

    expect(exerciseResponseSchema.parse(body)).toEqual(body);
  });

  it('the states of an uploaded video are the three', () => {
    expect(videoStates).toEqual(['being_prepared', 'ready', 'failed']);
  });
});
