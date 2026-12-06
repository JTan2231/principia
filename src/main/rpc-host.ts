import type { AppRequests, AppState } from "#src/shared/rpc";
import type { CodexService } from "#src/codex/service";
import type { DeepReadonly } from "#src/shared/readonly";
import type { ManagedCi } from "./managed-ci";
import type { ashtrayGuidelines } from "./ashtray-guidelines";
import type { newChatDefaults } from "./new-chat-defaults";

interface RpcHost {
  readonly codex: () => CodexService;
  readonly initService: () => Promise<AppState>;
  readonly isClosing: () => boolean;
  readonly state: () => AppState;
  readonly defaults: Readonly<ReturnType<typeof newChatDefaults>>;
  readonly guidelines: Readonly<ReturnType<typeof ashtrayGuidelines>>;
  readonly managedCi: Readonly<Pick<ManagedCi, "options" | "list" | "action">>;
}

type RequestHandlers<Method extends keyof AppRequests> = {
  [Key in Method]: (
    params: DeepReadonly<AppRequests[Key]["params"]>,
  ) => AppRequests[Key]["response"] | Promise<AppRequests[Key]["response"]>;
};

export type { RequestHandlers, RpcHost };
