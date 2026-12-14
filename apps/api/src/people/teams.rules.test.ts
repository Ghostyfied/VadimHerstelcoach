import { describe, expect, it } from 'vitest';
import { canRemove } from './teams.rules.ts';

const bo = { practitionerId: '7a1c2c4e-0b0e-4c35-9a53-1f2d3e4c5b60', active: true };
const cor = { practitionerId: '0f6b9d0a-63a4-4b2d-8f0e-2c3a4b5c6d7e', active: true };
const dirk = { practitionerId: 'c3d4e5f6-a7b8-4c9d-8e0f-1a2b3c4d5e6f', active: false };
const outsider = '9e8d7c6b-5a49-4382-a716-0f1e2d3c4b5a';

describe('canRemove', () => {
  it.each([
    { what: 'one of two active members', team: [bo, cor], id: cor.practitionerId, answer: 'ok' },
    {
      what: 'oneself, while another member is active',
      team: [bo, cor],
      id: bo.practitionerId,
      answer: 'ok',
    },
    {
      what: 'a deactivated member, while an active one remains',
      team: [bo, dirk],
      id: dirk.practitionerId,
      answer: 'ok',
    },
    {
      what: 'an active member of three, one of them deactivated',
      team: [bo, cor, dirk],
      id: cor.practitionerId,
      answer: 'ok',
    },
    {
      what: 'a practitioner who is not a member',
      team: [bo, cor],
      id: outsider,
      answer: 'not_member',
    },
    { what: 'anyone from a team with no member', team: [], id: outsider, answer: 'not_member' },
    {
      what: 'the only active member, the only member',
      team: [bo],
      id: bo.practitionerId,
      answer: 'last_active',
    },
    {
      what: 'the active member when the other member is deactivated',
      team: [bo, dirk],
      id: bo.practitionerId,
      answer: 'last_active',
    },
    {
      what: 'the deactivated member of a team with no active one',
      team: [dirk],
      id: dirk.practitionerId,
      answer: 'last_active',
    },
  ] as const)('answers removing $what with $answer', ({ team, id, answer }) => {
    expect(canRemove(team, id)).toBe(answer);
  });
});
