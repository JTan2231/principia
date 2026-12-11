import type React from "react";
import type { SidebarProps } from "./chat-sidebar-types";
import type { TabLabel } from "./tab-row";
import { TabRow } from "./tab-row";
import type { WorkspaceTab } from "./workspace-tabs";
import { draftTabStatus } from "./draft-tab-status";
import { useDraftTabStatus } from "./use-draft-tab-status";

type DraftTabProps = Pick<SidebarProps, "bridge" | "navigation" | "runList"> & {
  readonly tab: WorkspaceTab;
  readonly label: TabLabel;
  readonly threadId: string;
};

const OpenDraftTab = ({ tab, label, threadId, navigation, bridge, runList }: DraftTabProps): React.ReactNode => {
  const lifecycle = useDraftTabStatus(bridge, threadId);
  if (lifecycle) {
    return <TabRow tab={tab} label={label} navigation={navigation} status={draftTabStatus(lifecycle, threadId, runList)} />;
  }
  return <TabRow tab={tab} label={label} navigation={navigation} />;
};

export { OpenDraftTab };
