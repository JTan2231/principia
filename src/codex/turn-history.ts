import type { CodexTransport } from "./transport";
import type { Thread } from "./generated/v2/Thread";
import type { ThreadItem } from "./generated/v2/ThreadItem";
import type { ThreadTurnsListResponse } from "./generated/v2/ThreadTurnsListResponse";
import type { Turn } from "./generated/v2/Turn";
import { matchesClient } from "./transcript";
import { optional } from "./protocol-fields";
import { pages } from "./pages";

const PAGE_SIZE = 25;
const HISTORY_PAGE_SIZE = 5;
const SINGLE_ITEM = 1;

const isBranchPoint = (turn: Turn, beforeTurnId: string): boolean => {
  if (turn.id !== beforeTurnId) {
    return false;
  }
  if (turn.status === "inProgress") {
    throw new Error("Wait for the selected turn to finish.");
  }
  return true;
};

class TurnHistory {
  private readonly transport: Readonly<Pick<CodexTransport, "request">>;

  public constructor(transport: Readonly<Pick<CodexTransport, "request">>) {
    this.transport = transport;
  }

  public async listTurns(threadId: string, cursor?: string, historyMode?: Thread["historyMode"]): Promise<ThreadTurnsListResponse> {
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
    const page = await this.transport.request("thread/turns/list", {
      cursor, itemsView: "notLoaded", limit: HISTORY_PAGE_SIZE, sortDirection: "desc", threadId,
    });
    return { ...page, data: await Promise.all(page.data.map(async (turn) => this.readItems(threadId, turn))) };
  }

  private async readItems(threadId: string, turn: Turn): Promise<Turn> {
    const items: ThreadItem[] = [];
    const itemPages = pages(
      async (cursor) => this.transport.request("thread/items/list", {
        cursor, limit: SINGLE_ITEM, sortDirection: "asc", threadId, turnId: turn.id,
      }),
      "turn item",
    );
    for await (const entries of itemPages) {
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
