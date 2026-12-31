import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { forgetUserChanged, hasUserChanged } from '@/features/accounts/session.ts';

/** Whether this page opened because another person signed in (D147). Only this page knows it. */
export function useUserChanged(): boolean {
  const queryClient = useQueryClient();
  const [userChanged] = useState(() => hasUserChanged(queryClient));
  useEffect(() => {
    forgetUserChanged(queryClient);
  }, [queryClient]);
  return userChanged;
}
