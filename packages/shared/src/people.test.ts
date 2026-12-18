import { describe, expect, it } from 'vitest';
import type { z } from 'zod';
import {
  accountStates,
  activePractitionerListResponseSchema,
  clientCreateRequestSchema,
  clientCreateResponseSchema,
  clientInvitationResendResponseSchema,
  clientListResponseSchema,
  clientSummaryResponseSchema,
  invitationResendRequestSchema,
  practitionerInvitationResendResponseSchema,
  practitionerInviteRequestSchema,
  practitionerInviteResponseSchema,
  practitionerListResponseSchema,
  roleLabels,
  teamMemberAddRequestSchema,
  teamOverviewResponseSchema,
} from './people.ts';

const clientId = '6f1c2f0e-58a5-4a6e-9c53-0f6f8f1d2a10';
const practitionerId = '0b9d2f53-7a4c-4d36-8a1e-6a0e6b3f4c21';
const member = { id: practitionerId, name: 'Sanne de Vries', roleLabel: 'physio', active: true };
// A client list entry's overview: one open item, one signal, a running trajectory and a next.
const rowOverview = {
  openItems: 1,
  signals: [{ kind: 'morePain' }],
  trajectory: { state: 'running', startDate: '2026-12-07', week: { number: 3, of: 13 } },
  next: { startDate: '2027-03-01' },
};

