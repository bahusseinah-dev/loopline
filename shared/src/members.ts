import { z } from 'zod';
import { SPECIALTIES, specialtySchema } from './accounts.ts';
import { COMPANY_ROLES } from './companies.ts';

const personFields = {
  id: z.uuid().meta({
    description:
      "The id of the membership, and not of the person's account. Somebody who leaves and comes back gets a new one.",
    example: '0197a3da-3c4d-7e5f-8a6b-7c8d9e0f1a2b',
  }),
  name: z.string().meta({ description: "The person's name.", example: 'Omar Haddad' }),
  email: z.string().meta({
    description: "The person's email. Every member of the company sees it (D160).",
    example: 'omar@example.com',
  }),
};

/** Somebody who is in the company now. */
export const memberSchema = z.object({
  ...personFields,
  role: z.enum(COMPANY_ROLES).meta({
    description: 'What the person is in the company: `ceo` or `employee`.',
    example: 'employee',
  }),
  specialties: z.array(specialtySchema).meta({
    description: `Always in the order ${SPECIALTIES.map((one) => `\`${one}\``).join(', ')}. An empty list with \`profileCompleted: true\` means that the person does not code.`,
    example: ['frontend', 'backend'],
  }),
  profileCompleted: z.boolean().meta({
    description: '`false`: the person did not save a profile yet, so nobody asked for specialties.',
    example: true,
  }),
  hasInvitePermission: z.boolean().meta({
    description:
      '`true`: an employee whom a `ceo` allowed to invite people. Always `false` for a `ceo`, who can invite without it.',
    example: false,
  }),
  isYou: z.boolean().meta({ description: '`true`: the signed-in person.', example: false }),
});

export type Member = z.infer<typeof memberSchema>;

/** Somebody who was in the company, and is not in it now. */
export const formerMemberSchema = z.object({
  ...personFields,
  role: z.enum(COMPANY_ROLES).meta({
    description: 'What the person was when the membership ended: `ceo` or `employee`.',
    example: 'employee',
  }),
  endedAt: z.iso.datetime().meta({
    description: 'When the membership ended, in UTC.',
    example: '2026-11-12T14:05:00.000Z',
  }),
});

export type FormerMember = z.infer<typeof formerMemberSchema>;

/** GET /api/members */
export const membersResponseSchema = z.object({
  active: z.array(memberSchema).meta({
    description:
      'Everybody who is in the company now, the first who joined first. Never empty: the signed-in person is in it.',
    example: [],
  }),
  former: z.array(formerMemberSchema).meta({
    description:
      'Everybody who left and did not come back, the last who left first. One entry per person, with their latest membership. Empty for nobody.',
    example: [],
  }),
});

export type MembersResponse = z.infer<typeof membersResponseSchema>;

/** POST /api/members/:id/allow-inviting and /stop-inviting. Strict: no other answer is a success. */
export const changeMemberResponseSchema = z.strictObject({});

export type ChangeMemberResponse = z.infer<typeof changeMemberResponseSchema>;
