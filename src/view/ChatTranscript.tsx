import type { ChatTurn } from "../shared/rpc";
import { AshtrayDraftFooter } from "./AshtrayChat";
import { ActivityRow, ActivityStatus, RevisionActivity } from "./ConversationActivity";
import { Icon } from "./Icon";
import { Markdown } from "./Markdown";
import type { ChatConfirmation } from "./chat-commands";
import type { ChatWorkspace } from "./use-chat-workspace";
import { newDraftKey } from "./use-workspace-navigation";

type TranscriptProps = {
  workspace: ChatWorkspace;
  openConfirmation: ChatConfirmation["openConfirmation"];
};

function TranscriptTurn({ turn, workspace, openConfirmation }: TranscriptProps & { turn: ChatTurn }) {
  const { isAshtray, generating, canCompose } = workspace.conversation;
  const { selected } = workspace.navigation;
  const { activeChat } = workspace.feeds;
  const { ready } = workspace.connection;
  const { busy, openChatLink } = workspace.actions;
  const savedChat = Boolean(activeChat);
  const canChangeTurn = !isAshtray && selected !== null && savedChat && !selected.archived && ready &&
    !generating && !busy && turn.status !== "inProgress" && turn.id !== "starting";
  const revertible = canChangeTurn && activeChat?.historyMode === "paginated";
  const editable = canChangeTurn && canCompose;
  const hasResponse = turn.messages.some(message => message.kind === "assistant");
  return <article className="turn" aria-label="Conversation turn">
    {turn.messages.map(message => message.kind === "activity"
      ? <ActivityRow key={message.id} message={message} />
      : message.kind === "user" ? <div key={message.id} className="message message-user">
        <div className="user-content">
          <div className="message-role">You</div>
          <Markdown className="message-text user-bubble" text={message.text} openLink={openChatLink} lineBreaks />
          {(editable || revertible) && <div className="message-actions">
            {editable && <button type="button" className="icon-button" aria-label="Edit message in a new chat"
              title="Edit message in a new chat"
              onClick={() => openConfirmation({ type: "branch", chat: selected, turnId: turn.id }, message.text)}>
              <Icon name="branch" size={16} />
            </button>}
            {editable && hasResponse && <button type="button" className="icon-button"
              aria-label="Regenerate reply in a new chat" title="Regenerate reply in a new chat"
              onClick={() => openConfirmation({
                type: "branch", chat: selected, turnId: turn.id, regenerate: true,
              }, message.text)}>
              <Icon name="regenerate" size={16} />
            </button>}
            {revertible && <button type="button" className="icon-button" aria-label="Remove this turn and later turns"
              title="Remove this turn and later turns" onClick={() => openConfirmation({
                type: "revert", chat: selected, turnId: turn.id,
              })}>
              <Icon name="revert" size={16} />
            </button>}
          </div>}
        </div>
      </div>
      : <div key={message.id} className="message message-assistant">
        <span className="assistant-mark"><Icon name="brand" size={17} /></span>
        <div className="assistant-content">
          <div className="message-role">Codex</div>
          <Markdown className="message-text" text={message.text} openLink={openChatLink} />
        </div>
      </div>)}
    {turn.status === "interrupted" && <p className="turn-state">Response stopped</p>}
    {turn.status === "failed" && <p className="turn-state">Response incomplete</p>}
  </article>;
}

function TranscriptTurns({ workspace, openConfirmation }: TranscriptProps) {
  const { turns, ashtrayDraft, review } = workspace.conversation;
  const { ashtray } = workspace.feeds;
  const entries = turns.map(turn =>
    <TranscriptTurn key={turn.id} turn={turn} workspace={workspace} openConfirmation={openConfirmation} />);
  const displayedRevision = review.controls.revision;
  if (ashtrayDraft && displayedRevision) {
    const revisionBefore = turns.findIndex(turn => turn.messages.some(message =>
      Boolean(message.clientId && ashtray?.implementationClientIds?.includes(message.clientId))));
    entries.splice(revisionBefore === -1 ? entries.length : revisionBefore, 0,
      <RevisionActivity key={`revision:${displayedRevision.revisionId ?? displayedRevision.draftName}`} revision={displayedRevision} />);
  }
  return entries;
}

