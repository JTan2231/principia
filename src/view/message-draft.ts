import type { ChatImage } from "#src/shared/rpc";
import { optionalAttribute } from "./optional-attribute";

interface MessageDraft {
  readonly retry?: { readonly clientId: string; readonly destination: string; readonly text: string };
  readonly staging?: string;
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

const retryId = (retry: MessageDraft["retry"], text: string, destination?: string): string | undefined =>
  optionalAttribute(retry?.text === text && retry.destination === destination, retry?.clientId ?? "");

export { recoveredDraft, retryId, submittedDraft, type MessageDraft, emptyDraft, hasDraftContent };
