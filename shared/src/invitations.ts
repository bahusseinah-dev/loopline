import { z } from 'zod';
import { emailSchema } from './accounts.ts';
import { COMPANY_ROLES } from './companies.ts';

export const INVITATION_MESSAGE_MAX_LENGTH = 1_000;

const roleSchema = z.enum(COMPANY_ROLES);

/** POST /api/invitations */
export const createInvitationRequestSchema = z.object({
  email: emailSchema.meta({
    description:
      'The email of the person to invite. Only an account with this email can accept, in any letter case.',
    example: 'omar@example.com',
  }),
  role: roleSchema.meta({
    description:
      'What the person becomes in the company: `ceo` or `employee`. Only a `ceo` can invite a `ceo`.',
    example: 'employee',
  }),
  teamId: z.uuid().optional().meta({
    description:
      'The team that the person joins as a developer when they accept. Leave it out for no team. A `ceo` can choose every active team, and somebody else only a team where they are the Scrum Master.',
    example: '0197a3d4-1c2b-7e3f-9a4b-5c6d7e8f9012',
  }),
  message: z
    .string()
    // Browsers and Windows end a line in different ways.
    .overwrite((text) => text.replaceAll(/\r\n?/g, '\n'))
    .trim()
    .max(INVITATION_MESSAGE_MAX_LENGTH)
    // Several lines, but no other control character. PostgreSQL also refuses number 0.
    .regex(/^[\n\t\P{Cc}]*$/u)
    .optional()
    .meta({
      description: `A personal message, shown in the email exactly as written. Up to ${String(INVITATION_MESSAGE_MAX_LENGTH)} characters, line breaks allowed. An empty one is the same as none.`,
      example: 'Hi Omar, we would love to have you on the platform team.',
    }),
});

export type CreateInvitationRequest = z.infer<typeof createInvitationRequestSchema>;

/** Never holds the token, and never says whether the email has an account. */
export const invitationResponseSchema = z.object({
  id: z.uuid().meta({
    description: "The invitation's id.",
    example: '0197a3d5-7a8b-7c9d-8e0f-1a2b3c4d5e6f',
  }),
  email: z.string().meta({ description: 'The invited email.', example: 'omar@example.com' }),
  role: roleSchema.meta({
    description: 'What the person becomes: `ceo` or `employee`.',
    example: 'employee',
  }),
  teamId: z.uuid().nullable().meta({
    description: 'The team that the person joins, or `null`.',
    example: '0197a3d4-1c2b-7e3f-9a4b-5c6d7e8f9012',
  }),
  expiresAt: z.iso.datetime().meta({
    description: 'Until when the link in the email works, in UTC.',
    example: '2027-01-07T09:30:00.000Z',
  }),
});

export type InvitationResponse = z.infer<typeof invitationResponseSchema>;