function GenerationNotices({ workspace }: { workspace: ChatWorkspace }) {
  const { bridge, navigation, conversation, connection, actions, feeds, delivery, settings } = workspace;
  const { ready, refresh } = connection;
  const { selectedId, selected, newChat } = navigation;
  const { ashtrayDraft, isAshtray, generating } = conversation;
  const { chat, live, ashtray, projectId } = feeds;
  const { busy, run } = actions;
  const { drafts, setDraft } = delivery;
  const { modelValue, effortValue, permissionValue, setOptions } = settings;

  return <>
    {live?.phase === "unknown" && <div className="generation-error" role="alert">
      <p>{ashtrayDraft ? "Implementation status is uncertain. Check the chat log after reconnecting." :
        "Delivery is uncertain. Check saved history before you send this message again."}</p>
      {!ashtrayDraft && chat.error && selectedId && ready && <button type="button" className="text-button"
        onClick={() => {
          const key = newDraftKey(projectId);
          setDraft(key, drafts[selectedId] ?? live.messages.find(item => item.kind === "user")?.text ?? "");
          setDraft(selectedId, "");
          setOptions(selectedId);
          newChat(projectId ?? undefined, {
            type: isAshtray ? "ashtray" : "chat",
            model: modelValue === "" ? undefined : modelValue,
            effort: effortValue === "" ? undefined : effortValue,
            permissions: permissionValue,
          });
        }}>Move draft to a new chat</button>}
    </div>}
    {live?.error && live.phase !== "unknown" && <p className="generation-error" role="alert">{live.error}</p>}
    {ashtray?.error && <div className="generation-error" role="alert">
      <p>{ashtray.error}</p>
      {ashtray.canRetrySave === true && selectedId && selected?.archived === false && ready && <button type="button"
        className="text-button" disabled={generating || busy} onClick={() => {
          void run(async () => {
            await bridge.retryAshtraySave({ threadId: selectedId });
            refresh(selectedId);
          });
        }}>{busy ? "Saving draft…" : "Retry saving draft"}</button>}
    </div>}
  </>;
}

export function ChatTranscript({ workspace, openConfirmation }: TranscriptProps) {
  const { ashtrayDraft, isTranscript, turns, activityLabel } = workspace.conversation;
  const { selected } = workspace.navigation;
  const { ready } = workspace.connection;
  const { chat, chatCursor, live } = workspace.feeds;
  const { transcript, following, updateFollowing, jumpToLatest, rememberPosition } = workspace.viewport;
  const { busy } = chat;

  function loadOlder() {
    if (chatCursor && !busy && rememberPosition()) void chat.load(chatCursor);
  }

  if (!isTranscript && !ashtrayDraft) return null;
  return <div className={ashtrayDraft ? "ashtray-chat-sidebar" : "chat-log"}>
    {ashtrayDraft && <div className="ashtray-log-heading">
      <h2 id="ashtray-log-title">Chat log</h2>
      {!following && <button className="text-button" type="button" onClick={jumpToLatest}>Jump to latest</button>}
    </div>}
    <div className="transcript" ref={transcript}
      role={ashtrayDraft ? "region" : undefined} aria-labelledby={ashtrayDraft ? "ashtray-log-title" : undefined}
      aria-label={ashtrayDraft ? undefined : "Chat messages"} tabIndex={ashtrayDraft ? 0 : undefined} onScroll={updateFollowing}>
      <div className="transcript-content">
        {chatCursor && <button className="earlier-button text-button" type="button" onClick={loadOlder} disabled={chat.busy || !ready}>
          {chat.busy ? "Loading earlier messages…" : "Load earlier messages"}
        </button>}
        {chat.busy && turns.length === 0 && <output className="transcript-state">Loading conversation…</output>}
        {chat.error && !live && <div className="transcript-state" role="alert">
          <p>{chat.error}</p>
          <button className="text-button" type="button" onClick={() => { void chat.load(); }}>Retry</button>
        </div>}
        {!chat.busy && !chat.error && selected && turns.length === 0 && <p className="transcript-state">
          {selected.archived || ashtrayDraft ? "There are no messages in this chat." : "Send a message to continue this chat."}
        </p>}
        <TranscriptTurns workspace={workspace} openConfirmation={openConfirmation} />
        <GenerationNotices workspace={workspace} />
        <ActivityStatus label={activityLabel} />
      </div>
    </div>
    <AshtrayDraftFooter workspace={workspace} />
  </div>;
}
