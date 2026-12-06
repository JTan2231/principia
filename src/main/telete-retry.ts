import type { DeepReadonly } from "#src/shared/readonly";
import type { ManagedCiJob } from "#src/shared/managed-ci";
import type { TeleteQueue } from "./telete-status";
import { isDefined } from "#src/shared/optional";
import { jobStatus } from "./telete-status";

interface RetryMember {
  readonly id: string;
  readonly members: readonly (string | undefined)[];
  readonly retryId: string;
}
const memberRadius = 2;
const missingPosition = -1;
const fallbackMembers = 4;
const endOffset = 3;

const nearbyMembers = (members: readonly (string | undefined)[], index: number): (string | undefined)[] => {
  if (index === missingPosition) {
    return members.slice(0, fallbackMembers);
  }
  return members.slice(Math.max(0, index - memberRadius), index + endOffset);
};

const findRetry = async (queue: Readonly<TeleteQueue>, ids: readonly string[], original: string): Promise<ManagedCiJob | undefined> => {
  const results = await Promise.allSettled(ids.map(async (id) => jobStatus(queue, id)));
  for (const result of results) {
    if (result.status === "fulfilled" && result.value.retryOf === original) {
      return result.value.job;
    }
  }
  // oxlint-disable-next-line no-undefined -- The caller searches nearby members when the exact member is absent.
  return undefined;
};

const requireRetry = (found: DeepReadonly<ManagedCiJob> | undefined): ManagedCiJob => {
  if (!found) {
    throw new Error("Telete’s linked retry member is no longer available.");
  }
  return found;
};

const retryMember = async (
  queue: Readonly<TeleteQueue>,
  { id, members, retryId }: RetryMember,
  retryMembers: readonly (string | undefined)[],
): Promise<ManagedCiJob> => {
  const index = members.indexOf(id);
  const next = retryMembers[index];
  if (isDefined(next) && next !== retryId) {
    const found = await findRetry(queue, [next], id);
    if (found) {
      return found;
    }
  }
  // Compacted releases can lose earlier member markers and shift the reported positions.
  const nearby = nearbyMembers(retryMembers, index).filter(
    (member): member is string => isDefined(member) && member !== next && member !== retryId,
  );
  return requireRetry(await findRetry(queue, nearby, id));
};

const linkedRetry = async (queue: Readonly<TeleteQueue>, { id, members, retryId }: RetryMember): Promise<ManagedCiJob> => {
  const retry = await jobStatus(queue, retryId);
  if (retry.retryOf === id) {
    return retry.job;
  }
  return retryMember(queue, { id, members, retryId }, retry.members);
};
export { linkedRetry };
