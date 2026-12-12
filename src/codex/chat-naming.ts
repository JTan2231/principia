import { nameInput, nameInstructions, nameSchema, readChatName } from "./chat-name-output";
import { readItemNotification, readTurnNotification } from "./notifications";
import type { ChildOptions } from "./server-process";
import { CodexTransport } from "./transport";
import type { DeepReadonly } from "#src/shared/readonly";
import type { IncomingMessage } from "./transport";
import type { RequestSignal } from "./rpc-requests";
import type { Turn } from "./generated/v2/Turn";
import { hasText } from "#src/shared/text";
import { isObject } from "./rpc-requests";
import { optional } from "./protocol-fields";
import { rejectServerRequest } from "./reject-server-request";

const nameModel = "gpt-6-luna";
const nameSource = "principia-chat-name";

class ChatNameRequest {
  private readonly transport: CodexTransport;
  private readonly completed = Promise.withResolvers<Turn | undefined>();
  private threadId?: string;
  private answer?: { readonly text: string; readonly turnId: string };
  private closing?: Promise<void>;

  public constructor(options: DeepReadonly<ChildOptions>) {
    this.transport = new CodexTransport(options, (message) => { this.receive(message); }, () => { this.stop(); });
  }

  private stop(): void {
    this.completed.resolve(optional());
    this.closing ??= this.transport.close();
  }

  public async generate(cwd: string, text: string, signal: RequestSignal): Promise<string | undefined> {
    const stop = (): void => { this.stop(); };
    signal.addEventListener("abort", stop, { once: true });
    try {
      return await this.run(cwd, text);
    } catch {
      return optional<string>();
    } finally {
      signal.removeEventListener("abort", stop);
      this.stop();
      await this.closing;
    }
  }

  private async run(cwd: string, text: string): Promise<string | undefined> {
    await this.transport.connect();
    const result = await this.transport.request("thread/start", {
      approvalPolicy: "never",
      baseInstructions: nameInstructions,
      config: {
        "agents.enabled": false,
        "cloud.skills.enabled": false,
        "features.deferred_executor": false,
        "features.enable_fanout": false,
        "features.image_generation": false,
        "features.multi_agent_v2": false,
        "features.shell_tool": false,
        "features.skip_host_skill_discovery": true,
        "features.standalone_web_search": false,
        "features.tool_suggest": false,
        "features.unified_exec": false,
        include_apps_instructions: false,
        include_collaboration_mode_instructions: false,
        include_environment_context: false,
        include_environment_context_time: false,
        "mcp_servers.ashtray.enabled": false,
        "mcp_servers.principia.enabled": false,
        project_doc_max_bytes: 0,
        "skills.include_instructions": false,
        "tools.experimental_request_user_input.enabled": false,
        "tools.update_plan.enabled": false,
        web_search: "disabled",
      },
      cwd,
      environments: [],
      ephemeral: true,
      model: nameModel,
      sandbox: "read-only",
      threadSource: nameSource,
    });
    const { thread, sandbox } = result;
    if (!thread.ephemeral || thread.threadSource !== nameSource || hasText(thread.projectId) || hasText(thread.forkedFromId) ||
      hasText(thread.parentThreadId) || result.instructionSources.length > 0 ||
      result.model !== nameModel || result.cwd !== cwd || result.approvalPolicy !== "never" ||
      sandbox.type !== "readOnly" || sandbox.networkAccess) {
      return optional();
    }
    this.threadId = thread.id;
    return this.startTurn(thread.id, text);
  }

  private async startTurn(threadId: string, text: string): Promise<string | undefined> {
    const { turn } = await this.transport.request("turn/start", {
      approvalPolicy: "never",
      environments: [],
      input: [{ text, text_elements: [], type: "text" }],
      outputSchema: nameSchema,
      sandboxPolicy: { networkAccess: false, type: "readOnly" },
      threadId,
    });
    // The completion notification can arrive before the turn/start response.
    let result: Turn | undefined = turn;
    if (turn.status === "inProgress") { result = await this.completed.promise; }
    return this.result(turn.id, result);
  }

  private result(turnId: string, result?: Turn): string | undefined {
    if (result?.status !== "completed" || result.id !== turnId) { return optional(); }
    for (const item of result.items) { this.record(result.id, item, true); }
    if (this.closing || this.answer?.turnId !== turnId) { return optional(); }
    return readChatName(this.answer.text);
  }

  private receive(message: DeepReadonly<IncomingMessage>): void {
    if (message.type === "request") {
      rejectServerRequest(message);
      this.stop();
      return;
    }
    this.notify(message.method, message.params);
  }

  private notify(method: string, params: unknown): void {
    if (!hasText(this.threadId) || !isObject(params) || params.threadId !== this.threadId) { return; }
    if (method === "turn/completed") {
      this.completed.resolve(readTurnNotification(params).turn);
    } else if (method === "item/completed" || method === "item/started") {
      const { turnId, item } = readItemNotification(params);
      this.record(turnId, item, method === "item/completed");
    } else if (method === "thread/closed") {
      this.stop();
    }
  }

  private record(turnId: string, item: Turn["items"][number], completed: boolean): void {
    if (item.type === "agentMessage") {
      if (completed && (item.phase === "final_answer" || !hasText(item.phase))) {
        this.answer = { text: item.text, turnId };
      }
    } else if (item.type !== "userMessage" && item.type !== "reasoning") {
      this.stop();
    }
  }
}

const generateChatName = async (options: DeepReadonly<ChildOptions>, text: string, signal: RequestSignal): Promise<string | undefined> => {
  const input = nameInput(text);
  if (!input || signal.aborted) { return optional(); }
  return new ChatNameRequest(options).generate(options.cwd, input, signal);
};

export { generateChatName };
