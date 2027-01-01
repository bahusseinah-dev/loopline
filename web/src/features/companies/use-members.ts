import { changeMemberResponseSchema, membersResponseSchema } from '@loopline/shared';
import { useQuery } from '@tanstack/react-query';
import { apiRequest } from '@/lib/api.ts';
import { useChange, useIsChanging } from './company-change.ts';
import { companyKey } from './company-data.ts';

/** Everybody who is or was in the company. */
export function useMembers(companyId: string) {
  return useQuery({
    queryKey: companyKey(companyId, 'members'),
    queryFn: ({ signal }) =>
      apiRequest(membersResponseSchema, '/api/members', { signal, companyId }),
    retry: false,
    networkMode: 'always',
  });
}

type Change = { userId: string; membershipId: string; allow: boolean };

/** Gives an employee the permission to invite, or takes it away. */
export function useChangeInvitePermission(companyId: string) {
  const change = useChange(companyId, ({ userId, membershipId, allow }: Change) =>
    apiRequest(
      changeMemberResponseSchema,
      `/api/members/${membershipId}/${allow ? 'allow' : 'stop'}-inviting`,
      { method: 'POST', userId, companyId },
    ),
  );
  return { ...change, isChanging: useIsChanging() };
}
