import { useQuery } from "@tanstack/react-query";
import AutomationService from "#/api/automation-service/automation-service.api";
import { useActiveBackend } from "#/contexts/active-backend-context";

export const AUTOMATION_RUN_LOGS_QUERY_KEY = ["automation-run-logs"] as const;

/**
 * Read a job run's captured entrypoint output from the automation service.
 *
 * The service owns the streams after it deletes the sandbox, so this is the
 * only read once a governed run finishes. Passing a null run id disables the
 * query, which keeps the modal's closed instances from fetching.
 */
export function useAutomationRunLogs(
  runId: string | null | undefined,
  enabled = true,
) {
  const active = useActiveBackend();
  return useQuery({
    queryKey: [
      ...AUTOMATION_RUN_LOGS_QUERY_KEY,
      runId,
      active.backend.id,
      active.orgId,
    ],
    queryFn: () => AutomationService.getAutomationRunLogs(runId as string),
    enabled: !!runId && enabled,
    // A finished run's output is immutable; a short stale time makes a
    // reopened modal instant. A pending run is polled while the modal is open.
    staleTime: 60 * 1000,
    gcTime: 5 * 60 * 1000,
    retry: false,
    refetchInterval: (query) =>
      query.state.data?.state === "pending" ? 3000 : false,
  });
}
