import { nullable, optional } from "./protocol-fields";
import type { CodexTransport } from "./transport";
import type { DiscussionRecord } from "./draft-discussion";
import type { Thread } from "./generated/v2/Thread";
import type { ThreadItem } from "./generated/v2/ThreadItem";
import type { ThreadTurnsListResponse } from "./generated/v2/ThreadTurnsListResponse";
import type { Turn } from "./generated/v2/Turn";
import { hasText } from "#src/shared/text";
import { matchesClient } from "./transcript";
import { pages } from "./pages";

const PAGE_SIZE = 25;
const HISTORY_PAGE_SIZE = 5;
const SINGLE_ITEM = 1;
const NO_MATCH = -1;
const INCLUDE_QUESTION = 1;

interface ChatTurnsQuery {
  readonly threadId: string;
  readonly cursor?: string;
  readonly historyMode: Thread["historyMode"];
  readonly discussion?: DiscussionRecord;
}

const isBranchPoint = (turn: Turn, beforeTurnId: string): boolean => {
  if (turn.id !== beforeTurnId) {
    return false;
  }
  if (turn.status === "inProgress") {
    throw new Error("Wait for the selected turn to finish.");
  }
  return true;
};

type VisibleTurns = Pick<ThreadTurnsListResponse, "data" | "nextCursor">;

const throughQuestion = (page: Readonly<{ data: readonly Turn[]; nextCursor: string | null }>, turnId: string): {
  readonly data: readonly Turn[];
  readonly nextCursor: string | null;
} => {
  // Pages are newest first. Keep the first question and later turns.
  const first = page.data.findIndex((turn) => turn.id === turnId);
  if (first === NO_MATCH) {
    return page;
  }
  return { data: page.data.slice(0, first + INCLUDE_QUESTION), nextCursor: nullable() };
};

class TurnHistory {
  private readonly transport: Readonly<Pick<CodexTransport, "request">>;

  public constructor(transport: Readonly<Pick<CodexTransport, "request">>) {
    this.transport = transport;
  }

  public async listTurns(threadId: string, cursor?: string, historyMode?: Thread["historyMode"]): Promise<ThreadTurnsListResponse> {
    const page = await this.turnPage(threadId, cursor, historyMode);
    return { ...page, data: await this.hydrateTurns(threadId, page.data) };
  }

  private async turnPage(threadId: string, cursor?: string, historyMode?: Thread["historyMode"]): Promise<ThreadTurnsListResponse> {
    let mode = historyMode;
    if (!mode) {
      const { thread } = await this.transport.request("thread/read", { threadId });
      mode = thread.historyMode;
    }
    if (mode === "legacy") {
      return this.transport.request("thread/turns/list", {
        cursor, itemsView: "full", limit: SINGLE_ITEM, sortDirection: "desc", threadId,
      });
    }
    return this.transport.request("thread/turns/list", {
      cursor, itemsView: "notLoaded", limit: HISTORY_PAGE_SIZE, sortDirection: "desc", threadId,
    });
  }

  private async hydrateTurns(threadId: string, turns: readonly Turn[]): Promise<Turn[]> {
    return Promise.all(turns.map(async (turn) => {
      if (turn.itemsView === "full") {
        return turn;
      }
      return this.readItems(threadId, turn);
    }));
  }

  protected async chatTurns({
    threadId, cursor, historyMode, discussion,
  }: ChatTurnsQuery): Promise<VisibleTurns> {
    if (discussion?.forked !== true) {
      return this.listTurns(threadId, cursor, historyMode);
    }
    let { firstTurnId } = discussion;
    if (!hasText(firstTurnId)) {
      const question = await this.findClientTurn(threadId, discussion.firstClientId);
      ({ id: firstTurnId } = question ?? { id: optional() });
    }
    if (!hasText(firstTurnId)) {
      return { data: [], nextCursor: nullable() };
    }
    const page = throughQuestion(await this.turnPage(threadId, cursor, historyMode), firstTurnId);
    return { data: await this.hydrateTurns(threadId, page.data), nextCursor: page.nextCursor };
  }

  private itemPages(threadId: string, turnId: string): AsyncGenerator<readonly { item: ThreadItem }[]> {
    return pages(
      async (cursor) => this.transport.request("thread/items/list", {
        cursor, limit: SINGLE_ITEM, sortDirection: "asc", threadId, turnId,
      }),
      "turn item",
    );
  }

  private async readItems(threadId: string, turn: Turn): Promise<Turn> {
    const items: ThreadItem[] = [];
    for await (const entries of this.itemPages(threadId, turn.id)) {
      for (const entry of entries) {
        items.push(entry.item);
      }
    }
    return { ...turn, items, itemsView: "full" };
  }

  public async completedDraftTurn(threadId: string, clientId: string): Promise<Turn | undefined> {
    const turn = await this.findClientTurn(threadId, clientId);
    if (turn?.status === "completed") {
      return turn;
    }
    return optional();
  }

  public async findClientTurnStatus(threadId: string, clientId: string): Promise<Turn["status"] | undefined> {
    const { thread } = await this.transport.request("thread/read", { threadId });
    const turns = pages(async (cursor) => this.turnPage(threadId, cursor, thread.historyMode), "history");
    for await (const page of turns) {
      for (const turn of page) {
        // Stop reading as soon as the user message identifies the implementation turn.
        // oxlint-disable-next-line eslint/no-await-in-loop -- Inspect turns newest first until the client ID matches.
        if (await this.turnHasClient(threadId, turn, clientId)) {
          return turn.status;
        }
      }
    }
    return optional();
  }

  private async turnHasClient(threadId: string, turn: Turn, clientId: string): Promise<boolean> {
    if (turn.itemsView === "full") {
      return matchesClient(turn, clientId);
    }
    for await (const entries of this.itemPages(threadId, turn.id)) {
      if (entries.some(({ item }: Readonly<{ item: ThreadItem }>) => item.type === "userMessage" && item.clientId === clientId)) {
        return true;
      }
    }
    return false;
  }

  public async findClientTurn(threadId: string, clientId: string): Promise<Turn | undefined> {
    return this.findTurn(threadId, (turn) => matchesClient(turn, clientId));
  }

  public async findTurn(threadId: string, matches: (turn: Turn) => boolean): Promise<Turn | undefined> {
    for await (const data of this.turnPages(threadId)) {
      const turn = data.find((item) => matches(item));
      if (turn) {
        return turn;
      }
    }
    return optional();
  }

  private turnPages(threadId: string): AsyncGenerator<readonly Turn[]> {
    return pages(async (cursor) => this.listTurns(threadId, cursor), "history");
  }

  protected async clientIds({ id, historyMode }: Readonly<Pick<Thread, "id" | "historyMode">>): Promise<string[]> {
    const ids: string[] = [];
    const turns = pages(async (cursor) => this.listTurns(id, cursor, historyMode), "history");
    for await (const page of turns) {
      for (const turn of page) {
        for (const item of turn.items) {
          if (item.type === "userMessage" && hasText(item.clientId)) {
            ids.push(item.clientId);
          }
        }
      }
    }
    return ids;
  }

  protected async previousTurn(threadId: string, beforeTurnId: string): Promise<Turn | undefined> {
    let found = false;
    for await (const data of this.turnPages(threadId)) {
      for (const turn of data) {
        if (found) {
          return turn;
        }
        found = isBranchPoint(turn, beforeTurnId);
      }
    }
    if (!found) {
      throw new Error("The selected turn is no longer in this chat.");
    }
    return optional();
  }
}

export { PAGE_SIZE, TurnHistory };
