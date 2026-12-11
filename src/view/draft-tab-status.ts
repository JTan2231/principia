import type { CiStatusTone } from "./ci-run-status";
import type { DraftTabStatus } from "#src/shared/rpc";
import type { IconName } from "./icon";
import type { ManagedCiSummary } from "./snapshots";
import type { RunList } from "./use-managed-ci";
import type { TabIndicator } from "./tab-row";
import { hasText } from "#src/shared/text";
import { labels } from "./labels";
import { runStatus } from "./ci-run-status";

const draftPhases: Record<DraftTabStatus["phase"], TabIndicator> = {
  approved: { icon: "shield-check", label: "Approved", tone: "neutral" },
  awaitingApproval: { icon: "clock", label: "Awaiting approval", tone: "neutral" },
  completed: { icon: "check", label: "Implementation complete", tone: "success" },
  draftFailed: { icon: "alert", label: "Draft needs attention", tone: "attention" },
  draftIncomplete: { icon: "alert", label: "Draft incomplete", tone: "attention" },
  drafting: { icon: "edit", label: "Drafting", tone: "in-progress" },
  failed: { icon: "alert", label: "Implementation failed", tone: "attention" },
  implementing: { icon: "gear", label: "Implementing", tone: "in-progress" },
  interrupted: { icon: "alert", label: "Implementation interrupted", tone: "attention" },
  permissionRequired: { icon: "alert", label: "Implementation needs permission", tone: "attention" },
  readOnly: { icon: "alert", label: "Implementation needs write access", tone: "attention" },
  saving: { icon: "edit", label: "Saving draft", tone: "in-progress" },
  unavailable: { icon: "alert", label: "Draft status unavailable", tone: "attention" },
  unknown: { icon: "alert", label: "Implementation status unknown", tone: "attention" },
};

const ciIcons: Record<CiStatusTone, IconName> = {
  attention: "alert",
  "in-progress": "branch",
  neutral: "stop",
  success: "circle-check",
};

const ciTabIndicator = (run: ManagedCiSummary): TabIndicator => {
  const { label, tone } = runStatus(run);
  if (tone === "attention") {
    const detail = run.error ?? run.warning ?? label;
    if (detail !== labels.ciNeedsAttention) {
      return { icon: "alert", label: `${labels.ciNeedsAttention} · ${detail}`, tone };
    }
  }
  return { icon: ciIcons[tone], label, tone };
};

const draftTabStatus = (draft: Readonly<DraftTabStatus>, threadId: string, list: RunList): TabIndicator => {
  const turn = draftPhases[draft.phase];
  const run = list.runs.get(draft.clientId ?? "");
  const matchesRun = run?.threadId === threadId && run.clientId === draft.clientId;
  let endpoint = turn;
  if (matchesRun) { endpoint = ciTabIndicator(run); }
  const ciPhase = matchesRun && run.phase;
  const waitingForLookup = !matchesRun && draft.phase === "completed" && !list.loaded;

  // The first matching row supplies the tab icon and its accessible label.
  const rules: readonly (readonly [boolean, TabIndicator])[] = [
    [ciPhase === "implementing" && endpoint.tone === "in-progress" && draft.phase !== "completed", turn],
    [ciPhase === "skipped" && endpoint.tone === "neutral" && turn.tone === "attention",
      { ...turn, label: `${turn.label} · ${endpoint.label}` }],
    [waitingForLookup && hasText(list.readError), { icon: "alert", label: "CI status unavailable", tone: "attention" }],
    [waitingForLookup, { icon: "branch", label: "Checking CI status", tone: "in-progress" }],
  ];
  return rules.find(([matches]) => matches)?.[1] ?? endpoint;
};

export { draftTabStatus };
