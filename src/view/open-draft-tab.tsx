import type { DraftTabIndicator } from "./draft-tab-status";
import type { DraftTabStatus } from "#src/shared/rpc";
import type React from "react";
import type { SidebarProps } from "./chat-sidebar-types";
import type { TabLabel } from "./tab-row";
import { TabRow } from "./tab-row";
import type { WorkspaceTab } from "./workspace-tabs";
import { draftTabStatus } from "./draft-tab-status";
import { hasText } from "#src/shared/text";
import { useDraftTabStatus } from "./use-draft-tab-status";

type DraftTabProps = Pick<SidebarProps, "bridge" | "navigation" | "runList"> & {
  readonly tab: WorkspaceTab;
  readonly label: TabLabel;
  readonly threadId: string;
};

const currentStatus = (draft: Readonly<DraftTabStatus>, threadId: string, list: DraftTabProps["runList"]): DraftTabIndicator => {
  const run = list.runs.get(draft.clientId ?? "");
  if (run?.threadId === threadId) { return draftTabStatus(draft, run); }
  if (draft.phase === "completed" && !list.loaded) {
    if (hasText(list.readError)) { return { icon: "alert", label: "CI status unavailable", tone: "attention" }; }
    return { icon: "branch", label: "Checking CI status", tone: "in-progress" };
  }
  return draftTabStatus(draft);
};

const OpenDraftTab = ({ tab, label, threadId, navigation, bridge, runList }: DraftTabProps): React.ReactNode => {
  const lifecycle = useDraftTabStatus(bridge, threadId);
  if (lifecycle) {
    return <TabRow tab={tab} label={label} navigation={navigation} status={currentStatus(lifecycle, threadId, runList)} />;
  }
  return <TabRow tab={tab} label={label} navigation={navigation} />;
};

export { OpenDraftTab };
