import { ChatTitle } from "./ChatTitle";
import { Icon } from "./Icon";
import { Markdown } from "./Markdown";
import type { ChatWorkspace } from "./use-chat-workspace";

const approvalTitle = {
  command: "Allow this command?",
  file: "Allow these file changes?",
  network: "Allow network access?",
  terminal: "Send this input to the terminal?",
};

export function WorkspaceNotices({ workspace }: { workspace: ChatWorkspace }) {
  const { actions, connection, delivery, navigation, settings } = workspace;
  const { actionError, setActionError } = actions;
  const { selectedId } = navigation;
  const { defaultsError, retryDefaults } = settings;
  const responseError = selectedId ? delivery.responseErrors.get(selectedId) : undefined;
  const blockingNotice = actionError ?? responseError ?? connection.appState.error;
  return <>
    {blockingNotice && <div className="workspace-notice" role="alert">
      <Icon name="alert" size={18} />
      <span>{blockingNotice}</span>
      {Boolean(actionError ?? responseError) && <button type="button" className="icon-button"
        aria-label="Dismiss error" onClick={() => {
          if (actionError) setActionError(null);
          else if (selectedId) delivery.setResponseError(selectedId);
        }}>
        <Icon name="close" size={16} />
      </button>}
    </div>}
    {defaultsError && <div className="workspace-notice" role="alert">
      <Icon name="alert" size={18} />
      <span>{defaultsError}</span>
      <button type="button" className="text-button" onClick={retryDefaults}>Retry</button>
    </div>}
    <ApprovalNotice workspace={workspace} />
  </>;
}

function ApprovalNotice({ workspace }: { workspace: ChatWorkspace }) {
  const { actions, connection, delivery, feeds, navigation } = workspace;
  const { live, chats } = feeds;
  const approvalGeneration = (live?.approvals?.length ?? 0) > 0 ? live :
    connection.generations.find(generation => (generation.approvals?.length ?? 0) > 0);
  const approval = approvalGeneration?.approvals?.[0];
  if (!approval) return null;
  const { answeringApprovals, stoppingThreads, respondToApproval } = delivery;
  const threadId = approvalGeneration.threadId ?? undefined;
  const approvalChat = threadId && threadId !== navigation.selectedId ? chats.find(item => item.id === threadId) : undefined;
  const approvalBusy = answeringApprovals.has(approval.id) || approvalGeneration.phase === "stopping" ||
    Boolean(threadId && stoppingThreads.has(threadId));

  return <section className="approval-request" aria-label="Codex approval request" key={approval.id}>
    <h2><output>{approvalTitle[approval.kind]}</output></h2>
    {approvalGeneration !== live && <p>
      {approvalChat ? <ChatTitle chat={approvalChat} /> : "Another chat"} is waiting for approval.
    </p>}
    {approval.delegated === true && <p>Requested by a delegated agent.</p>}
    {approval.reason && <Markdown text={approval.reason} openLink={actions.openChatLink} />}
    <pre>{approval.detail}</pre>
    {approval.cwd && <p>Working directory <code>{approval.cwd}</code></p>}
    <div className="approval-actions">
      <button type="button" className="secondary-button" disabled={approvalBusy}
        onClick={() => { void respondToApproval(threadId, approval.id, "decline"); }}>Decline</button>
      <button type="button" className="primary-button" disabled={approvalBusy}
        onClick={() => { void respondToApproval(threadId, approval.id, "accept"); }}>Approve once</button>
    </div>
  </section>;
}
