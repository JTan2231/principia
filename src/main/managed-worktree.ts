import { commandError, runCommand } from "./telete-runtime";
import { commitPattern, commonDirectory, git, gitValue, selectedScope } from "./telete-project";
import { isMissingFile, writePrivateJson } from "./private-json";
import type { Attempt } from "./managed-attempt";
import type { DeepReadonly } from "#src/shared/readonly";
import type { ManagedCiScope } from "#src/shared/managed-ci";
import type { ProjectScope } from "./telete-project";
import type { TeleteQueue } from "./telete-status";
import { isDefined } from "#src/shared/optional";
import nodePath from "node:path";
import { queueCommand } from "./telete-status";
import { readConfig } from "./telete-config";
import { stat } from "node:fs/promises";

const cleanHead = async (worktree: string): Promise<string> => {
  if (await gitValue(worktree, "status", "--porcelain", "--untracked-files=all", "--ignore-submodules=none")) {
    throw new Error("The implementation worktree has uncommitted changes. Commit them before submitting CI.");
  }
  const commit = await gitValue(worktree, "rev-parse", "--verify", "HEAD^{commit}");
  if (!commitPattern.test(commit)) {
    throw new Error("The implementation worktree has no valid commit.");
  }
  return commit;
};

const exists = async (worktree: string): Promise<boolean> => {
  try {
    await stat(worktree);
    return true;
  } catch (error) {
    if (!isMissingFile(error)) {
      throw error;
    }
    return false;
  }
};

const retainedCommits = async (record: DeepReadonly<Attempt>, head: string): Promise<boolean> => {
  const primaryHead = await gitValue(record.primary, "rev-parse", "--verify", "HEAD^{commit}");
  const retained = await runCommand(git, ["merge-base", "--is-ancestor", head, primaryHead], { cwd: record.primary });
  if (retained.error) {
    return false;
  }
  const results = new Set([record.status.job?.resultingCommit, record.status.job?.releaseCommit]);
  const refs = await Promise.all(
    [...results]
      .filter((result) => isDefined(result) && result !== head)
      .map(async (result) =>
        gitValue(
          record.primary,
          "for-each-ref",
          "--format=%(refname)",
          `--contains=${result}`,
          "refs/heads",
          "refs/tags",
          "refs/telete/results",
          "refs/telete/releases",
        ),
      ),
  );
  return refs.every((ref) => ref !== "");
};

const removable = async (record: DeepReadonly<Attempt>): Promise<boolean> => {
  const { worktree, commit, clientId } = record.status;
  if ((await commonDirectory(worktree)) !== record.common) {
    return false;
  }
  if ((await gitValue(worktree, "symbolic-ref", "HEAD")) !== `refs/heads/principia-${clientId}`) {
    return false;
  }
  try {
    const head = await cleanHead(worktree);
    return head === commit && (await retainedCommits(record, head));
  } catch {
    return false;
  }
};

const cleanupWorktree = async (record: DeepReadonly<Attempt>): Promise<boolean> => {
  const { worktree } = record.status;
  if (!(await exists(worktree))) {
    return true;
  }
  if (!(await removable(record))) {
    return false;
  }
  const removed = await runCommand(git, ["worktree", "remove", "--", worktree], { cwd: record.primary });
  return !removed.error;
};

const primaryWorktree = async (repository: string): Promise<string> => {
  const registrations = await gitValue(repository, "worktree", "list", "--porcelain", "-z");
  const [first] = registrations.split("\0");
  if (first.startsWith("worktree ")) {
    return first.slice("worktree ".length);
  }
  return repository;
};

interface Implementation {
  readonly cwd: string;
  readonly threadId: string;
  readonly clientId: string;
  readonly scope: Readonly<ManagedCiScope>;
}

const createAttempt = async ({
  cwd,
  clientId,
  threadId,
  scope: selected,
}: Implementation): Promise<{ record: Attempt; config: Record<string, unknown> }> => {
  const scope = await selectedScope(cwd, selected);
  const common = await commonDirectory(scope.repository);
  const config = await readConfig(scope.config, common);
  const primary = await primaryWorktree(scope.repository);
  const worktree = nodePath.join(scope.worktreeParent, `principia-${clientId}`);
  return {
    config,
    record: {
      common,
      primary,
      scope,
      status: {
        actions: [],
        clientId,
        config: scope.config,
        created: Date.now(),
        endpoint: scope.endpoint,
        phase: "creating",
        repository: scope.repository,
        scope: scope.label,
        threadId,
        worktree,
      },
    },
  };
};

const preflightTimeout = 30_000;
const preflight = async (scope: Readonly<ProjectScope>): Promise<void> => {
  if (!isDefined(scope.preflight) || !scope.preflight) {
    return;
  }
  const result = await runCommand(scope.preflight, [scope.id, scope.config, scope.worktreeParent], {
    cwd: scope.repository,
    timeout: preflightTimeout,
  });
  if (result.error) {
    throw commandError(result, "The CI preflight command failed or timed out.");
  }
};

const createWorktree = async (
  record: DeepReadonly<Attempt>,
  queue: Readonly<TeleteQueue>,
  config: Readonly<Record<string, unknown>>,
): Promise<string> => {
  await preflight(record.scope);
  await writePrivateJson(queue.config, config);
  const { worktree } = record.status;
  const { value } = await queueCommand(queue, ["worktree", worktree], true);
  if (typeof value.commit !== "string" || !commitPattern.test(value.commit) || (await commonDirectory(worktree)) !== record.common) {
    throw new Error("Telete could not create the implementation checkout.");
  }
  return value.commit;
};

export { cleanHead, cleanupWorktree, createAttempt, createWorktree, type Implementation };
