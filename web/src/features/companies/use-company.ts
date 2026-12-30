import { companyResponseSchema, type CompanyResponse } from '@loopline/shared';
import { useQuery, type QueryClient } from '@tanstack/react-query';
import { useParams } from 'react-router';
import { apiRequest } from '@/lib/api.ts';
import { companyInfoKey, forgetCompanyData, isNotAMember } from './company-data.ts';

/** The company of this page. Only the address says which one it is, so each tab has its own. */
export function useCompanyId(): string {
  const { companyId } = useParams();
  if (companyId === undefined) throw new Error('this page has no company in its address');
  return companyId;
}

async function fetchCompany(
  client: QueryClient,
  companyId: string,
  signal: AbortSignal,
): Promise<CompanyResponse | null> {
  // Somebody can type anything into the address, also letters that a header cannot carry.
  if (!companyResponseSchema.shape.id.safeParse(companyId).success) return null;
  try {
    return await apiRequest(companyResponseSchema, '/api/company', { signal, companyId });
  } catch (error) {
    if (!isNotAMember(error)) throw error;
    // Not a failure: it is the answer for somebody who is not a member.
    forgetCompanyData(client, companyId);
    return null;
  }
}

/** `data` is null when the user is not a member, and undefined while we do not know. */
export function useCompany(companyId: string, { enabled }: { enabled: boolean }) {
  return useQuery({
    queryKey: companyInfoKey(companyId),
    queryFn: ({ client, signal }) => fetchCompany(client, companyId, signal),
    enabled,
    retry: false,
    networkMode: 'always',
  });
}
