import type { DraftReview } from "./ashtray-review";
import { Icon } from "./icon";
import React from "react";
import { optionalAttribute } from "./optional-attribute";

const commentRows = 3;
const commentLimit = 65_536;

const actionText = (expanded: boolean, hasComment: boolean): string => {
  if (expanded) {
    return "Close comment";
  }
  if (hasComment) {
    return "Edit comment";
  }
  return "Add comment";
};

const ConnectionComment = ({ connectionId, descriptionId, review, expanded, onToggle, comment }: {
  readonly connectionId: number;
  readonly descriptionId: string;
  readonly review: DraftReview;
  readonly expanded: boolean;
  readonly onToggle: () => void;
  readonly comment: string;
}): React.ReactNode => {
  const id = React.useId();
  const actionId = `${id}-action`;
  const button = React.useRef<HTMLButtonElement>(null);
  const input = React.useRef<HTMLTextAreaElement>(null);
  const wasExpanded = React.useRef(expanded);
  React.useLayoutEffect(() => {
    if (expanded && !wasExpanded.current) { input.current?.focus(); }
    wasExpanded.current = expanded;
  }, [expanded]);
  const hasComment = comment.trim() !== "";
  const edit = React.useCallback((event: React.ChangeEvent<HTMLTextAreaElement>) => {
    review.onComment({ connectionId, text: event.currentTarget.value });
  }, [connectionId, review]);
  const close = React.useCallback((event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Escape") {
      event.preventDefault();
      button.current?.focus();
      onToggle();
    }
  }, [onToggle]);
  return <>
    <button ref={button} type="button" className="icon-button ashtray-comment-button"
      aria-labelledby={`${actionId} ${descriptionId}`}
      aria-expanded={expanded} aria-controls={optionalAttribute(expanded, id)}
      data-commented={optionalAttribute(hasComment, "")} disabled={review.disabled} onClick={onToggle}>
      <span id={actionId} className="visually-hidden">{actionText(expanded, hasComment)}</span>
      <Icon name="message" />
    </button>
    {expanded && <textarea id={id} ref={input} className="ashtray-connection-comment" rows={commentRows}
      maxLength={commentLimit} aria-label="Comment" aria-describedby={descriptionId}
      disabled={review.disabled} value={comment} onChange={edit} onKeyDown={close} />}
  </>;
};

export { ConnectionComment };
