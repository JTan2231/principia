import type { Options } from "./turn-event-options";
import type { Submission } from "./service-types";
import { acceptsRootEvents } from "./delivery-state";
import { hasText } from "#src/shared/text";
import { optional } from "./protocol-fields";

class SubmissionLookup {
  private readonly options: Options;

  // oxlint-disable-next-line typescript/prefer-readonly-parameter-types -- The service owns live session state.
  public constructor(options: Options) {
    this.options = options;
  }

  public rootSubmission(threadId: string, turnId: string): Submission | undefined {
    const current = this.options.conversation.findGeneration(threadId);
    if (!current) {
      return optional();
    }
    const [clientId, generation] = current;
    const submission = this.options.conversation.submissions.get(clientId);
    if (
      submission && acceptsRootEvents(submission.delivery) &&
      submission.previousTurnId !== turnId &&
      (!hasText(generation.turnId) || generation.turnId === turnId)
    ) {
      return submission;
    }
    return optional();
  }

  public delegatedSubmission(threadId: string, turnId: string): Submission | undefined {
    return [...this.options.conversation.submissions.values()].find((submission) => submission.delegatedTurns.get(threadId) === turnId);
  }

  public parent(threadId: string, rootTurnId: string | null): Submission | undefined {
    if (!hasText(rootTurnId)) {
      return optional();
    }
    return [...this.options.conversation.submissions.values()].find((submission) => {
      const current = this.options.conversation.getGeneration(submission.clientId);
      return acceptsRootEvents(submission.delivery) && current?.turnId === rootTurnId && current.threadId !== threadId;
    });
  }
}

export { SubmissionLookup };
