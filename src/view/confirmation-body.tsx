import type { ChatConfirmation } from "./chat-commands";
import type { ChatImage } from "#src/shared/rpc";
import { DeleteChatDetails } from "./delete-chat-details";
import React from "react";
import { VideoPreview } from "./video-preview";
import { hasText } from "#src/shared/text";
import { labels } from "./labels";

const attachmentLabel = (image: ChatImage): React.ReactNode => {
  if (image.video) { return <VideoPreview image={image} video={image.video} />; }
  return image.name;
};

const ConfirmationBody = ({ dialog, busy, dialogError }: { readonly dialog: ChatConfirmation; readonly busy: boolean; readonly dialogError: string | null }): React.ReactNode => {
  const selectName = React.useCallback((event: React.FocusEvent<HTMLInputElement>) => { event.target.select(); }, []);

  const { confirmation, dialogValue, setDialogValue } = dialog;
  const changeText = React.useCallback((event: React.ChangeEvent<HTMLTextAreaElement>) => { setDialogValue(event.target.value); }, [setDialogValue]);

  const changeName = React.useCallback((event: React.ChangeEvent<HTMLInputElement>) => { setDialogValue(event.target.value); }, [setDialogValue]);

  if (!confirmation) { return false; }
  const chatNameContent = confirmation.type === "rename" && <>
    <label htmlFor="dialog-value">{labels.chatName}</label>
    <input id="dialog-value" type="text" value={dialogValue} maxLength={256}
      onFocus={selectName} onChange={changeName} disabled={busy} required />
  </>;
  const branchChatNoticeContent = confirmation.type === "branch" && <>
    <p>{labels.branchChatNotice}</p>
    {confirmation.images && confirmation.images.length > 0 && <ul aria-label="Attached files">{confirmation.images.map((image, index) =>
      <li key={`${image.id}-${String(index)}`}>
        {attachmentLabel(image)}
      </li>)}</ul>}
    {confirmation.images?.some(image => Boolean(image.video) && image.video?.file !== true) === true && <p>{labels.legacyVideoNotice}</p>}
    {confirmation.regenerate !== true && <>
      <label htmlFor="dialog-value">{labels.message}</label>
      <textarea id="dialog-value" value={dialogValue} rows={5} maxLength={65_536}
        onChange={changeText} disabled={busy} required={(confirmation.images?.length ?? 0) === 0} />
    </>}
  </>;
  return <div className="dialog-body">
    {confirmation.type === "logout" && <p>{labels.signedOutNotice}</p>}
    {chatNameContent}
    {confirmation.type === "delete" && <DeleteChatDetails choice={confirmation} busy={busy} />}
    {confirmation.type === "revert" && <p>{labels.revertChatNotice}</p>}
    {branchChatNoticeContent}
    {hasText(dialogError) && <p className="dialog-error" role="alert">{dialogError}</p>}
  </div>;
};

export { ConfirmationBody };
