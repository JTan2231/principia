import type { ApprovalItem, Params, ServerRequest, Submission } from "./service-types";
import type { ApprovalRequest } from "#src/shared/rpc";
import type { DeepReadonly } from "#src/shared/readonly";
import type { ItemNotification } from "./notifications";
import type { Options } from "./turn-event-options";
import type { SubmissionLookup } from "./submission-lookup";
import { isObject } from "./rpc-requests";
import { makeApprovalRequest } from "./turn-approvals";
import { optional } from "./protocol-fields";

const visibleApprovals = ({ approvals }: Submission): readonly ApprovalRequest[] | undefined => {
  if (approvals && approvals.size > 0) {
    return [...approvals.values()].map(({ request }: { readonly request: DeepReadonly<ApprovalRequest> }) => request);
  }
  return optional();
};

const approvalItem = (
  submission: Submission,
  { threadId, turnId, itemId }: Readonly<{ threadId: string; turnId: string; itemId: unknown }>,
): ApprovalItem | undefined => {
  if (typeof itemId === "string") {
    return submission.approvalItems?.get(`${threadId}/${turnId}/${itemId}`);
  }
  return optional();
};

type ConfirmRoot = (submission: Submission, turnId: string) => void;

class ApprovalEvents {
  private readonly confirmRoot: ConfirmRoot;
  private readonly options: Options;
  private readonly lookup: Readonly<SubmissionLookup>;

  // oxlint-disable-next-line typescript/prefer-readonly-parameter-types -- The service owns live session state.
  public constructor(options: Options, lookup: Readonly<SubmissionLookup>, confirmRoot: ConfirmRoot) {
    this.confirmRoot = confirmRoot;
    this.options = options;
    this.lookup = lookup;
  }

  public recordItem(submission: Submission | undefined, { threadId, turnId, item }: ItemNotification, completed: boolean): void {
    const approvalItems = (submission ?? this.lookup.delegatedSubmission(threadId, turnId))?.approvalItems;
    if (approvalItems && (item.type === "commandExecution" || item.type === "fileChange")) {
      const key = `${threadId}/${turnId}/${item.id}`;
      if (completed) {
        approvalItems.delete(key);
      } else {
        approvalItems.set(key, item);
      }
    }
  }

  public respond({ id, decision }: Params<"respondToApproval">): void {
    const submission = [...this.options.conversation.submissions.values()].find((current) => current.approvals?.has(id) === true);
    const approvals = submission?.approvals;
    const pending = approvals?.get(id);
    if (!submission || !approvals || !pending || !this.acceptsApprovals(submission.clientId)) {
      throw new Error("This approval request is no longer pending.");
    }
    pending.message.respond({ result: { decision } });
    approvals.delete(id);
    this.updateApprovals(submission);
  }

  public request(message: ServerRequest): boolean {
    if (message.method !== "item/commandExecution/requestApproval" && message.method !== "item/fileChange/requestApproval") {
      return false;
    }
    const { params } = message;
    if (!isObject(params) || typeof params.threadId !== "string" || typeof params.turnId !== "string") {
      return false;
    }
    const { threadId, turnId } = params;
    const root = this.lookup.rootSubmission(threadId, turnId);
    if (root) {
      this.confirmRoot(root, turnId);
    }
    return this.requestForTurn(message, { root, threadId, turnId }, params);
  }

  private requestForTurn(
    message: ServerRequest,
    { root, threadId, turnId }: { readonly root?: Submission; readonly threadId: string; readonly turnId: string },
    params: Readonly<Record<string, unknown>>,
  ): boolean {
    const submission = root ?? this.lookup.delegatedSubmission(threadId, turnId);
    if (!submission?.approvals || !this.acceptsApprovals(submission.clientId)) {
      return false;
    }

    const request = makeApprovalRequest(message.method, params, approvalItem(submission, { itemId: params.itemId, threadId, turnId }));
    if (!request) {
      return false;
    }
    submission.approvals.set(request.id, { message, request: { ...request, ...(!root && { delegated: true }) }, threadId, turnId });
    this.updateApprovals(submission);
    return true;
  }

  private acceptsApprovals(clientId: string): boolean {
    const phase = this.options.conversation.getGeneration(clientId)?.phase;
    return phase === "sending" || phase === "running";
  }

  public resolve(params: Readonly<Record<string, unknown>>): void {
    const scopedToThread = Boolean(params.threadId);
    for (const submission of this.options.conversation.submissions.values()) {
      for (const [id, pending] of submission.approvals ?? []) {
        if (pending.message.id === params.requestId && (!scopedToThread || pending.threadId === params.threadId)) {
          submission.approvals?.delete(id);
          this.updateApprovals(submission);
          return;
        }
      }
    }
  }

  public clearDelegated(submission: Submission, threadId: string, turnId: string): void {
    let cleared = false;
    for (const [id, approval] of submission.approvals ?? []) {
      if (approval.threadId === threadId && approval.turnId === turnId) {
        submission.approvals?.delete(id);
        cleared = true;
      }
    }
    if (cleared) {
      this.updateApprovals(submission);
    }
  }

  private updateApprovals(submission: Submission): void {
    this.options.conversation.patchGeneration(submission.clientId, {
      approvals: visibleApprovals(submission),
    });
  }
}

export { ApprovalEvents };
