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

/** As in the address of the request. */
export type MemberChange = 'allow-inviting' | 'stop-inviting' | 'promote' | 'demote' | 'end';

type Change = { userId: string; membershipId: string; change: MemberChange };

/** What a CEO does with one member. */
export function useChangeMember(companyId: string) {
  const mutation = useChange(companyId, ({ userId, membershipId, change }: Change) =>
    apiRequest(changeMemberResponseSchema, `/api/members/${membershipId}/${change}`, {
      method: 'POST',
      userId,
      companyId,
    }),
  );
  return { ...mutation, isChanging: useIsChanging() };
}
