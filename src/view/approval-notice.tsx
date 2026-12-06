import { ChatTitle } from "./chat-title";
import type { ChatWorkspace } from "./use-chat-workspace";
import { Markdown } from "./markdown";
import type React from "react";
import { hasText } from "#src/shared/text";
import { labels } from "./labels";

const approvalTitle = {
  command: "Allow this command?",
  file: "Allow these file changes?",
  network: "Allow network access?",
  terminal: "Send this input to the terminal?",
};

const ApprovalNotice = ({ workspace }: { readonly workspace: ChatWorkspace }) : React.ReactNode  => {
  const { actions, connection, delivery, feeds, navigation } = workspace;
const { live, chats } = feeds;
const approvalGeneration = ((live?.approvals?.length ?? 0) > 0) ? live :
    connection.generations.find(generation => ((generation.approvals?.length ?? 0) > 0));
const [approval] = approvalGeneration?.approvals ?? [];
  if (!approval || !approvalGeneration) {return null;}
  const { answeringApprovals, stoppingThreads, respondToApproval } = delivery;
const threadId = approvalGeneration.threadId ?? undefined;
const approvalChat = hasText(threadId) && threadId !== navigation.selectedId ? chats.find(item => item.id === threadId) : undefined;
const approvalBusy = answeringApprovals.has(approval.id) || approvalGeneration.phase === "stopping" ||
    (hasText(threadId) && stoppingThreads.has(threadId));

  return <section className="approval-request" aria-label="Codex approval request" key={approval.id}>
    <h2><output>{approvalTitle[approval.kind]}</output></h2>
    {approvalGeneration !== live && <p>
      {approvalChat ? <ChatTitle chat={approvalChat} /> : "Another chat"}{labels.waitingForApproval}</p>}
    {approval.delegated === true && <p>{labels.delegatedApproval}</p>}
    {hasText(approval.reason) && <Markdown text={approval.reason} openLink={actions.openChatLink} />}
    <pre>{approval.detail}</pre>
    {hasText(approval.cwd) && <p>{labels.workingDirectory}<code>{approval.cwd}</code></p>}
    <div className="approval-actions">
      <button type="button" className="secondary-button" disabled={approvalBusy}
        onClick={() => { void respondToApproval(threadId, approval.id, "decline"); }}>{labels.decline}</button>
      <button type="button" className="primary-button" disabled={approvalBusy}
        onClick={() => { void respondToApproval(threadId, approval.id, "accept"); }}>{labels.approveOnce}</button>
    </div>
  </section>;
};

export { ApprovalNotice };
