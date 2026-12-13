import type { AshtrayDraft } from "./snapshots";
import type { DraftReview } from "./ashtray-review";
import { DraftSlideContent } from "./draft-slide-content";
import { Icon } from "./icon";
import React from "react";
import { draftSlideSequence } from "./draft-slide-sequence";
import { labels } from "./labels";
import { useDraftWheel } from "./use-draft-wheel";

const slideStep = 1;

const useSlideFocus = (): React.RefCallback<HTMLElement> => {
  const previous = React.useRef<Readonly<Pick<HTMLElement, "focus">> | null>(null);
  return React.useCallback((content: Readonly<Pick<HTMLElement, "focus">> | null) => {
    if (!content || content === previous.current) { return; }
    // Each slide replaces the scroll region. Keep focus on other controls, especially the layer tabs.
    const { activeElement, body } = globalThis.document;
    if (!previous.current || activeElement === body || (activeElement instanceof HTMLButtonElement && activeElement.disabled)) {
      content.focus({ preventScroll: true });
    }
    previous.current = content;
  }, []);
};

const useSlideNavigation = (index: number, last: number, move: (target: number) => void): {
  readonly previousSlide: () => void;
  readonly nextSlide: () => void;
  readonly navigate: React.KeyboardEventHandler<HTMLElement>;
} => {
  const previousSlide = React.useCallback(() => { move(index - slideStep); }, [index, move]);
  const nextSlide = React.useCallback(() => { move(index + slideStep); }, [index, move]);
  const navigate = React.useCallback((event: React.KeyboardEvent<HTMLElement>) => {
    if (event.target !== event.currentTarget || event.defaultPrevented ||
        event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) {
      return;
    }
    if (event.key === "ArrowLeft" && index > 0) {
      event.preventDefault();
      previousSlide();
    }
    if (event.key === "ArrowRight" && index < last) {
      event.preventDefault();
      nextSlide();
    }
  }, [index, last, previousSlide, nextSlide]);
  return { navigate, nextSlide, previousSlide };
};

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
  const { previousSlide, nextSlide, navigate } = useSlideNavigation(index, last, move);
  const focusSlide = useSlideFocus();
  const panel = useDraftWheel<HTMLDivElement>(index, last, move);
  const { entries } = slides[index];
  const navigation = <nav className="draft-slide-navigation" aria-label="Slide navigation">
    <button type="button" className="icon-button" disabled={index === 0} onClick={previousSlide} onKeyDown={navigate}
      aria-label={labels.previousSlide} title={labels.previousSlide}><Icon name="chevron" /></button>
    {entries.length > 0 && <output>{`Slide ${index + slideStep} of ${slides.length}`}</output>}
    <button type="button" className="icon-button" disabled={index === last} onClick={nextSlide} onKeyDown={navigate}
      aria-label={labels.nextSlide} title={labels.nextSlide}><Icon name="chevron" /></button>
  </nav>;
  return <div className="draft-slides" ref={panel}>
    {/* oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex, jsx-a11y/no-noninteractive-element-interactions -- Focus the slide for scrolling and keyboard navigation. */}
    <section key={`${layer}:${slide}`} ref={focusSlide} className="draft-slide-scroll" tabIndex={0} aria-label="Slide content" onKeyDown={navigate}>
      <DraftSlideContent systems={draft.systems} entries={entries} openLink={openLink} review={review} showReferences={showReferences} />
    </section>
    {navigation}
  </div>;
};

export { DraftSlides };
