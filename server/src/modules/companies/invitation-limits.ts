import type { IpLimit } from '../../middleware/ip-limit.ts';

export type InvitationLimits = {
  /** One person, in all their companies together. */
  perPerson: number;
  perCompany: number;
  /** One invited address, from all companies together. */
  perAddress: number;
  /** Links that open nothing. A link that is known does not count, whatever its state (D170). */
  unknownLinksPerIp: IpLimit;
};

export const INVITATION_WINDOW_MS = 24 * 60 * 60_000;

/** The first three in the last 24 hours, all at once (D167). Renewed and resent ones count too. */
export const INVITATION_LIMITS: InvitationLimits = {
  perPerson: 30,
  perCompany: 100,
  perAddress: 5,
  unknownLinksPerIp: { max: 30, windowMs: 60 * 60_000 },
};
