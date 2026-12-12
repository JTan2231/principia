import { readRegular } from "../../src/filesystem/read";
import { join } from "node:path";
import { originFile } from "../../src/profile/locations";
import type { SearchResult } from "./search";

interface Origin {
  deviceId?: string;
  requesterId?: string;
  profileId?: string;
}
async function read(path: string) {
  try {
    return (await readRegular(path)).toString("utf8");
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") return;
    throw error;
  }
}
async function origin(path: string): Promise<Origin> {
  const content = await read(path);
  if (!content) return {};
  const { deviceId, requesterId, profileId } = JSON.parse(content);
  return { deviceId, requesterId, profileId };
}
export async function withOrigins(profile: string, results: readonly SearchResult[]) {
  const profileId = await read(join(profile, "owner-id"));
  return Promise.all(
    results.map(async (result) => {
      if (result.kind === "draft" || !result.threadId) return result;
      const chat = await origin(originFile(profile, "chat", result.threadId));
      const turn = result.turnId
        ? await origin(originFile(profile, "turn", result.threadId, result.turnId))
        : chat;
      return {
        ...result,
        profileId: turn.profileId ?? chat.profileId ?? profileId,
        deviceId: turn.deviceId ?? chat.deviceId,
        initiatorId: chat.requesterId,
        requesterId: turn.requesterId,
      };
    }),
  );
}
