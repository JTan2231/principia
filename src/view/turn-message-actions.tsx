import type { ChatImage } from "#src/shared/rpc";
import { Icon } from "./icon";
import React from "react";
import type { SelectedChat } from "./use-navigation";
import type { TranscriptProps } from "./chat-transcript-types";

interface TurnMessageActionsProps {
  readonly editable: boolean;
  readonly revertible: boolean;
  readonly hasResponse: boolean;
  readonly selected: SelectedChat;
  readonly turnId: string;
  readonly text: string;
  readonly images?: readonly ChatImage[];
  readonly openConfirmation: NonNullable<TranscriptProps["openConfirmation"]>;
}
const TurnMessageActions = ({ selected, turnId, text, images, openConfirmation, editable, revertible, hasResponse }: TurnMessageActionsProps): React.ReactNode => {
  const edit = React.useCallback(() => { openConfirmation({ chat: selected, images, turnId, type: "branch" }, text); }, [images, openConfirmation, selected, text, turnId]);
  const regenerate = React.useCallback(() => { openConfirmation({ chat: selected, images, regenerate: true, turnId, type: "branch" }, text); }, [images, openConfirmation, selected, text, turnId]);
  const revert = React.useCallback(() => { openConfirmation({ chat: selected, turnId, type: "revert" }); }, [openConfirmation, selected, turnId]);
  if (!editable && !revertible) { return false; }
  return <div className="message-actions">
    {editable && <button type="button" className="icon-button" aria-label="Edit message in a new chat" title="Edit message in a new chat" onClick={edit}>
      <Icon name="branch" size={16} /></button>}
    {editable && hasResponse && <button type="button" className="icon-button" aria-label="Regenerate reply in a new chat" title="Regenerate reply in a new chat" onClick={regenerate}>
      <Icon name="regenerate" size={16} /></button>}
    {revertible && <button type="button" className="icon-button" aria-label="Remove this turn and later turns" title="Remove this turn and later turns" onClick={revert}>
      <Icon name="revert" size={16} /></button>}
  </div>;
};
export { TurnMessageActions };
