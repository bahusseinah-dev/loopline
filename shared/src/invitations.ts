import { z } from 'zod';
import { emailSchema } from './accounts.ts';
import { COMPANY_ROLES, createCompanyResponseSchema } from './companies.ts';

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

/** `expired` is not saved: the server works it out from the date. */
export const INVITATION_STATUSES = [
  'pending',
  'expired',
  'accepted',
  'declined',
  'cancelled',
] as const;

/** One row of the list for the people who invite. */
export const sentInvitationSchema = z.object({
  id: z.uuid().meta({
    description: "The invitation's id. Cancelling and sending again need it.",
    example: '0197a3d5-7a8b-7c9d-8e0f-1a2b3c4d5e6f',
  }),
  email: z.string().meta({ description: 'The invited email.', example: 'omar@example.com' }),
  role: roleSchema.meta({
    description: 'What the person becomes in the company: `ceo` or `employee`.',
    example: 'employee',
  }),
  teamName: z.string().nullable().meta({
    description:
      'The team in the invitation, or `null`. Also when the team was archived since: the person then joins without it.',
    example: 'Platform team',
  }),
  inviterName: z
    .string()
    .meta({ description: 'The person who sent the invitation.', example: 'Sara Ali' }),
  status: z.enum(INVITATION_STATUSES).meta({
    description:
      '`pending`: waiting for an answer. `expired`: nobody answered in time. `accepted`, `declined` or `cancelled`: it is over. Only the first two can be cancelled or sent again.',
    example: 'pending',
  }),
  expiresAt: z.iso.datetime().meta({
    description: 'Until when the link in the email works, in UTC.',
    example: '2027-01-07T09:30:00.000Z',
  }),
  endedAt: z.iso.datetime().nullable().meta({
    description:
      'When it was accepted, declined or cancelled, in UTC. `null` for `pending` and `expired`.',
    example: null,
  }),
});

export type SentInvitation = z.infer<typeof sentInvitationSchema>;

/** GET /api/invitations */
export const sentInvitationsResponseSchema = z.object({
  invitations: z.array(sentInvitationSchema).meta({
    description:
      'First those that wait for an answer or expired, then those that are over. In each part the newest first. Empty for none.',
    example: [],
  }),
});

export type SentInvitationsResponse = z.infer<typeof sentInvitationsResponseSchema>;

/** Strict, so no other answer is taken for a cancel that worked. */
export const cancelInvitationResponseSchema = z.strictObject({});

export type CancelInvitationResponse = z.infer<typeof cancelInvitationResponseSchema>;

/**
 * POST /api/received-invitations/open. No rule for the shape of the token: a link that was cut in
 * half is a link that does not work, not a wrong field.
 */
export const openInvitationRequestSchema = z.object({
  token: z.string().max(200).meta({
    description:
      'The part of the link in the email after `#`. Send it only here, and never in an address: addresses are written into logs.',
    example: 'q3Zr0T7mJk5uYV1xWc8nB4sLhD2aFgE6iOpKtR9eUwM',
  }),
});

export type OpenInvitationRequest = z.infer<typeof openInvitationRequestSchema>;

/** What the invited person sees. `companyId` is not in it: they are not in the company yet. */
export const receivedInvitationSchema = z.object({
  id: z.uuid().meta({
    description: "The invitation's id. Accept and decline need it.",
    example: '0197a3d5-7a8b-7c9d-8e0f-1a2b3c4d5e6f',
  }),
  companyName: z
    .string()
    .meta({ description: 'The company that invites.', example: 'Nasaq Software' }),
  inviterName: z
    .string()
    .meta({ description: 'The person who sent the invitation.', example: 'Sara Ali' }),
  message: z.string().nullable().meta({
    description: 'The personal message, exactly as written, with its line breaks. `null` for none.',
    example: 'Hi Omar, we would love to have you on the platform team.',
  }),
  role: roleSchema.meta({
    description: 'What the person becomes in the company: `ceo` or `employee`.',
    example: 'employee',
  }),
  teamName: z.string().nullable().meta({
    description:
      'The team that the person joins as a developer. `null` for none, also when the team was archived since.',
    example: 'Platform team',
  }),
  expiresAt: z.iso.datetime().meta({
    description: 'Until when the invitation can be answered, in UTC.',
    example: '2027-01-07T09:30:00.000Z',
  }),
});

export type ReceivedInvitation = z.infer<typeof receivedInvitationSchema>;

/** Somebody without a session has only the link, so they see only what the two forms need (D164). */
export const openInvitationResponseSchema = z.discriminatedUnion('status', [
  z.strictObject({
    status: z.literal('sign_in_first').meta({
      description: '`sign_in_first`: nobody is signed in.',
      example: 'sign_in_first',
    }),
    companyName: z
      .string()
      .meta({ description: 'The company that invites.', example: 'Nasaq Software' }),
    email: z.string().meta({
      description: 'The invited email. Only an account with it can accept.',
      example: 'omar@example.com',
    }),
    hasAccount: z.boolean().meta({
      description:
        '`true`: the email has an account, so open the sign-in screen. `false`: open the sign-up screen.',
      example: false,
    }),
  }),
  z.strictObject({
    status: z.literal('ready').meta({
      description: '`ready`: the signed-in person can answer now.',
      example: 'ready',
    }),
    invitation: receivedInvitationSchema,
  }),
]);

export type OpenInvitationResponse = z.infer<typeof openInvitationResponseSchema>;

/** GET /api/received-invitations */
export const receivedInvitationsResponseSchema = z.object({
  invitations: z.array(receivedInvitationSchema).meta({
    description:
      'Every invitation to the email of this person that can be answered now, the newest first. Empty for none.',
    example: [],
  }),
});

export type ReceivedInvitationsResponse = z.infer<typeof receivedInvitationsResponseSchema>;

/** The company that the person is in now, and the person with it as the company to open. */
export const acceptInvitationResponseSchema = createCompanyResponseSchema;

export type AcceptInvitationResponse = z.infer<typeof acceptInvitationResponseSchema>;

/** Strict, so no other answer is taken for a decline that worked. */
export const declineInvitationResponseSchema = z.strictObject({});

export type DeclineInvitationResponse = z.infer<typeof declineInvitationResponseSchema>;
