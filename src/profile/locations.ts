// These definitions are also copied with the read-only CLI and MCP tools.
import { createHash } from "node:crypto";
import nodePath from "node:path";

const digest = (id: string): string => createHash("sha256").update(id).digest("hex");
const codexDirectory = (profile: string): string => nodePath.join(profile, "codex");
const managedDirectory = (profile: string): string => nodePath.join(profile, "managed-ci");
const ashtrayChatsDirectory = (profile: string): string => nodePath.join(profile, "ashtray-chats");
const ashtrayChatPath = (profile: string, id: string): string => nodePath.join(ashtrayChatsDirectory(profile), `${digest(id)}.json`);
const discussionsPath = (profile: string): string => nodePath.join(profile, "draft-discussions.json");
const ashtrayDirectory = (profile: string): string => nodePath.join(profile, "ashtray");
const ashtrayScopePattern = /^(?:workspace|[a-f0-9]{64})$/u;
const ashtrayScope = (projectId?: string | null): string => {
  if (typeof projectId === "string") { return digest(projectId); }
  return "workspace";
};
const ashtrayStore = (profile: string, projectId: string | null): string =>
  nodePath.join(ashtrayDirectory(profile), ashtrayScope(projectId));

const digestLength = 16;
const prefixLength = 37;
const firstCharacter = 1;
const namePattern = "^[a-z0-9][a-z0-9_-]{0,63}$";
const profileFile = /^[a-f0-9]{64}\.json$/u;
const savedFile = /^[a-z0-9][a-z0-9_-]{0,63}\.json$/u;
const savedDigest = new RegExp(`^principia-[a-z0-9][a-z0-9_-]{0,${prefixLength - firstCharacter}}-([a-f0-9]{${digestLength}})$`, "u");
const threadDigest = (id: string): string => digest(id).slice(0, digestLength);
const recordName = (name: string, key: string): string => `principia-${name.slice(0, prefixLength)}-${threadDigest(key)}`;

const activeJobsDirectory = (profile: string): string => nodePath.join(profile, "active-jobs");
const endpointName = /^[a-f0-9-]{36}\.json$/u;
const socketPrefix = "/tmp/principia-jobs-";
const socketName = "jobs.sock";
const socketPath = /^\/tmp\/principia-jobs-[a-zA-Z0-9_-]+\/jobs\.sock$/u;

const originFile = (profile: string, kind: string, ...ids: readonly string[]): string =>
  nodePath.join(profile, "device-origins", kind, `${digest(JSON.stringify(ids))}.json`);

export {
  activeJobsDirectory, ashtrayChatPath, ashtrayChatsDirectory, ashtrayDirectory, ashtrayScope, ashtrayScopePattern, ashtrayStore,
  codexDirectory, digest, digestLength,
  discussionsPath, endpointName, managedDirectory, namePattern, originFile, profileFile, recordName, savedDigest, savedFile, socketName, socketPath,
  socketPrefix, threadDigest,
};
