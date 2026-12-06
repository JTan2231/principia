import type { AppState, ModelOption } from "#src/shared/rpc";
import type { CodexTransport } from "./transport";
import { hasText } from "#src/shared/text";
import { isObject } from "./rpc-requests";
import { pages } from "./pages";

const PAGE_SIZE = 25;

interface AccountOptions {
  readonly openSignInUrl: (url: string) => void;
  readonly state: () => AppState;
  readonly transport: Readonly<Pick<CodexTransport, "request">>;
  readonly update: (change: Readonly<Partial<Pick<AppState, "account" | "error">>>) => void;
}

class CodexAccount {
  private loginId?: string;
  private readonly options: AccountOptions;

  public constructor(options: AccountOptions) {
    this.options = options;
  }

  public disconnect(): void {
    delete this.loginId;
  }
  public async login(): Promise<void> {
    if (hasText(this.loginId) || this.options.state().account === "signedIn") {
      return;
    }
    const result = await this.options.transport.request("account/login/start", { type: "chatgpt" });
    if (!isObject(result) || result.type !== "chatgpt" || typeof result.loginId !== "string" || !result.loginId) {
      throw new Error("Codex returned an invalid ChatGPT sign-in response.");
    }
    this.loginId = result.loginId;
    this.publish("signingIn");
    await this.openBrowser(result.authUrl);
  }

  private async openBrowser(authUrl: unknown): Promise<void> {
    try {
      if (typeof authUrl !== "string" || new URL(authUrl).protocol !== "https:") {
        throw new Error("Codex returned an invalid sign-in URL.");
      }
      this.options.openSignInUrl(authUrl);
    } catch {
      await this.cancelPendingLogin().catch(() => {
        // Preserve the browser launch error if cancellation also fails.
      });
      throw new Error("Could not open your browser for ChatGPT sign-in.");
    }
  }

  public async logout(): Promise<AppState> {
    await this.options.transport.request("account/logout");
    delete this.loginId;
    this.publish(await this.readAccount());
    return this.options.state();
  }

  public async listModels(): Promise<ModelOption[]> {
    if (this.options.state().account !== "signedIn") {
      throw new Error("Sign in to load models.");
    }
    const models: ModelOption[] = [];
    const catalog = pages(
      async (cursor) =>
        this.options.transport.request("model/list", {
          cursor,
          includeHidden: false,
          limit: PAGE_SIZE,
        }),
      "model catalog",
    );
    for await (const data of catalog) {
      for (const { model, displayName, isDefault, inputModalities, defaultReasoningEffort, supportedReasoningEfforts } of data) {
        models.push({
          defaultReasoningEffort,
          displayName,
          inputModalities,
          isDefault,
          model,
          supportedReasoningEfforts: (supportedReasoningEfforts ?? []).map(
            (option: { readonly reasoningEffort: string }) => option.reasoningEffort,
          ),
        });
      }
    }
    return models;
  }

  private async readAccount(): Promise<"signedIn" | "signedOut"> {
    const { account } = await this.options.transport.request("account/read", {});
    if (account?.type === "chatgpt") {
      return "signedIn";
    }
    return "signedOut";
  }

  public async refreshAccount(): Promise<void> {
    const account = await this.readAccount();
    if (!hasText(this.loginId)) {
      this.options.update({ account });
    }
  }

  public async cancelPendingLogin(): Promise<void> {
    const { loginId } = this;
    if (!hasText(loginId)) {
      return;
    }
    // Codex can report the canceled attempt as a failed login before replying.
    delete this.loginId;
    try {
      await this.options.transport.request("account/login/cancel", { loginId });
    } finally {
      const account = await this.readAccount().catch(() => "unknown" as const);
      if (this.options.state().connection === "ready") {
        this.publish(account);
      }
    }
  }

  private async finishLogin(loginId: string, success: boolean): Promise<void> {
    let account: AppState["account"] = "signedOut";
    if (success) {
      account = await this.readAccount().catch(() => "unknown" as const);
    }
    if (this.loginId !== loginId) {
      return;
    }
    delete this.loginId;
    if (account === "signedIn") {
      this.publish(account);
    } else {
      this.publish(account, "ChatGPT sign-in did not complete. Try again.");
    }
  }

  // oxlint-disable-next-line unicorn/no-null -- AppState.error is null when an operation clears the displayed error.
  private publish(account: AppState["account"], error: string | null = null): void {
    this.options.update({ account, error });
  }

  public notifyAccount(method: string, params: Readonly<Record<string, unknown>>): boolean {
    if (method === "account/login/completed") {
      if (
        typeof params.loginId === "string" &&
        params.loginId === this.loginId &&
        typeof params.success === "boolean"
      ) {
        void this.finishLogin(params.loginId, params.success);
      }
      return true;
    }
    if (method === "account/updated" && this.options.state().connection === "ready" && !hasText(this.loginId)) {
      void this.refreshInBackground();
      return true;
    }
    return false;
  }

  private async refreshInBackground(): Promise<void> {
    try {
      await this.refreshAccount();
    } catch {
      // Keep the current account state if the background refresh fails.
    }
  }
}

export { CodexAccount };
