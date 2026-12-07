import type { DeepReadonly } from "#src/shared/readonly";
import type { ManagedCiSummary } from "#src/shared/managed-ci";
import type { ProjectScope } from "./telete-project";

interface Attempt {
  status: ManagedCiSummary;
  scope: ProjectScope;
  common: string;
  primary: string;
  base?: string;
  prepared?: boolean;
  env?: Record<string, string>;
  submissionStarted?: boolean;
  submissionStartedAt?: number;
  preparationFailed?: boolean;
  cleanupComplete?: boolean;
}

const message = (error: unknown): string => {
  if (error instanceof Error) {
    return error.message;
  }
  return "Managed CI could not complete the operation.";
};

const updateStatus = (record: Attempt, patch: DeepReadonly<Partial<ManagedCiSummary>>): void => {
  record.status = { ...record.status, ...patch };
};

export { message, updateStatus, type Attempt };
