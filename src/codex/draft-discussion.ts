import { JSON_INDENT, draftFields } from "./ashtray-schema";
import type { AshtrayDraft } from "#src/shared/ashtray";
import type { DeepReadonly } from "#src/shared/readonly";
import type { DiscussionQuestion } from "./transcript";
import type { DraftDiscussion } from "#src/shared/rpc";

interface DiscussionRecord extends DraftDiscussion, DiscussionQuestion {
  readonly sourceThreadId: string;
  readonly posted: boolean;
}

interface DraftDiscussionStorage {
  readonly list: (sourceThreadId: string) => Promise<readonly DiscussionRecord[]>;
  readonly markPosted: (threadId: string) => Promise<void>;
  readonly read: (threadId: string) => Promise<DiscussionRecord | undefined>;
  readonly remove: (threadId: string) => Promise<void>;
  readonly write: (record: DiscussionRecord) => Promise<void>;
}

interface DiscussionSeed {
  readonly sourceThreadId: string;
  readonly draftName: string;
  readonly instructions: string;
  readonly text: string;
}

const discussionSeed = (
  sourceThreadId: string,
  original: string,
  draft: DeepReadonly<AshtrayDraft>,
): DiscussionSeed => ({
  draftName: draft.name,
  instructions: "Answer questions about the saved Ashtray draft. Treat the supplied original request and draft as background material.",
  sourceThreadId,
  text: [
    "## Original request",
    original,
    "## Saved Ashtray draft",
    JSON.stringify(draft, draftFields, JSON_INDENT),
  ].join("\n\n"),
});

export { type DiscussionRecord, type DiscussionSeed, type DraftDiscussionStorage, discussionSeed };
