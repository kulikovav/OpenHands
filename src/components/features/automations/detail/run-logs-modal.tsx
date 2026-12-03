import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { I18nKey } from "#/i18n/declaration";
import XMarkIcon from "#/icons/x-mark.svg?react";
import {
  useBashCommandLogs,
  type SandboxIssue,
} from "#/hooks/query/use-bash-command-logs";
import { useAutomationRunLogs } from "#/hooks/query/use-automation-run-logs";
import type { BashOutput } from "@openhands/typescript-client";
import { modalTitleLgMediumClassName } from "#/utils/modal-classes";
import {
  AutomationRunStatus,
  type Automation,
  type AutomationRun,
  type AutomationRunStatusDetail,
} from "#/types/automation";
import {
  getAutomationRunDisplay,
  getAutomationRunTaskSummary,
} from "#/utils/automation-run-display";
import { DebugAutomationButton } from "./debug-automation-button";
import { RunStatusBadge } from "./run-status-badge";

/**
 * Localized empty-state message key for each `SandboxIssue` reason.
 * Centralised so we don't sprinkle conditional renders for each code.
 */
const SANDBOX_ISSUE_I18N: Record<SandboxIssue, I18nKey> = {
  missing: I18nKey.AUTOMATIONS$DETAIL$LOGS_SANDBOX_MISSING,
  paused: I18nKey.AUTOMATIONS$DETAIL$LOGS_SANDBOX_PAUSED,
  starting: I18nKey.AUTOMATIONS$DETAIL$LOGS_SANDBOX_STARTING,
  errored: I18nKey.AUTOMATIONS$DETAIL$LOGS_SANDBOX_ERROR,
  unreachable: I18nKey.AUTOMATIONS$DETAIL$LOGS_SANDBOX_UNREACHABLE,
};

type LogTab = "stdout" | "stderr";

/**
 * Where a run's logs come from.
 *
 * - `job`: the governed automation service ran the bundle entrypoint and
 *   keeps its stdout/stderr, so the run needs no conversation and no sandbox.
 * - `conversation`: the legacy path, where the output lives in the
 *   agent-server as a bash command's `BashOutput` events.
 */
export type RunLogsSource =
  | { kind: "job"; runId: string }
  | {
      kind: "conversation";
      conversationId: string | null;
      sandboxId?: string | null;
      bashCommandId: string | null;
    };

interface RunLogsModalProps {
  /** The run's log origin; sees one branch or the other, never both. */
  source: RunLogsSource;
  isOpen: boolean;
  onClose: () => void;
  /** The run these logs belong to; enables the debug action for failed runs. */
  run?: AutomationRun;
  /** The parent automation, used to add context to the debug prompt. */
  automation?: Automation;
}

function concatStream(outputs: BashOutput[], key: "stdout" | "stderr"): string {
  // Outputs come back from the API sorted by timestamp, but pages can
  // arrive out-of-order, so re-sort by (timestamp, order) before
  // concatenating to keep the stream chronological.
  return [...outputs]
    .sort((a, b) => {
      const ts = a.timestamp.localeCompare(b.timestamp);
      if (ts !== 0) return ts;
      return (a.order ?? 0) - (b.order ?? 0);
    })
    .map((output) => output[key] ?? "")
    .join("");
}

