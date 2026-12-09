import type { CiStatusTone } from "./ci-run-status";
import type { DraftTabStatus } from "#src/shared/rpc";
import type { IconName } from "./icon";
import type { ManagedCiSummary } from "./snapshots";
import { labels } from "./labels";
import { runStatus } from "./ci-run-status";

interface DraftTabIndicator {
  readonly icon: IconName;
  readonly label: string;
  readonly tone: CiStatusTone;
}

const draftPhases: Record<DraftTabStatus["phase"], DraftTabIndicator> = {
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

const ciTabIndicator = (run: ManagedCiSummary): DraftTabIndicator => {
  const { label, tone } = runStatus(run);
  if (tone === "attention") {
    const detail = run.error ?? run.warning ?? label;
    if (detail !== labels.ciNeedsAttention) {
      return { icon: "alert", label: `${labels.ciNeedsAttention} · ${detail}`, tone };
    }
  }
  return { icon: ciIcons[tone], label, tone };
};

const draftTabStatus = (draft: Readonly<DraftTabStatus>, run?: ManagedCiSummary): DraftTabIndicator => {
  const indicator = draftPhases[draft.phase];
  if (!run) {
    return indicator;
  }
  const ci = ciTabIndicator(run);
  if (ci.tone === "neutral" && run.phase === "skipped" && indicator.tone === "attention") {
    return { ...indicator, label: `${indicator.label} · ${ci.label}` };
  }
  if (ci.tone === "in-progress" && run.phase === "implementing" && draft.phase !== "completed") {
    return indicator;
  }
  return ci;
};

export { type DraftTabIndicator, draftTabStatus };
