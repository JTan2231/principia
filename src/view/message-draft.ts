import type { ChatImage } from "#src/shared/rpc";

interface MessageDraft {
  readonly staging?: boolean;
  readonly imageError?: string;
  readonly text: string;
  readonly images?: readonly ChatImage[];
}

const emptyDraft: MessageDraft = { text: "" };

const hasDraftContent = ({ images, text }: MessageDraft): boolean =>
  text.trim() !== "" || (images?.length ?? 0) > 0;

const submittedDraft = (draft: MessageDraft | undefined, sent: MessageDraft): boolean =>
  draft?.text === sent.text && (draft.images?.length ?? 0) === (sent.images?.length ?? 0) &&
  (draft.images ?? []).every((image, index) => image.id === sent.images?.[index]?.id);

const recoveredDraft = (draft?: MessageDraft, sent?: MessageDraft): MessageDraft => {
  if (draft && hasDraftContent(draft)) { return draft; }
  return sent ?? emptyDraft;
};

export { recoveredDraft, submittedDraft, type MessageDraft, emptyDraft, hasDraftContent };
