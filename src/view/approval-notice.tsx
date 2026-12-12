import { ChatTitle } from "./chat-title";
import type { ChatWorkspace } from "./use-chat-workspace";
import { DeviceLabel } from "#devices/view";
import { Markdown } from "./markdown";
import React from "react";
import { hasText } from "#src/shared/text";
import { labels } from "./labels";

const approvalTitle = {
  command: "Allow this command?",
  file: "Allow these file changes?",
  network: "Allow network access?",
  terminal: "Send this input to the terminal?",
};

const useApprovalActions = (delivery: ChatWorkspace["delivery"], approvalGeneration?: ChatWorkspace["connection"]["generations"][number]): { readonly accept: () => void; readonly decline: () => void } => {
  const { respondToApproval } = delivery;
  const approval = approvalGeneration?.approvals?.at(0);
  const threadId = approvalGeneration?.threadId;
  const accept = React.useCallback(() => { if (approval) { void respondToApproval(threadId, approval.id, "accept"); } }, [approval, respondToApproval, threadId]);

  const decline = React.useCallback(() => { if (approval) { void respondToApproval(threadId, approval.id, "decline"); } }, [approval, respondToApproval, threadId]);

  return { accept, decline };
};

type Generation = ChatWorkspace["connection"]["generations"][number];
const pendingApproval = (live: Generation | undefined, generations: readonly Generation[]): Generation | undefined => {

  if ((live?.approvals?.length ?? 0) > 0) { return live; }
  return generations.find(generation => (generation.approvals?.length ?? 0) > 0);
};

const ApprovalNotice = ({ workspace }: { readonly workspace: ChatWorkspace }): React.ReactNode => {
  const { connection, delivery, feeds: { live, chats }, navigation } = workspace;
  const approvalGeneration = pendingApproval(live, connection.generations);
  const approval = approvalGeneration?.approvals?.at(0);
  const { accept, decline } = useApprovalActions(delivery, approvalGeneration);
  if (!approval || !approvalGeneration) { return false; }
  const approvalChat = chats.find(item => item.id === approvalGeneration.threadId && item.id !== navigation.selectedId);
  const approvalBusy = delivery.answeringApprovals.has(approval.id) || approvalGeneration.phase === "stopping" ||
    (hasText(approvalGeneration.threadId) && delivery.stoppingThreads.has(approvalGeneration.threadId));

  const approvalActions = <div className="approval-actions">
    <button type="button" className="secondary-button" disabled={approvalBusy}
      onClick={decline}>{labels.decline}</button>
    <button type="button" className="primary-button" disabled={approvalBusy}
      onClick={accept}>{labels.approveOnce}</button>
  </div>;
  return <section className="approval-request" aria-label="Codex approval request" key={approval.id}>
    <h2>{hasText(approvalGeneration.threadId) && <DeviceLabel id={approvalGeneration.threadId} />}<output>{approvalTitle[approval.kind]}</output></h2>
    {approvalGeneration !== live && <p>{approvalChat && <ChatTitle chat={approvalChat} />}{!approvalChat && "Another chat"}{labels.waitingForApproval}</p>}
    {approval.delegated === true && <p>{labels.delegatedApproval}</p>}
    {hasText(approval.reason) && <Markdown text={approval.reason} openLink={workspace.actions.openChatLink} />}
    <pre>{approval.detail}</pre>
    {hasText(approval.cwd) && <p>{labels.workingDirectory}<code>{approval.cwd}</code></p>}
    {approvalActions}
  </section>;
};

export { ApprovalNotice };
