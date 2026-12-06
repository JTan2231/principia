import type { ManagedCiOptions } from "./snapshots";
import type { ManagedCiScope } from "#src/shared/managed-ci";
import type { PermissionMode } from "#src/shared/rpc";
import type { RevisionControls } from "./ashtray-review";

interface DraftActionProps {
  readonly threadId: string;
  readonly review: RevisionControls;
  readonly stopThreadId: string | null | undefined;
  readonly stopping: boolean;
  readonly comments: string;
  readonly canChooseAccess: boolean;
  readonly permissions: PermissionMode;
  readonly permissionLabels: Readonly<Record<PermissionMode, string>>;
  readonly canApprove: boolean;
  readonly approveAgain: boolean;
  readonly onStop: (threadId: string) => Promise<void>;
  readonly onApprove: (threadId: string, scope?: Readonly<ManagedCiScope>) => Promise<void>;
  readonly ciOptions?: ManagedCiOptions | null;
  readonly ciError?: string;
  readonly ciLoading: boolean;
  readonly onChangeComments: (threadId: string, comments: string) => void;
  readonly onChangePermissions: (permissions: string) => void;
}

export type { DraftActionProps };