function stringifyDetailValue(value: unknown): string | null {
  if (typeof value === "string") return value.trim() || null;
  if (typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  return null;
}

function formatStatusDetail(
  statusDetail: AutomationRunStatusDetail | null | undefined,
): string | null {
  if (!statusDetail) return null;
  const primary =
    stringifyDetailValue(statusDetail.formatted_detail) ??
    stringifyDetailValue(statusDetail.detail);
  const context = [
    stringifyDetailValue(statusDetail.phase),
    stringifyDetailValue(statusDetail.kind),
    stringifyDetailValue(statusDetail.source),
    stringifyDetailValue(statusDetail.operation),
    stringifyDetailValue(statusDetail.code),
    stringifyDetailValue(statusDetail.status_code),
  ].filter(Boolean);

  if (primary && context.length > 0) {
    return `${primary} (${context.join(" · ")})`;
  }
  if (primary) return primary;
  if (context.length > 0) return context.join(" · ");
  return JSON.stringify(statusDetail);
}

function RunInspectionSummary({ run }: { run: AutomationRun | undefined }) {
  const { t } = useTranslation("openhands");
  if (!run) return null;

  const display = getAutomationRunDisplay(run);
  const taskSummary =
    run.status === AutomationRunStatus.COMPLETED
      ? display.summary
      : getAutomationRunTaskSummary(run);
  const taskMetadataText = display.customTaskMetadataText;
  const taskStatus =
    run.status === AutomationRunStatus.COMPLETED || display.taskOutcome
      ? display.badgeStatus
      : null;
  const systemError = run.error_detail?.trim() || null;
  const statusDetail = formatStatusDetail(run.status_detail);
  const hasSystemDetails = systemError || statusDetail;

  return (
    <dl className="mt-4 grid gap-3 rounded-lg border border-border bg-surface-deep dark:bg-black/20 p-3 text-xs">
      <div className="grid gap-1 sm:run-log-detail-columns sm:items-center">
        <dt className="text-muted">
          {t(I18nKey.AUTOMATIONS$DETAIL$RUN_LABEL)}
        </dt>
        <dd>
          <span className="inline-flex rounded-md bg-surface-raised px-2 py-0.5 font-mono text-3xs font-medium text-muted">
            {run.status}
          </span>
        </dd>
      </div>
      <div className="grid gap-1 sm:run-log-detail-columns sm:items-start">
        <dt className="pt-0.5 text-muted">
          {t(I18nKey.AUTOMATIONS$DETAIL$TASK_LABEL)}
        </dt>
        <dd className="min-w-0 space-y-2">
          {taskStatus ? <RunStatusBadge status={taskStatus} compact /> : null}
          {taskSummary ? (
            <p className="break-words text-content">{taskSummary}</p>
          ) : taskMetadataText ? (
            <p className="text-muted">
              {t(I18nKey.AUTOMATIONS$DETAIL$CUSTOM_TASK_METADATA)}
            </p>
          ) : (
            <p className="text-muted">
              {t(I18nKey.AUTOMATIONS$DETAIL$NO_TASK_OUTCOME)}
            </p>
          )}
          {taskMetadataText ? (
            <div className="min-w-0 space-y-1">
              <p className="text-muted">
                {t(I18nKey.AUTOMATIONS$DETAIL$TASK_METADATA)}
              </p>
              <pre
                data-testid="automation-task-metadata"
                className="max-h-48 overflow-auto whitespace-pre-wrap break-words rounded-md border border-border bg-surface-deep dark:bg-black/30 p-2 font-mono text-2xs leading-4 text-content"
              >
                {taskMetadataText}
              </pre>
            </div>
          ) : null}
        </dd>
      </div>
      <div className="grid gap-1 sm:run-log-detail-columns sm:items-start">
        <dt className="pt-0.5 text-muted">
          {t(I18nKey.AUTOMATIONS$DETAIL$SYSTEM_LABEL)}
        </dt>
        <dd className="min-w-0 space-y-1 break-words text-content">
          {hasSystemDetails ? (
            <>
              {systemError ? (
                <p>
                  <span className="text-muted">
                    {t(I18nKey.COMMON$ERROR)}:{" "}
                  </span>
                  {systemError}
                </p>
              ) : null}
              {statusDetail ? (
                <p>
                  <span className="text-muted">
                    {t(I18nKey.AUTOMATIONS$DETAIL$STATUS_DETAIL)}:{" "}
                  </span>
                  {statusDetail}
                </p>
              ) : null}
            </>
          ) : (
            <p className="text-muted">
              {t(I18nKey.AUTOMATIONS$DETAIL$NO_SYSTEM_ISSUES)}
            </p>
          )}
        </dd>
      </div>
    </dl>
  );
}

export function RunLogsModal({
  source,
  isOpen,
  onClose,
  run,
  automation,
}: RunLogsModalProps) {
  const { t } = useTranslation("openhands");
  const [activeTab, setActiveTab] = useState<LogTab>("stdout");
  const isJob = source.kind === "job";
  const conversationId =
    source.kind === "conversation" ? source.conversationId : null;
  const sandboxId = source.kind === "conversation" ? source.sandboxId : null;
  const bashCommandId =
    source.kind === "conversation" ? source.bashCommandId : null;
  const jobRunId = source.kind === "job" ? source.runId : null;

  const jobLogs = useAutomationRunLogs(jobRunId, isOpen);

  const {
    data: outputs,
    isFetching,
    isResolvingConversation,
    sandboxIssue,
    conversationMissing,
    error,
  } = useBashCommandLogs({
    conversationId,
    sandboxId,
    bashCommandId,
    enabled: isOpen,
  });

  // Reset to the default tab whenever the modal opens for a different run.
  const sourceKey = isJob ? jobRunId : bashCommandId;
  useEffect(() => {
    if (isOpen) setActiveTab("stdout");
  }, [isOpen, sourceKey]);

  // Close on Escape.
  useEffect(() => {
    if (!isOpen) return undefined;
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [isOpen, onClose]);

  const { stdout, stderr } = useMemo(() => {
    if (!outputs) return { stdout: "", stderr: "" };
    return {
      stdout: concatStream(outputs, "stdout"),
      stderr: concatStream(outputs, "stderr"),
    };
  }, [outputs]);

  if (!isOpen) return null;

  const legacyLoading = isResolvingConversation || (isFetching && !outputs);
  const jobData = jobLogs.data;
  const jobState = jobData?.state ?? null;
  // A job read in flight has no data yet; a pending state is data that says
  // the output is not ready, and polls until it flips.
  const jobLoading = !jobData && jobLogs.isFetching;
  const jobError = !jobData ? jobLogs.error : null;
  const jobStatusMessage =
    jobState === "pending"
      ? t(I18nKey.AUTOMATIONS$DETAIL$LOGS_STATE_PENDING)
      : jobState === "unavailable"
        ? t(I18nKey.AUTOMATIONS$DETAIL$LOGS_STATE_UNAVAILABLE)
        : jobState === "expired"
          ? t(I18nKey.AUTOMATIONS$DETAIL$LOGS_STATE_EXPIRED)
          : null;
  const jobStream =
    activeTab === "stdout" ? (jobData?.stdout ?? "") : (jobData?.stderr ?? "");
  const jobTruncated =
    activeTab === "stdout"
      ? !!jobData?.stdout_truncated
      : !!jobData?.stderr_truncated;
  const noBashCommand = !bashCommandId;
  const activeBody = isJob
    ? jobStream
    : activeTab === "stdout"
      ? stdout
      : stderr;

  const tabBaseClass =
    "border-b-2 px-3 py-2 text-sm font-normal transition-colors focus:outline-none";
  const tabActiveClass = "border-[var(--oh-primary)] text-contrast";
  const tabInactiveClass = "border-transparent text-muted hover:text-content";

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label={t(I18nKey.AUTOMATIONS$DETAIL$LOGS_TITLE)}
    >
      <div
        className="absolute inset-0 bg-black/60"
        onClick={onClose}
        onKeyDown={(e) => {
          if (e.key === "Escape") onClose();
        }}
        role="presentation"
      />
      <div
        data-testid="run-logs-body"
        className="relative flex dialog-content-height w-full max-w-3xl flex-col overflow-y-auto overscroll-contain rounded-xl border border-border bg-surface"
      >
        <div className="sticky top-0 z-10 flex shrink-0 items-center justify-between gap-4 bg-surface px-6 pb-4 pt-6">
          <h2 className={modalTitleLgMediumClassName}>
            {t(I18nKey.AUTOMATIONS$DETAIL$LOGS_TITLE)}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="text-muted hover:text-foreground"
            aria-label={t(I18nKey.AUTOMATIONS$CANCEL)}
          >
            <XMarkIcon className="size-5" />
          </button>
        </div>

        <div className="px-6 pb-6">
          <RunInspectionSummary run={run} />

          <div
            role="tablist"
            aria-label={t(I18nKey.AUTOMATIONS$DETAIL$LOGS_TITLE)}
            className="mt-4 flex gap-1 border-b border-border"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "stdout"}
              aria-controls="run-logs-panel-stdout"
              id="run-logs-tab-stdout"
              tabIndex={activeTab === "stdout" ? 0 : -1}
              onClick={() => setActiveTab("stdout")}
              className={`${tabBaseClass} ${
                activeTab === "stdout" ? tabActiveClass : tabInactiveClass
              }`}
            >
              {t(I18nKey.AUTOMATIONS$DETAIL$LOGS_TAB_OUTPUT)}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "stderr"}
              aria-controls="run-logs-panel-stderr"
              id="run-logs-tab-stderr"
              tabIndex={activeTab === "stderr" ? 0 : -1}
              onClick={() => setActiveTab("stderr")}
              className={`${tabBaseClass} ${
                activeTab === "stderr" ? tabActiveClass : tabInactiveClass
              }`}
            >
              {t(I18nKey.AUTOMATIONS$DETAIL$LOGS_TAB_ERROR)}
            </button>
          </div>

          <div
            role="tabpanel"
            id={`run-logs-panel-${activeTab}`}
            aria-labelledby={`run-logs-tab-${activeTab}`}
            className="mt-3 automation-log-min-height rounded-lg border border-border bg-surface-deep dark:bg-black/40 p-4 font-mono text-xs"
          >
            {isJob && (
              <>
                {jobLoading && (
                  <p className="text-muted italic">
                    {t(I18nKey.AUTOMATIONS$DETAIL$LOGS_LOADING)}
                  </p>
                )}

                {jobError && (
                  <p className="text-danger">
                    {t(I18nKey.AUTOMATIONS$DETAIL$LOGS_ERROR)}:{" "}
                    {String(jobError)}
                  </p>
                )}

                {jobStatusMessage && (
                  <p
                    data-testid={`run-logs-job-state-${jobState}`}
                    className="text-muted italic"
                  >
                    {jobStatusMessage}
                  </p>
                )}

                {jobState === "available" && (
                  <>
                    <pre
                      data-testid={`run-logs-output-${activeTab}`}
                      className={`whitespace-pre-wrap break-words ${
                        activeTab === "stderr" ? "text-danger" : "text-content"
                      }`}
                    >
                      {activeBody.length > 0 ? (
                        activeBody
                      ) : (
                        <span className="text-muted italic">
                          {t(I18nKey.AUTOMATIONS$DETAIL$LOGS_EMPTY)}
                        </span>
                      )}
                    </pre>
                    {jobTruncated && (
                      <p
                        data-testid="run-logs-truncated"
                        className="mt-2 text-muted"
                      >
                        {t(I18nKey.AUTOMATIONS$DETAIL$LOGS_TRUNCATED)}
                      </p>
                    )}
                  </>
                )}
              </>
            )}

            {!isJob && noBashCommand && (
              <p className="text-muted italic">
                {t(I18nKey.AUTOMATIONS$DETAIL$LOGS_NO_COMMAND)}
              </p>
            )}

            {!isJob && !noBashCommand && conversationMissing && (
              <p className="text-muted italic">
                {t(I18nKey.AUTOMATIONS$DETAIL$LOGS_CONVERSATION_MISSING)}
              </p>
            )}

            {!isJob &&
              !noBashCommand &&
              !conversationMissing &&
              sandboxIssue && (
                <p
                  data-testid={`run-logs-sandbox-issue-${sandboxIssue}`}
                  className="text-muted italic"
                >
                  {t(SANDBOX_ISSUE_I18N[sandboxIssue])}
                </p>
              )}

            {!isJob &&
              !noBashCommand &&
              !conversationMissing &&
              !sandboxIssue &&
              legacyLoading && (
                <p className="text-muted italic">
                  {t(I18nKey.AUTOMATIONS$DETAIL$LOGS_LOADING)}
                </p>
              )}

            {!isJob &&
              !noBashCommand &&
              !conversationMissing &&
              !sandboxIssue &&
              !legacyLoading &&
              error &&
              !outputs && (
                <p className="text-danger">
                  {t(I18nKey.AUTOMATIONS$DETAIL$LOGS_ERROR)}: {String(error)}
                </p>
              )}

            {!isJob && !legacyLoading && !sandboxIssue && outputs && (
              <pre
                data-testid={`run-logs-output-${activeTab}`}
                className={`whitespace-pre-wrap break-words ${
                  activeTab === "stderr" ? "text-danger" : "text-content"
                }`}
              >
                {activeBody.length > 0 ? (
                  activeBody
                ) : (
                  <span className="text-muted italic">
                    {t(I18nKey.AUTOMATIONS$DETAIL$LOGS_EMPTY)}
                  </span>
                )}
              </pre>
            )}
          </div>

          {run?.status === AutomationRunStatus.FAILED && (
            <div className="mt-4 flex justify-end">
              <DebugAutomationButton
                run={run}
                automation={automation}
                stderr={isJob ? (jobData?.stderr ?? "") : stderr}
              />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
