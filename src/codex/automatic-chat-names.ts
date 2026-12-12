import type { ChildOptions } from "./server-process";
import type { CodexTransport } from "./transport";
import type { RequestSignal } from "./rpc-requests";
import { generateChatName } from "./chat-naming";
import { hasText } from "#src/shared/text";

type Profile = Pick<ChildOptions, "binary" | "codexHome" | "cwd" | "owner">;
type Transport = Readonly<Pick<CodexTransport, "namingRequest">>;
type Publish = (threadId: string, title: string) => void;

interface Attempt {
  readonly controller: AbortController;
  readonly done: Promise<void>;
  writing?: string;
}

const namingTimeout = 30_000;

class AutomaticChatNames {
  private readonly attempts = new Map<string, Attempt>();
  private readonly helper: ChildOptions;
  private readonly transport: Transport;
  private readonly publish: Publish;
  private closed = false;

  public constructor({ binary, codexHome, cwd, owner }: Profile, transport: Transport, publish: Publish) {
    this.helper = {
      binary, codexHome, cwd, namingHelper: true,
      onJobsChanged: (): void => {
        // The helper has its own private turn registry.
      },
      owner,
    };
    this.transport = transport;
    this.publish = publish;
  }

  public start(threadId: string, text: string): void {
    if (this.closed || this.attempts.has(threadId) || !text.trim()) {
      return;
    }
    const controller = new AbortController();
    const done = this.run(threadId, text, controller.signal);
    this.attempts.set(threadId, { controller, done });
  }

  private async run(threadId: string, text: string, signal: RequestSignal): Promise<void> {
    const timer = setTimeout(() => { this.cancel(threadId); }, namingTimeout);
    try {
      // Return to the foreground turn before starting the helper process.
      await Bun.sleep(0);
      signal.throwIfAborted();
      const name = await generateChatName(this.helper, text, signal);
      if (hasText(name)) { await this.save(threadId, name, signal); }
    } catch {
      // Keep the existing preview if generation or persistence fails.
    } finally {
      clearTimeout(timer);
      this.attempts.delete(threadId);
    }
  }

  private async save(threadId: string, name: string, signal: RequestSignal): Promise<void> {
    const { thread } = await this.transport.namingRequest("thread/read", { threadId }, signal);
    const attempt = this.attempts.get(threadId);
    if (!attempt || thread.id !== threadId || thread.name !== null) { return; }
    signal.throwIfAborted();
    attempt.writing = name;
    await this.transport.namingRequest("thread/name/set", { name, threadId }, signal);
    signal.throwIfAborted();
    this.publish(threadId, name);
  }

  public cancel(threadId: string, updatedName?: string): void {
    const attempt = this.attempts.get(threadId);
    // Codex can announce our own write before it acknowledges the request.
    if (attempt && !(hasText(updatedName) && updatedName === attempt.writing)) {
      attempt.controller.abort();
    }
  }

  public async beforeChange(threadId: string): Promise<void> {
    const attempt = this.attempts.get(threadId);
    if (hasText(attempt?.writing)) {
      // An issued write cannot be recalled. Order a manual rename after it.
      await attempt.done;
    } else {
      attempt?.controller.abort();
    }
  }

  public cancelAll(): void {
    for (const { controller } of this.attempts.values()) {
      controller.abort();
    }
  }

  public async close(): Promise<void> {
    this.closed = true;
    this.cancelAll();
    const pending = [];
    for (const { done } of this.attempts.values()) { pending.push(done); }
    await Promise.all(pending);
  }
}

export { AutomaticChatNames };
