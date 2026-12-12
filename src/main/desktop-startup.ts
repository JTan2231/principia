import { chatPermissions, chatSpeeds, chatStartingSettings } from "./chat-preferences";
import type { AppEvent } from "#src/shared/rpc";
import { CodexService } from "#src/codex/service";
import type { DeepReadonly } from "#src/shared/readonly";
import type { RpcHost } from "./rpc-host";
import { ashtrayChats } from "./ashtray-chats";
import { draftDiscussions } from "./draft-discussions";
import { isMissingFile } from "#src/filesystem/directories";
import { prepareProfile } from "./profile";
import { verifyCodexPackage } from "./pin";

interface Startup {
  readonly teleteBinDir: () => Promise<string>;
  readonly owner: string;
  readonly onJobsChanged: () => void;
  readonly binaryDirectory: string;
  readonly dataDirectory: string;
  readonly host: Pick<RpcHost, "guidelines" | "images" | "instructions" | "isClosing">;
  readonly managedCi: NonNullable<ConstructorParameters<typeof CodexService>[0]["managedCi"]>;
  readonly openSignInUrl: (url: string) => void;
  readonly publish: (event: DeepReadonly<AppEvent>) => void;
  readonly searchDirectory: string;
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
    // Telete Activity reports package failures independently of the Codex connection.
    const [profile, teleteBinDir] = await Promise.all([prepareProfile(startup.dataDirectory, startup.searchDirectory), startup.teleteBinDir().catch(() => {
      // Chat remains available while the private Telete runtime is unavailable.
    }), startup.host.images.videos.initialize()]);
    if (!startup.host.isClosing()) {
      return new CodexService(
        {
          ...profile,
          ashtray: ashtrayChats(startup.dataDirectory),
          binary,
          chatPermissions: chatPermissions(startup.dataDirectory),
          chatSpeeds: chatSpeeds(startup.dataDirectory),
          chatStartingSettings: chatStartingSettings(startup.dataDirectory),
          draftDiscussions: draftDiscussions(startup.dataDirectory),
          images: startup.host.images,
          managedCi: startup.managedCi,
          onJobsChanged: startup.onJobsChanged,
          openSignInUrl: startup.openSignInUrl,
          owner: startup.owner,
          readAshtrayGuidelines: startup.host.guidelines.read,
          readProjectInstructions: startup.host.instructions.read,
          ...(typeof teleteBinDir === "string" && { teleteBinDir }),
        },
        startup.publish,
      );
    }
  }
  // oxlint-disable-next-line no-undefined -- Closing during startup leaves the service absent.
  return undefined;
};

export { codexDirectory } from "#src/profile/locations";
export { ChatImages } from "./chat-images";
export { connectService, startupError };
