import { useState } from "react";
import { ciEndpointLabels, ciNeedsAttention } from "./managed-ci";
import type { ManagedCiAction, ManagedCiJob, ManagedCiSummary } from "../shared/managed-ci";

const actionLabels: Record<ManagedCiAction, string> = {
  refresh: "Refresh status",
  submit: "Resume submission",
  repair: "Accept committed repair",
  recover: "Recover job",
  merge: "Authorize merge",
  retry: "Retry shared release",
  cancel: "Request cancellation",
};

function jobPhase(job: ManagedCiJob) {
  const phase = job.releasePhase ?? job.phase;
  return phase.replaceAll("_", " ").replace(/^./u, char => char.toUpperCase());
}

function phrase(run: ManagedCiSummary) {
  if (run.job?.phase === "succeeded" && (run.job.releasePhase === undefined || run.job.releasePhase === "succeeded")) {
    if (run.endpoint === "installation") return "Principia installed";
    if (run.endpoint === "deployment") return "Deployment succeeded";
    return "Individual CI passed";
  }
  if (run.job) return jobPhase(run.job);
  const labels: Record<ManagedCiSummary["phase"], string> = {
    creating: "Creating worktree",
    implementing: "Waiting for implementation",
    preparing: "Preparing CI",
    submitting: "Submitting to Telete",
    observing: "Waiting for job status",
    skipped: "CI skipped",
    failed: "CI needs attention",
  };
  return labels[run.phase];
}

function JobDetails({ job, fallbackCommit }: { job: ManagedCiJob; fallbackCommit?: string }) {
  const submittedCommit = job.submittedCommit ?? fallbackCommit;
  return <>
    <dl className="ci-fields">
      <dt>Job</dt><dd><code>{job.id}</code></dd>
      {submittedCommit && <><dt>Submitted commit</dt><dd><code>{submittedCommit}</code></dd></>}
      {job.resultingCommit && <><dt>Resulting commit</dt><dd><code>{job.resultingCommit}</code></dd></>}
      {job.resultRef && <><dt>Result ref</dt><dd><code>{job.resultRef}</code></dd></>}
      {job.releaseId && <><dt>Shared release</dt><dd><code>{job.releaseId}</code></dd></>}
      {job.releaseCommit && <><dt>Release commit</dt><dd><code>{job.releaseCommit}</code></dd></>}
      {job.mergedCommit && <><dt>Merged commit</dt><dd><code>{job.mergedCommit}</code></dd></>}
      {job.mergeCleanup && job.mergeCleanup.length > 0 && <>
        <dt>Worktree cleanup</dt><dd>{job.mergeCleanup.map(warning => <div key={warning}>{warning}</div>)}</dd>
      </>}
      {job.retryId && <><dt>Retry job</dt><dd><code>{job.retryId}</code></dd></>}
      {job.responsibleJob && job.responsibleJob !== job.id && <>
        <dt>Responsible job</dt><dd><code>{job.responsibleJob}</code></dd>
      </>}
      {job.stage && <><dt>Stage</dt><dd>{job.stage.replaceAll("_", " ")}</dd></>}
      {job.blocker && <><dt>Blocker</dt><dd>{job.blocker.replaceAll("_", " ")}</dd></>}
      {job.diagnosticPath && <><dt>Diagnostics</dt><dd><code>{job.diagnosticPath}</code></dd></>}
    </dl>
    {job.detail && <p>{job.detail}</p>}
  </>;
}

