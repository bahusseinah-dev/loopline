import { useState } from 'react';
import { useNavigate } from 'react-router';
import { isUnauthenticated } from '@/features/accounts/session.ts';
import { useCurrentUser } from '@/features/accounts/use-current-user.ts';

/** For "Go to my home page". Asks the server first: the company to open can have changed. */
export function useGoHome() {
  const navigate = useNavigate();
  const { refetch } = useCurrentUser();
  const [error, setError] = useState<Error | null>(null);

  /** With `replace`, Back does not return to the page of the button. */
  async function goHome({ replace = false } = {}) {
    const answer = await refetch();
    // Without a session, `/` opens the sign-in page.
    const canLeave = answer.isSuccess || isUnauthenticated(answer.error);
    setError(canLeave ? null : answer.error);
    if (canLeave) await navigate('/', { replace });
  }

  return { goHome, error };
}
