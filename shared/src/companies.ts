import { z } from 'zod';
import { NAME_RULES, nameSchema, userResponseSchema } from './accounts.ts';

/**
 * The id of the company that a page works in, on every request about a company. Each tab names its
 * own, so changing the company in one tab cannot move a form of another tab (D148). The server
 * checks the membership every time.
 */
export const COMPANY_ID_HEADER = 'X-Company-Id';

/** A person's role in the company. Roles in a team or project are something else (G4). */
export const COMPANY_ROLES = ['ceo', 'employee'] as const;

/** GET /api/company: the current company, and what the signed-in user is and may do in it. */
export const companyResponseSchema = z.object({
  id: z.uuid().meta({
    description: "The company's id. Send it in the header `X-Company-Id`.",
    example: '0197a3c9-e210-7d8b-8a4f-6b1c2d3e4f50',
  }),
  name: z.string().meta({ description: "The company's name.", example: 'Nasaq Software' }),
  role: z.enum(COMPANY_ROLES).meta({
    description: 'What the signed-in user is in this company: `ceo` or `employee`.',
    example: 'ceo',
  }),
  canInvite: z.boolean().meta({
    description:
      '`true`: the signed-in user can invite people and see the invitations. Always for a `ceo`, and for an `employee` with the permission.',
    example: true,
  }),
});

export type CompanyResponse = z.infer<typeof companyResponseSchema>;

/** POST /api/companies */
export const createCompanyRequestSchema = z.object({
  name: nameSchema.meta({
    description: `The company's name. ${NAME_RULES} Two companies can have the same name.`,
    example: 'Nasaq Software',
  }),
});

export type CreateCompanyRequest = z.infer<typeof createCompanyRequestSchema>;

/** The new company, and the user with it as the company to open. */
export const createCompanyResponseSchema = userResponseSchema.extend({
  company: companyResponseSchema,
});

export type CreateCompanyResponse = z.infer<typeof createCompanyResponseSchema>;
