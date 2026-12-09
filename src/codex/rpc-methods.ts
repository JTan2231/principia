import type { CancelLoginAccountParams } from "./generated/v2/CancelLoginAccountParams";
import type { CancelLoginAccountResponse } from "./generated/v2/CancelLoginAccountResponse";
import type { CollaborationMode } from "./generated/CollaborationMode";
import type { GetAccountParams } from "./generated/v2/GetAccountParams";
import type { GetAccountResponse } from "./generated/v2/GetAccountResponse";
import type { InitializeParams } from "./generated/InitializeParams";
import type { InitializeResponse } from "./generated/InitializeResponse";
import type { LoginAccountParams } from "./generated/v2/LoginAccountParams";
import type { LoginAccountResponse } from "./generated/v2/LoginAccountResponse";
import type { LogoutAccountResponse } from "./generated/v2/LogoutAccountResponse";
import type { ProjectCreateParams } from "./generated/v2/ProjectCreateParams";
import type { ProjectCreateResponse } from "./generated/v2/ProjectCreateResponse";
import type { ProjectListParams } from "./generated/v2/ProjectListParams";
import type { ProjectListResponse } from "./generated/v2/ProjectListResponse";
import type { ProjectReadParams } from "./generated/v2/ProjectReadParams";
import type { ProjectReadResponse } from "./generated/v2/ProjectReadResponse";
import type { RateLimitWindow } from "./generated/v2/RateLimitWindow";
import type { ThreadArchiveParams } from "./generated/v2/ThreadArchiveParams";
import type { ThreadArchiveResponse } from "./generated/v2/ThreadArchiveResponse";
import type { ThreadDeleteParams } from "./generated/v2/ThreadDeleteParams";
import type { ThreadDeleteResponse } from "./generated/v2/ThreadDeleteResponse";
import type { ThreadForkParams } from "./generated/v2/ThreadForkParams";
import type { ThreadForkResponse } from "./generated/v2/ThreadForkResponse";
import type { ThreadItem } from "./generated/v2/ThreadItem";
import type { ThreadListParams } from "./generated/v2/ThreadListParams";
import type { ThreadListResponse } from "./generated/v2/ThreadListResponse";
import type { ThreadReadParams } from "./generated/v2/ThreadReadParams";
import type { ThreadReadResponse } from "./generated/v2/ThreadReadResponse";
import type { ThreadResumeParams } from "./generated/v2/ThreadResumeParams";
import type { ThreadResumeResponse } from "./generated/v2/ThreadResumeResponse";
import type { ThreadRevertParams } from "./generated/v2/ThreadRevertParams";
import type { ThreadRevertResponse } from "./generated/v2/ThreadRevertResponse";
import type { ThreadSetNameParams } from "./generated/v2/ThreadSetNameParams";
import type { ThreadSetNameResponse } from "./generated/v2/ThreadSetNameResponse";
import type { ThreadStartParams } from "./generated/v2/ThreadStartParams";
import type { ThreadStartResponse } from "./generated/v2/ThreadStartResponse";
import type { ThreadTurnsListParams } from "./generated/v2/ThreadTurnsListParams";
import type { ThreadTurnsListResponse } from "./generated/v2/ThreadTurnsListResponse";
import type { ThreadUnarchiveParams } from "./generated/v2/ThreadUnarchiveParams";
import type { ThreadUnarchiveResponse } from "./generated/v2/ThreadUnarchiveResponse";
import type { ThreadUnsubscribeParams } from "./generated/v2/ThreadUnsubscribeParams";
import type { ThreadUnsubscribeResponse } from "./generated/v2/ThreadUnsubscribeResponse";
import type { TurnInterruptParams } from "./generated/v2/TurnInterruptParams";
import type { TurnInterruptResponse } from "./generated/v2/TurnInterruptResponse";
import type { TurnStartParams } from "./generated/v2/TurnStartParams";
import type { TurnStartResponse } from "./generated/v2/TurnStartResponse";

interface RateLimitSnapshot {
  readonly limitId: string | null;
  readonly limitName: string | null;
  readonly primary: Readonly<RateLimitWindow> | null;
  readonly secondary: Readonly<RateLimitWindow> | null;
}

interface Methods {
  initialize: [InitializeParams, InitializeResponse];
  "account/read": [GetAccountParams, GetAccountResponse];
  "account/rateLimits/read": [
    undefined,
    {
      readonly rateLimits: RateLimitSnapshot;
      readonly rateLimitsByLimitId: Readonly<Record<string, RateLimitSnapshot>> | null;
    },
  ];
  "account/login/start": [Extract<LoginAccountParams, { type: "chatgpt" }>, LoginAccountResponse];
  "account/login/cancel": [CancelLoginAccountParams, CancelLoginAccountResponse];
  "account/logout": [undefined, LogoutAccountResponse];
  "configRequirements/read": [
    undefined,
    {
      requirements: { featureRequirements: Record<string, boolean> | null } | null;
      supportsIndependentSpeedModes?: boolean | null;
    },
  ];
  "model/list": [
    { cursor?: string; limit: number; includeHidden: boolean },
    {
      data: {
        model: string;
        displayName: string;
        isDefault: boolean;
        inputModalities: string[];
        defaultReasoningEffort: string;
        serviceTiers?: { id: string }[];
        supportedReasoningEfforts?: { reasoningEffort: string }[];
      }[];
      nextCursor: string | null;
    },
  ];
  "project/list": [ProjectListParams, ProjectListResponse];
  "project/read": [ProjectReadParams, ProjectReadResponse];
  "project/create": [ProjectCreateParams, ProjectCreateResponse];
  "thread/list": [ThreadListParams, ThreadListResponse];
  "thread/loaded/list": [{ cursor?: string; limit: number }, { data: string[]; nextCursor: string | null }];
  "thread/read": [ThreadReadParams, ThreadReadResponse];
  "thread/start": [ThreadStartParams & { projectId?: string | null; environments?: [] }, ThreadStartResponse];
  "thread/resume": [ThreadResumeParams, ThreadResumeResponse];
  "thread/items/list": [
    { threadId: string; turnId: string; cursor?: string; limit: number; sortDirection: "asc" },
    { data: { item: ThreadItem }[]; nextCursor: string | null },
  ];
  "thread/turns/list": [ThreadTurnsListParams, ThreadTurnsListResponse];
  "thread/name/set": [ThreadSetNameParams, ThreadSetNameResponse];
  "thread/archive": [ThreadArchiveParams, ThreadArchiveResponse];
  "thread/unarchive": [ThreadUnarchiveParams, ThreadUnarchiveResponse];
  "thread/unsubscribe": [ThreadUnsubscribeParams, ThreadUnsubscribeResponse];
  "thread/delete": [ThreadDeleteParams, ThreadDeleteResponse];
  "thread/fork": [ThreadForkParams, ThreadForkResponse];
  "thread/revert": [ThreadRevertParams, ThreadRevertResponse];
  "turn/start": [TurnStartParams & { collaborationMode?: CollaborationMode; environments?: [] }, TurnStartResponse];
  "turn/interrupt": [TurnInterruptParams, TurnInterruptResponse];
}

export type { Methods };
