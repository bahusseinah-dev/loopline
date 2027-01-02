import { changeMemberResponseSchema, type CompanyResponse } from '@loopline/shared';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { firstPageFor } from '@/features/accounts/first-page.ts';
import { signedInUser } from '@/features/accounts/session.ts';
import { loadChangedUser, updateCurrentUser } from '@/features/accounts/use-current-user.ts';
import { apiRequest } from '@/lib/api.ts';
import { useChange, useIsChanging } from './company-change.ts';
import { companyKey } from './company-data.ts';

// Only in memory, and not in the router's state: that would bring the message back after a reload.
const LEFT_KEY = ['left-company'];
type Left = Pick<CompanyResponse, 'id' | 'name'>;

/** Ends the own membership, and opens the page that is the first one from now on. */
export function useLeaveCompany({ id, name }: CompanyResponse) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  async function openNextPage({ userId }: { userId: string }): Promise<void> {
    // The server knows which company opens now.
    await loadChangedUser(queryClient);
    const user = signedInUser(queryClient);
    // Somebody else signed in, or nobody is. RequireUser opens their page.
    if (user?.id !== userId) return;
    // No answer. The person did leave, and the start page asks the server again by itself.
    const next = user.companyId === id ? { ...user, companyId: null } : user;
    await updateCurrentUser(queryClient, next);
    queryClient.setQueryData<Left>(LEFT_KEY, { id, name });
    await navigate(firstPageFor(next), { replace: true });
  }

  const leave = useChange(
    id,
    ({ userId }: { userId: string }) =>
      apiRequest(changeMemberResponseSchema, '/api/company/leave', {
        method: 'POST',
        userId,
        companyId: id,
      }),
    openNextPage,
  );
  return { ...leave, isChanging: useIsChanging() };
}

/** The company that this person has just left. Only the page that opens next knows it. */
export function useLeftCompany(): Left | undefined {
  const queryClient = useQueryClient();
  const [left] = useState(() => queryClient.getQueryData<Left>(LEFT_KEY));
  useEffect(() => {
    queryClient.removeQueries({ queryKey: LEFT_KEY });
    // Here and not before: the pages of that company would ask for it again while they are open,
    // and say "You are not a member".
    if (left) queryClient.removeQueries({ queryKey: companyKey(left.id) });
  }, [queryClient, left]);
  return left;
}
