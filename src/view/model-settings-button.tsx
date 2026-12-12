import { AppDialog } from "./app-dialog";
import type { ChatWorkspace } from "./use-chat-workspace";
import { Icon } from "./icon";
import { ModelControls } from "./model-controls";
import React from "react";

const settingsTitle = "Model settings";

const ModelSettingsButton = ({ workspace }: { readonly workspace: ChatWorkspace }): React.ReactNode => {
  const { actions, conversation, navigation, settings } = workspace;
  const [open, setOpen] = React.useState(false);
  const trigger = React.useRef<HTMLButtonElement>(null);
  const openSettings = React.useCallback(() => { setOpen(true); }, []);
  const closeSettings = React.useCallback(() => {
    setOpen(false);
    globalThis.requestAnimationFrame(() => trigger.current?.focus());
  }, []);
  const disabled = actions.busy || conversation.generating;
  const controls = <div className="dialog-body model-settings">
    <ModelControls settings={settings} selectedId={navigation.selectedId} disabled={disabled} />
  </div>;
  const dialog = open && <AppDialog title={settingsTitle} onCancel={closeSettings} busy={false}>{controls}</AppDialog>;
  return <>
    <button ref={trigger} type="button" className="icon-button" aria-haspopup="dialog"
      aria-label={settingsTitle} title={settingsTitle} onClick={openSettings}>
      <Icon name="gear" />
    </button>
    {dialog}
  </>;
};

export { ModelSettingsButton };
