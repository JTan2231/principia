import type {
  ActivityMessage as ActivityMessageRecord,
  AppState as AppStateRecord,
  AshtrayChat as AshtrayChatRecord,
  AshtrayRevision as AshtrayRevisionRecord,
  ChatPage as ChatPageRecord,
  ChatSummary as ChatSummaryRecord,
  ChatTurn as ChatTurnRecord,
  Generation as GenerationRecord,
  Message as MessageRecord,
  ModelOption as ModelOptionRecord,
  NewChatDefaults as NewChatDefaultsRecord,
  ProjectFolder as ProjectFolderRecord,
} from "#src/shared/rpc";
import type {
  AshtrayConnectionComment as AshtrayConnectionCommentRecord,
  AshtrayDraft as AshtrayDraftRecord,
  AshtrayObservation as AshtrayObservationRecord,
} from "#src/shared/ashtray";
import type {
  ManagedCiOptions as ManagedCiOptionsRecord,
  ManagedCiSummary as ManagedCiSummaryRecord,
} from "#src/shared/managed-ci";
import type { DeepReadonly } from "#src/shared/readonly";

// Views read snapshots received from the desktop bridge.
type ActivityMessage = DeepReadonly<ActivityMessageRecord>;
type AppState = DeepReadonly<AppStateRecord>;
type AshtrayChat = DeepReadonly<AshtrayChatRecord>;
type AshtrayConnectionComment = DeepReadonly<AshtrayConnectionCommentRecord>;
type AshtrayDraft = DeepReadonly<AshtrayDraftRecord>;
type AshtrayObservation = DeepReadonly<AshtrayObservationRecord>;
type AshtrayRevision = DeepReadonly<AshtrayRevisionRecord>;
type ChatPage = DeepReadonly<ChatPageRecord>;
type ChatSummary = DeepReadonly<ChatSummaryRecord>;
type ChatTurn = DeepReadonly<ChatTurnRecord>;
type Generation = DeepReadonly<GenerationRecord>;
type ManagedCiOptions = DeepReadonly<ManagedCiOptionsRecord>;
type ManagedCiSummary = DeepReadonly<ManagedCiSummaryRecord>;
type Message = DeepReadonly<MessageRecord>;
type ModelOption = DeepReadonly<ModelOptionRecord>;
type NewChatDefaults = DeepReadonly<NewChatDefaultsRecord>;
type ProjectFolder = DeepReadonly<ProjectFolderRecord>;

export type {
  ActivityMessage,
  AppState,
  AshtrayChat,
  AshtrayConnectionComment,
  AshtrayDraft,
  AshtrayObservation,
  AshtrayRevision,
  ChatPage,
  ChatSummary,
  ChatTurn,
  Generation,
  ManagedCiOptions,
  ManagedCiSummary,
  Message,
  ModelOption,
  NewChatDefaults,
  ProjectFolder,
};
