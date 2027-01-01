import type {
  CompanyResponse,
  FormerMember,
  InvitationResponse,
  Member,
  ReceivedInvitation,
  SentInvitation,
  UserResponse,
} from '@loopline/shared';

// The same person and the same company on the whole page, so a reader can follow them.

/** Right after signing up. */
export const NEW_USER = {
  id: '0197a3c2-5b7e-7c41-9d02-3f6a8e1b4c55',
  name: 'Sara Ali',
  email: 'sara@example.com',
  locale: 'en',
  profileCompleted: false,
  companyId: null,
} satisfies UserResponse['user'];

export const COMPANY = {
  id: '0197a3c9-e210-7d8b-8a4f-6b1c2d3e4f50',
  name: 'Nasaq Software',
  role: 'ceo',
  canInvite: true,
} satisfies CompanyResponse;

export const INVITATION = {
  id: '0197a3d5-7a8b-7c9d-8e0f-1a2b3c4d5e6f',
  email: 'omar@example.com',
  role: 'employee',
  teamId: null,
  expiresAt: '2027-01-07T09:30:00.000Z',
} satisfies InvitationResponse;

/** The same invitation, in the list of the company. */
export const SENT_INVITATION = {
  id: INVITATION.id,
  email: INVITATION.email,
  role: 'employee',
  teamName: null,
  inviterName: NEW_USER.name,
  status: 'pending',
  expiresAt: INVITATION.expiresAt,
  endedAt: null,
} satisfies SentInvitation;

/** The same invitation, as Omar sees it. */
export const RECEIVED_INVITATION = {
  id: INVITATION.id,
  companyName: COMPANY.name,
  inviterName: NEW_USER.name,
  message: 'Hi Omar, we would love to have you on the platform team.',
  role: 'employee',
  teamName: null,
  expiresAt: INVITATION.expiresAt,
} satisfies ReceivedInvitation;

/** After accepting it. */
export const OMAR = {
  id: '0197a3d8-0c1d-7e2f-8a3b-4c5d6e7f8091',
  name: 'Omar Haddad',
  email: INVITATION.email,
  locale: 'en',
  profileCompleted: false,
  companyId: COMPANY.id,
} satisfies UserResponse['user'];

/** After creating the company. */
export const USER_WITH_COMPANY = { ...NEW_USER, companyId: COMPANY.id };

/** After saving the profile too. */
export const READY_USER = { ...USER_WITH_COMPANY, profileCompleted: true };

/** The same two people, in the list of the company. */
export const MEMBERS = [
  {
    id: '0197a3c9-e211-7a1b-9c2d-3e4f5a6b7c8d',
    name: NEW_USER.name,
    email: NEW_USER.email,
    role: 'ceo',
    specialties: ['backend', 'database'],
    profileCompleted: true,
    hasInvitePermission: false,
    isYou: true,
  },
  {
    id: '0197a3da-3c4d-7e5f-8a6b-7c8d9e0f1a2b',
    name: OMAR.name,
    email: OMAR.email,
    role: 'employee',
    specialties: [],
    profileCompleted: false,
    hasInvitePermission: false,
    isYou: false,
  },
] satisfies Member[];

export const FORMER_MEMBER = {
  id: '0197a3ca-1b2c-7d3e-8f4a-5b6c7d8e9f0a',
  name: 'Samer Issa',
  email: 'samer@example.com',
  role: 'employee',
  endedAt: '2026-12-30T14:05:00.000Z',
} satisfies FormerMember;
