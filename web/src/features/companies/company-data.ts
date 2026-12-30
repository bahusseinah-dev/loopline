import type { QueryClient } from '@tanstack/react-query';
import { ApiError } from '@/lib/api.ts';

/**
 * The key of everything that is loaded for a company. With the company in it, two companies never
 * share an answer, and all data of one can be forgotten together.
 */
export function companyKey(companyId: string, ...rest: string[]): string[] {
  return ['company', companyId, ...rest];
}

/** The company itself: its name, and the user's role. Null when the user is not a member. */
export const companyInfoKey = (companyId: string) => companyKey(companyId, 'info');

export function isNotAMember(error: unknown): error is ApiError {
  return error instanceof ApiError && error.code === 'NOT_A_MEMBER';
}

/** Everything except whether the user is a member. */
export function forgetCompanyData(queryClient: QueryClient, companyId: string): void {
  queryClient.removeQueries({
    queryKey: companyKey(companyId),
    predicate: (query) => query.queryKey[2] !== 'info',
  });
}

/** Any request can be the first one that is refused, so the query client calls this for all. */
export async function leaveCompany(queryClient: QueryClient, companyId: string): Promise<void> {
  // An answer that is still on its way says that the user is a member. That is the past.
  await queryClient.cancelQueries({ queryKey: companyInfoKey(companyId) });
  forgetCompanyData(queryClient, companyId);
  // RequireCompany sees this and shows the message.
  queryClient.setQueryData(companyInfoKey(companyId), null);
}