function RunDetails({ run, act }: {
  run: ManagedCiSummary;
  act: (run: ManagedCiSummary, action: ManagedCiAction, revision?: string) => Promise<void>;
}) {
  const [pending, setPending] = useState<ManagedCiAction | null>(null);
  const [confirm, setConfirm] = useState<ManagedCiAction | null>(null);
  const [revision, setRevision] = useState("");
  const [error, setError] = useState("");
  const canConfirm = confirm !== null && run.actions.includes(confirm) &&
    (confirm !== "repair" || /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/u.test(revision.trim()));

  async function apply(action: ManagedCiAction) {
    setPending(action);
    setError("");
    try {
      await act(run, action, action === "repair" ? revision.trim() : undefined);
      setConfirm(null);
      setRevision("");
    } catch (error_) {
      setError(error_ instanceof Error ? error_.message : "Could not apply the CI action.");
    } finally {
      setPending(null);
    }
  }

  return <div className="ci-run-details">
    <dl className="ci-fields">
      <dt>Repository</dt><dd>{run.repository}</dd>
      <dt>Config</dt><dd><code>{run.config}</code></dd>
      <dt>Workflow</dt><dd>{run.scope}</dd>
      <dt>Endpoint</dt><dd>{ciEndpointLabels[run.endpoint]}</dd>
      <dt>Development worktree</dt><dd><code>{run.worktree}</code></dd>
      {run.commit && !run.job && <><dt>Committed revision</dt><dd><code>{run.commit}</code></dd></>}
    </dl>
    {run.job && <JobDetails job={run.job} fallbackCommit={run.commit} />}
    {run.previousJobs?.map(job => <details key={job.id}>
      <summary>Earlier job · {jobPhase(job)}</summary>
      <JobDetails job={job} />
    </details>)}
    {run.actions.length > 0 && <div className="ci-actions">
      {run.actions.map(action => <button key={action} type="button" className="secondary-button"
        disabled={pending !== null}
        onClick={() => {
          if (action === "refresh") void apply(action);
          else setConfirm(action);
        }}>{pending === action ? "Working…" : actionLabels[action]}</button>)}
    </div>}
    {confirm && run.actions.includes(confirm) && <div className="ci-actions">
      {confirm === "repair" && <label>Repair commit SHA
        <input type="text" maxLength={64} value={revision} onChange={event => setRevision(event.currentTarget.value)} />
      </label>}
      <button type="button" className="primary-button" disabled={!canConfirm || pending !== null}
        onClick={() => { void apply(confirm); }}>Confirm {actionLabels[confirm].toLowerCase()}</button>
      <button type="button" className="text-button" disabled={pending !== null} onClick={() => setConfirm(null)}>Back</button>
    </div>}
    {error && <p role="alert">{error}</p>}
  </div>;
}

export default function ManagedCiView({ runs, approved, act, error }: {
  runs: ManagedCiSummary[];
  approved: boolean;
  error?: string;
  act: (run: ManagedCiSummary, action: ManagedCiAction, revision?: string) => Promise<void>;
}) {
  const latest = runs.at(0);
  if (!approved && latest === undefined) return null;
  return <section className="draft-ci" aria-label="CI status">
    <h2>CI status</h2>
    {error && <p role="alert">{error}</p>}
    {latest === undefined ? <p>No managed CI record.</p> : <>
      <output className={ciNeedsAttention(latest) ? "ci-attention" : undefined}>
        {latest.unavailable === true ? "Last observed · " : ""}{phrase(latest)}
      </output>
      {latest.lastChecked !== undefined && <small>
        Last checked <time dateTime={new Date(latest.lastChecked).toISOString()}>
          {new Date(latest.lastChecked).toLocaleString()}
        </time>
      </small>}
      {latest.error && <p>{latest.error}</p>}
      {latest.warning && <p>{latest.warning}</p>}
      <details open={ciNeedsAttention(latest) || undefined} key={latest.clientId}>
        <summary>Job details and actions</summary>
        <RunDetails run={latest} act={act} />
      </details>
    </>}
    {runs.slice(1).map(run => <details key={run.clientId}>
      <summary>Earlier approval · {run.scope} · {phrase(run)}</summary>
      {run.error && <p>{run.error}</p>}
      {run.warning && <p>{run.warning}</p>}
      <RunDetails run={run} act={act} />
    </details>)}
  </section>;
}
