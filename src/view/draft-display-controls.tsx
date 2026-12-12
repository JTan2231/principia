import type { DraftPosition } from "./ashtray-draft-view";
import React from "react";
import { labels } from "./labels";

const DraftDisplayControls = ({ layer, slides, select, showReferences, setShowReferences }: {
  readonly layer: string;
  readonly slides: boolean;
  readonly select: (position: DraftPosition) => void;
  readonly showReferences: boolean;
  readonly setShowReferences: (show: boolean) => void;
}): React.ReactNode => {
  const showMatrix = React.useCallback(() => { select({ layer }); }, [layer, select]);
  const showSlides = React.useCallback(() => {
    if (!slides) { select({ layer, slide: 0 }); }
  }, [layer, select, slides]);
  const toggleReferences = React.useCallback((event: React.ChangeEvent<HTMLInputElement>) => {
    setShowReferences(event.currentTarget.checked);
  }, [setShowReferences]);

  return <div className="draft-display-controls">
    <fieldset className="draft-display-mode">
      <legend className="visually-hidden">{labels.draftView}</legend>
      <button type="button" aria-pressed={!slides} onClick={showMatrix}>{labels.matrix}</button>
      <button type="button" aria-pressed={slides} onClick={showSlides}>{labels.slides}</button>
    </fieldset>
    <label className="ashtray-reference-toggle">
      <input type="checkbox" role="switch" aria-checked={showReferences} checked={showReferences} onChange={toggleReferences} />
      {labels.showReferences}
    </label>
  </div>;
};

export { DraftDisplayControls };
