export type InvitationLimits = {
  /** One person, in all their companies together. */
  perPerson: number;
  perCompany: number;
  /** One invited address, from all companies together. */
  perAddress: number;
};

export const INVITATION_WINDOW_MS = 24 * 60 * 60_000;

/** In the last 24 hours, all at once (D167). Renewed and resent invitations count too. */
export const INVITATION_LIMITS: InvitationLimits = {
  perPerson: 30,
  perCompany: 100,
  perAddress: 5,
};
