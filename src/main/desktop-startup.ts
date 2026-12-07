import type { AppEvent } from "#src/shared/rpc";
import { CodexService } from "#src/codex/service";
import type { DeepReadonly } from "#src/shared/readonly";
import type { RpcHost } from "./rpc-host";
import { ashtrayChats } from "./ashtray-chats";
import { chatPermissions } from "./chat-permissions";
import { draftDiscussions } from "./draft-discussions";
import { isMissingFile } from "./private-json";
import { prepareProfile } from "./profile";
import { verifyCodexPackage } from "./pin";

interface Startup {
  readonly binaryDirectory: string;
  readonly dataDirectory: string;
  readonly host: Pick<RpcHost, "guidelines" | "images" | "instructions" | "isClosing">;
  readonly managedCi: NonNullable<ConstructorParameters<typeof CodexService>[0]["managedCi"]>;
  readonly openSignInUrl: (url: string) => void;
  readonly publish: (event: DeepReadonly<AppEvent>) => void;
}

const startupError = (error: unknown): string => {
  if (isMissingFile(error)) {
    return "The pinned Codex package is missing. Run bun run codex:prepare, then rebuild the app.";
  }
  if (error instanceof Error) {
    return error.message;
  }
  return "Could not start Codex.";
};

const connectService = async (startup: Startup): Promise<CodexService | undefined> => {
  const binary = await verifyCodexPackage(startup.binaryDirectory);
  if (!startup.host.isClosing()) {
    const profile = await prepareProfile(startup.dataDirectory);
    if (!startup.host.isClosing()) {
      return new CodexService(
        {
          ...profile,
          ashtray: ashtrayChats(startup.dataDirectory),
          binary,
          chatPermissions: chatPermissions(startup.dataDirectory),
          draftDiscussions: draftDiscussions(startup.dataDirectory),
          images: startup.host.images,
          managedCi: startup.managedCi,
          openSignInUrl: startup.openSignInUrl,
          readAshtrayGuidelines: startup.host.guidelines.read,
          readProjectInstructions: startup.host.instructions.read,
        },
        startup.publish,
      );
    }
  }
  // oxlint-disable-next-line no-undefined -- Closing during startup leaves the service absent.
  return undefined;
};

export { ChatImages } from "./chat-images";
export { connectService, startupError };
