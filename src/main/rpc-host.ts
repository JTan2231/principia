import type { AppRequests, AppState } from "#src/shared/rpc";
import type { ChatImages } from "./chat-images";
import type { CodexService } from "#src/codex/service";
import type { DeepReadonly } from "#src/shared/readonly";
import type { ManagedCi } from "./managed-ci";
import type { TeleteDashboard } from "./telete-dashboard";
import type { TeleteEditor } from "./telete-editor";
import type { ashtrayGuidelines } from "./ashtray-guidelines";
import type { newChatDefaults } from "./new-chat-defaults";
import type { projectInstructions } from "./project-instructions";

interface RpcHost {
  readonly activity: Readonly<Pick<TeleteDashboard, "open" | "unsubscribe" | "seedsChanged" | "dismissAttention">>;
  readonly images: Readonly<ChatImages>;
  readonly editor: Readonly<Pick<TeleteEditor, "requests">>;
  readonly codex: () => CodexService;
  readonly initService: () => Promise<AppState>;
  readonly isClosing: () => boolean;
  readonly state: () => AppState;
  readonly defaults: Readonly<ReturnType<typeof newChatDefaults>>;
  readonly guidelines: Readonly<ReturnType<typeof ashtrayGuidelines>>;
  readonly instructions: Readonly<ReturnType<typeof projectInstructions>>;
  readonly managedCi: Readonly<Pick<ManagedCi, "options" | "list" | "action">> & {
    readonly jobReports: Readonly<Pick<ManagedCi["jobReports"], "list" | "start" | "respond">>;
  };
}

type RequestHandlers<Method extends keyof AppRequests> = {
  [Key in Method]: (
    params: DeepReadonly<AppRequests[Key]["params"]>,
  ) => AppRequests[Key]["response"] | Promise<AppRequests[Key]["response"]>;
};

type Reply<Key extends keyof AppRequests> = Promise<AppRequests[Key]["response"]>;
export type { Reply, RequestHandlers, RpcHost };
