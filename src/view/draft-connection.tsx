import type { AshtrayDraft } from "./snapshots";
import { ConnectionComment } from "./connection-comment";
import type { DraftReview } from "./ashtray-review";
import { Markdown } from "./markdown";
import React from "react";
import { hasText } from "#src/shared/text";
import { labels } from "./labels";
import { optionalAttribute } from "./optional-attribute";

const DraftConnection = ({ entry, showReferences, openLink, review, expanded, toggle }: {
  readonly entry: AshtrayDraft["changes"][number];
  readonly showReferences: boolean;
  readonly openLink: (url: string) => void;
  readonly review?: DraftReview;
  readonly expanded: boolean;
  readonly toggle: (connectionId: number) => void;
}): React.ReactNode => {
  const descriptionId = React.useId();
  const editable = Boolean(review && !review.disabled && !expanded);
  const onToggle = React.useCallback(() => { toggle(entry.id); }, [entry.id, toggle]);
  const select = React.useCallback((event: React.MouseEvent<HTMLLIElement>) => {
    const source = event.target;
    if (editable && source instanceof Element && !source.closest("a, button, input, label, textarea") &&
      !hasText(globalThis.getSelection()?.toString())) {
      onToggle();
    }
  }, [editable, onToggle]);

  const description = <div id={descriptionId}><Markdown text={entry.text} openLink={openLink} /></div>;
  const referenceText = <Markdown text={entry.references} openLink={openLink} lineBreaks />;
  const references = showReferences && entry.references !== "" && <dl className="ashtray-references">
    <dt>{labels.references}</dt><dd>{referenceText}</dd>
  </dl>;

  const content = <div>{description}{references}</div>;
  const comment = review && <ConnectionComment connectionId={entry.id} descriptionId={descriptionId} review={review}
    expanded={expanded} onToggle={onToggle} comment={review.comments?.get(entry.id)?.text ?? ""} />;

  // Keep the connection text and its reference list together. The comment button supports keyboard input.
  // oxlint-disable-next-line react/jsx-max-depth, jsx-a11y/no-noninteractive-element-interactions, jsx-a11y/click-events-have-key-events
  return <li data-reviewable={optionalAttribute(editable, "")} onClick={select}>
    {content}
    {comment}
  </li>;
};

export { DraftConnection };
