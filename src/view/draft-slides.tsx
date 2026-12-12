import type { AshtrayDraft } from "./snapshots";
import type { DraftReview } from "./ashtray-review";
import { DraftSlideContent } from "./draft-slide-content";
import { Icon } from "./icon";
import React from "react";
import { draftSlideSequence } from "./draft-slide-sequence";
import { labels } from "./labels";
import { useDraftWheel } from "./use-draft-wheel";

const slideStep = 1;

const DraftSlides = ({ draft, layers, layer, slide, select, openLink, review, showReferences }: {
  readonly draft: AshtrayDraft;
  readonly layers: readonly string[];
  readonly layer: string;
  readonly slide: number;
  readonly select: (position: { readonly layer: string; readonly slide: number }) => void;
  readonly openLink: (url: string) => void;
  readonly review?: DraftReview;
  readonly showReferences: boolean;
}): React.ReactNode => {
  const sequence = React.useMemo(() => draftSlideSequence(draft.changes, layers), [draft.changes, layers]);
  const { index, slides } = sequence.atLayer(layer, slide);
  const last = slides.length - slideStep;
  const move = React.useCallback((target: number) => {
    const destination = slides[target];
    select({ layer: destination.layer, slide: destination.slide });
  }, [select, slides]);
  const previous = React.useCallback(() => { move(index - slideStep); }, [index, move]);
  const next = React.useCallback(() => { move(index + slideStep); }, [index, move]);
  const panel = useDraftWheel<HTMLDivElement>(index, last, move);
  const { entries } = slides[index];
  const navigation = <nav className="draft-slide-navigation" aria-label="Slide navigation">
    <button type="button" className="icon-button" disabled={index === 0} onClick={previous}
      aria-label={labels.previousSlide} title={labels.previousSlide}><Icon name="chevron" /></button>
    {entries.length > 0 && <output>{`Slide ${index + slideStep} of ${slides.length}`}</output>}
    <button type="button" className="icon-button" disabled={index === last} onClick={next}
      aria-label={labels.nextSlide} title={labels.nextSlide}><Icon name="chevron" /></button>
  </nav>;
  return <div className="draft-slides" ref={panel}>
    {/* oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- Keyboard users can scroll long changes and references. */}
    <section key={`${layer}:${slide}`} className="draft-slide-scroll" tabIndex={0} aria-label="Slide content">
      <DraftSlideContent systems={draft.systems} entries={entries} openLink={openLink} review={review} showReferences={showReferences} />
    </section>
    {navigation}
  </div>;
};

export { DraftSlides };
