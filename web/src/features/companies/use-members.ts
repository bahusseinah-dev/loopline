import { membersResponseSchema } from '@loopline/shared';
import { useQuery } from '@tanstack/react-query';
import { apiRequest } from '@/lib/api.ts';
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