// Each schema with a body of its documented shape and the bodies it must refuse.
const cases: [string, z.ZodType, Record<string, unknown>, [string, unknown][]][] = [
  [
    'clientCreateRequestSchema',
    clientCreateRequestSchema,
    { name: 'Kim Proef', email: 'kim@example.test', language: 'nl' },
    [
      [
        'an extra field',
        { name: 'Kim Proef', email: 'kim@example.test', language: 'nl', roleLabel: 'physio' },
      ],
      ['a name that is not a text', { name: 1, email: 'kim@example.test', language: 'nl' }],
      ['an email that is not a text', { name: 'Kim Proef', email: 1, language: 'nl' }],
      ['an unknown language', { name: 'Kim Proef', email: 'kim@example.test', language: 'fr' }],
    ],
  ],
  [
    'clientCreateResponseSchema',
    clientCreateResponseSchema,
    { id: clientId, emailSent: true },
    [
      ['an extra field', { id: clientId, emailSent: true, token: 'abc' }],
      ['an id that is not a text', { id: 1, emailSent: true }],
      ['an email mark that is not a boolean', { id: clientId, emailSent: 'yes' }],
    ],
  ],
  [
    'clientListResponseSchema',
    clientListResponseSchema,
    { clients: [{ id: clientId, name: 'Kim Proef', state: 'active', overview: rowOverview }] },
    [
      ['an extra field', { clients: [], total: 0 }],
      [
        'an entry with an extra field',
        {
          clients: [
            {
              id: clientId,
              name: 'Kim Proef',
              state: 'active',
              overview: rowOverview,
              email: 'kim@example.test',
            },
          ],
        },
      ],
      [
        'an entry with an unknown state',
        { clients: [{ id: clientId, name: 'Kim', state: 'gone', overview: rowOverview }] },
      ],
      [
        'an entry without a state',
        { clients: [{ id: clientId, name: 'Kim Proef', overview: rowOverview }] },
      ],
      [
        'an entry whose name is not a text',
        { clients: [{ id: clientId, name: 1, state: 'active', overview: rowOverview }] },
      ],
      [
        'an entry without an overview',
        { clients: [{ id: clientId, name: 'Kim Proef', state: 'active' }] },
      ],
      [
        'an entry whose overview has an extra field',
        {
          clients: [
            {
              id: clientId,
              name: 'Kim Proef',
              state: 'active',
              overview: { ...rowOverview, note: 'Knie zeurt' },
            },
          ],
        },
      ],
      [
        'an entry whose overview has a negative count of open items',
        {
          clients: [
            {
              id: clientId,
              name: 'Kim Proef',
              state: 'active',
              overview: { ...rowOverview, openItems: -1 },
            },
          ],
        },
      ],
      ['clients that are not a list', { clients: { id: clientId } }],
    ],
  ],
  [
    'clientSummaryResponseSchema',
    clientSummaryResponseSchema,
    { name: 'Kim Proef', state: 'invited', team: [member] },
    [
      ['an extra field', { name: 'Kim Proef', state: 'invited', team: [], notes: [] }],
      [
        'a team entry with an extra field',
        { name: 'Kim Proef', state: 'invited', team: [{ ...member, membershipId: clientId }] },
      ],
      [
        'a team entry with an unknown role label',
        { name: 'Kim Proef', state: 'invited', team: [{ ...member, roleLabel: 'surgeon' }] },
      ],
      [
        'a team entry whose active mark is not a boolean',
        { name: 'Kim Proef', state: 'invited', team: [{ ...member, active: 'yes' }] },
      ],
      [
        'a team entry without an active mark',
        {
          name: 'Kim Proef',
          state: 'invited',
          team: [{ id: practitionerId, name: 'Sanne', roleLabel: 'physio' }],
        },
      ],
      ['an unknown state', { name: 'Kim Proef', state: 'gone', team: [] }],
    ],
  ],
  [
    'clientInvitationResendResponseSchema',
    clientInvitationResendResponseSchema,
    { emailSent: false },
    [
      ['an extra field', { emailSent: false, id: clientId }],
      ['an email mark that is not a boolean', { emailSent: 0 }],
    ],
  ],
  [
    'teamMemberAddRequestSchema',
    teamMemberAddRequestSchema,
    { practitionerId },
    [
      ['an extra field', { practitionerId, clientId }],
      ['a practitioner id that is not a text', { practitionerId: 7 }],
    ],
  ],
  [
    'activePractitionerListResponseSchema',
    activePractitionerListResponseSchema,
    {
      practitioners: [
        { id: practitionerId, name: 'Sanne de Vries', roleLabel: 'strength_trainer' },
      ],
    },
    [
      ['an extra field', { practitioners: [], total: 0 }],
      [
        'an entry with an extra field',
        {
          practitioners: [
            { id: practitionerId, name: 'Sanne', roleLabel: 'physio', email: 'sanne@example.test' },
          ],
        },
      ],
      [
        'an entry with an unknown role label',
        { practitioners: [{ id: practitionerId, name: 'Sanne', roleLabel: 'surgeon' }] },
      ],
      ['an entry without a role label', { practitioners: [{ id: practitionerId, name: 'Sanne' }] }],
    ],
  ],
  [
    'practitionerListResponseSchema',
    practitionerListResponseSchema,
    {
      practitioners: [
        {
          id: practitionerId,
          name: 'Sanne de Vries',
          roleLabel: 'technique_analyst',
          email: 'sanne@example.test',
          state: 'deactivated',
          isOwner: false,
        },
      ],
    },
    [
      ['an extra field', { practitioners: [], owner: practitionerId }],
      [
        'an entry with an extra field',
        {
          practitioners: [
            {
              id: practitionerId,
              name: 'Sanne',
              roleLabel: 'physio',
              email: 'sanne@example.test',
              state: 'active',
              isOwner: true,
              language: 'nl',
            },
          ],
        },
      ],
      [
        'an entry whose owner mark is not a boolean',
        {
          practitioners: [
            {
              id: practitionerId,
              name: 'Sanne',
              roleLabel: 'physio',
              email: 'sanne@example.test',
              state: 'active',
              isOwner: 'no',
            },
          ],
        },
      ],
      [
        'an entry without an email',
        {
          practitioners: [
            {
              id: practitionerId,
              name: 'Sanne',
              roleLabel: 'physio',
              state: 'active',
              isOwner: false,
            },
          ],
        },
      ],
    ],
  ],
  [
    'practitionerInviteRequestSchema',
    practitionerInviteRequestSchema,
    { name: 'Sanne de Vries', email: 'sanne@example.test', roleLabel: 'physio', language: 'en' },
    [
      [
        'an extra field',
        {
          name: 'Sanne',
          email: 'sanne@example.test',
          roleLabel: 'physio',
          language: 'en',
          isOwner: true,
        },
      ],
      [
        'an unknown role label',
        { name: 'Sanne', email: 'sanne@example.test', roleLabel: 'surgeon', language: 'en' },
      ],
      [
        'a role label that is not a text',
        { name: 'Sanne', email: 'sanne@example.test', roleLabel: 1, language: 'en' },
      ],
      [
        'an email that is not a text',
        { name: 'Sanne', email: ['sanne@example.test'], roleLabel: 'physio', language: 'en' },
      ],
    ],
  ],
  [
    'practitionerInviteResponseSchema',
    practitionerInviteResponseSchema,
    { id: practitionerId, emailSent: false },
    [
      ['an extra field', { id: practitionerId, emailSent: false, token: 'abc' }],
      ['an email mark that is not a boolean', { id: practitionerId, emailSent: null }],
    ],
  ],
  [
    'practitionerInvitationResendResponseSchema',
    practitionerInvitationResendResponseSchema,
    { emailSent: true },
    [
      ['an extra field', { emailSent: true, token: 'abc' }],
      ['an email mark that is not a boolean', { emailSent: 'true' }],
    ],
  ],
  [
    'teamOverviewResponseSchema',
    teamOverviewResponseSchema,
    { clients: [{ id: clientId, name: 'Kim Proef', team: [member], noActiveMember: false }] },
    [
      ['an extra field', { clients: [], practitioners: [] }],
      [
        'a client entry with an extra field',
        {
          clients: [{ id: clientId, name: 'Kim', team: [], noActiveMember: true, state: 'active' }],
        },
      ],
      [
        'a team entry with an extra field',
        {
          clients: [
            {
              id: clientId,
              name: 'Kim',
              team: [{ ...member, email: 'sanne@example.test' }],
              noActiveMember: false,
            },
          ],
        },
      ],
      [
        'a client entry whose mark is not a boolean',
        { clients: [{ id: clientId, name: 'Kim', team: [], noActiveMember: 1 }] },
      ],
      ['a client entry without the mark', { clients: [{ id: clientId, name: 'Kim', team: [] }] }],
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

  it.each(Object.keys(valid))('rejects a body whose %s is an object', (key) => {
    expect(schema.safeParse({ ...valid, [key]: {} }).success).toBe(false);
  });
});

describe('invitationResendRequestSchema', () => {
  it.each([
    ['no corrected address', {}],
    ['a corrected address', { correctedEmail: 'kim.proef@example.test' }],
  ])('accepts a body with %s', (_case, body) => {
    expect(invitationResendRequestSchema.parse(body)).toEqual(body);
  });

  it.each([
    ['an extra field', { correctedEmail: 'kim@example.test', email: 'kim@example.test' }],
    ['a corrected address that is not a text', { correctedEmail: 1 }],
    ['a corrected address that is an object', { correctedEmail: {} }],
    ['a corrected address that is null', { correctedEmail: null }],
  ])('rejects a body with %s', (_case, body) => {
    expect(invitationResendRequestSchema.safeParse(body).success).toBe(false);
  });
});

describe('the lists of the answers', () => {
  it.each([
    ['clientListResponseSchema', clientListResponseSchema, { clients: [] }],
    [
      'activePractitionerListResponseSchema',
      activePractitionerListResponseSchema,
      { practitioners: [] },
    ],
    ['practitionerListResponseSchema', practitionerListResponseSchema, { practitioners: [] }],
    ['teamOverviewResponseSchema', teamOverviewResponseSchema, { clients: [] }],
    [
      'clientSummaryResponseSchema',
      clientSummaryResponseSchema,
      { name: 'Kim Proef', state: 'active', team: [] },
    ],
  ] as const)('%s accepts an empty list', (_name, schema, body) => {
    expect(schema.parse(body)).toEqual(body);
  });
});

describe('roleLabels', () => {
  it('are the three role labels, and no other', () => {
    expect(roleLabels).toEqual(['physio', 'strength_trainer', 'technique_analyst']);
  });

  it.each(roleLabels)('a practitioner can be invited as %s', (roleLabel) => {
    const body = { name: 'Sanne', email: 'sanne@example.test', roleLabel, language: 'nl' };

    expect(practitionerInviteRequestSchema.safeParse(body).success).toBe(true);
  });

  it.each(['owner', 'client', 'practitioner', 'Physio', ''])(
    'a practitioner cannot be invited as %j',
    (roleLabel) => {
      const body = { name: 'Sanne', email: 'sanne@example.test', roleLabel, language: 'nl' };

      expect(practitionerInviteRequestSchema.safeParse(body).success).toBe(false);
    },
  );
});

describe('accountStates', () => {
  it('are the four states an account can be in', () => {
    expect(accountStates).toEqual(['invited', 'active', 'withdrawn', 'deactivated']);
  });

  it.each(accountStates)('a client entry can be %s', (state) => {
    const body = { clients: [{ id: clientId, name: 'Kim Proef', state, overview: rowOverview }] };

    expect(clientListResponseSchema.safeParse(body).success).toBe(true);
  });
});

describe('the limits on a name and an address', () => {
  // They are the invitation service's to judge; the schemas pass any text on to it.
  it.each([
    ['clientCreateRequestSchema', clientCreateRequestSchema, { language: 'nl' }],
    [
      'practitionerInviteRequestSchema',
      practitionerInviteRequestSchema,
      { roleLabel: 'physio', language: 'nl' },
    ],
  ] as const)('%s passes on a long name and a long address as they are', (_name, schema, rest) => {
    const body = { name: 'n'.repeat(101), email: `${'a'.repeat(250)}@example.test`, ...rest };

    expect(schema.parse(body)).toEqual(body);
  });

  it('invitationResendRequestSchema passes on a long corrected address as it is', () => {
    const body = { correctedEmail: `${'a'.repeat(250)}@example.test` };

    expect(invitationResendRequestSchema.parse(body)).toEqual(body);
  });
});
