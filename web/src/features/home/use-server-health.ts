import { healthResponseSchema, type HealthResponse } from '@loopline/shared';
import { useQuery } from '@tanstack/react-query';

async function fetchHealth(signal: AbortSignal): Promise<HealthResponse> {
  const response = await fetch('/health', { signal });
  // No status check: 503 is a real answer from our server ("database down"). When the server is
  // off, the Vite proxy answers with something that is not our JSON, and this line throws.
  return healthResponseSchema.parse(await response.json());
}

export function useServerHealth() {
  return useQuery({
    queryKey: ['health'],
    queryFn: ({ signal }) => fetchHealth(signal),
    // Report a failure at once instead of trying three more times first.
    retry: false,
    // Ask even when the browser says it is offline; otherwise the page would wait forever.
    networkMode: 'always',
  });
}
