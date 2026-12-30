import { z } from 'zod';
import { nameSchema, userResponseSchema } from './accounts.ts';

/**
 * The id of the company that a page works in, on every request about a company. Each tab names its
 * own, so changing the company in one tab cannot move a form of another tab (D148). The server
 * checks the membership every time.
 */
export const COMPANY_ID_HEADER = 'X-Company-Id';

/** A person's role in the company. Roles in a team or project are something else (G4). */
export const COMPANY_ROLES = ['ceo', 'employee'] as const;

/** GET /api/company: the current company, and the role of the signed-in user in it. */
export const companyResponseSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  role: z.enum(COMPANY_ROLES),
});

export type CompanyResponse = z.infer<typeof companyResponseSchema>;

/** POST /api/companies */
export const createCompanyRequestSchema = z.object({ name: nameSchema });

export type CreateCompanyRequest = z.infer<typeof createCompanyRequestSchema>;

/** The new company, and the user with it as the company to open. */
export const createCompanyResponseSchema = userResponseSchema.extend({
  company: companyResponseSchema,
});

export type CreateCompanyResponse = z.infer<typeof createCompanyResponseSchema>;
