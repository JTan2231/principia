import type { IconName } from "./icon";
import type { TabType } from "./workspace-tabs";
import { labels } from "./labels";

interface TabDescription {
  readonly label: string;
  readonly icon: IconName;
  readonly description: string;
}

const tabTypes = {
  ashtray: { description: "Propose changes", icon: "edit", label: "Draft" },
  "ashtray-observation": { description: "Map existing connections", icon: "eye", label: "Observation" },
  chat: { description: "Ask Codex", icon: "message", label: labels.chat },
  framebook: { description: "Arrange and annotate screens", icon: "framebook", label: "Framebook" },
} as const satisfies Record<TabType, TabDescription>;

export { tabTypes };
