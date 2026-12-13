import type { AshtrayDraft } from "./snapshots";
import { isDefined } from "#src/shared/optional";

type Changes = AshtrayDraft["changes"];
type Change = Changes[number];

interface Slide {
  readonly layer: string;
  readonly slide: number;
  readonly entries: Changes;
}

const edgeSlides = (changes: Changes): readonly Changes[] => {
  const { addition = [], modification = [], removal = [] } = Object.groupBy(
    changes.toSorted((left, right) => left.id - right.id), change => change.kind,
  );
  const length = Math.max(addition.length, modification.length, removal.length);
  return Array.from({ length }, (_value, index) =>
    [addition.at(index), modification.at(index), removal.at(index)].filter(entry => isDefined(entry)));
};

const bySystem = (changes: Changes, system: (change: Change) => string): readonly Changes[] => {
  const groups = Map.groupBy(changes, system);
  return [...groups.keys()].toSorted().map(name => groups.get(name) ?? []);
};

const layerSlides = (changes: Changes): readonly Changes[] => {
  const rows = bySystem(changes, change => change.pair[0]);
  const edges = rows.flatMap(row => bySystem(row, change => change.pair[1]));
  return edges.flatMap(edge => edgeSlides(edge));
};

interface SlideSequence {
  readonly index: number;
  readonly slides: readonly Slide[];
}

const draftSlideSequence = (changes: Changes, layers: readonly string[]): {
  readonly atLayer: (layer: string, slide: number) => SlideSequence;
} => {
  const groups = Map.groupBy(changes, change => change.layer);
  const starts = new Map<string, number>();
  const slides: Slide[] = [];
  for (const layer of layers) {
    const start = slides.length;
    starts.set(layer, start);
    for (const entries of layerSlides(groups.get(layer) ?? [])) {
      slides.push({ entries, layer, slide: slides.length - start });
    }
  }
  return {
    atLayer(layer, slide): SlideSequence {
      const start = starts.get(layer) ?? 0;
      const index = start + slide;
      if (slides.at(index)?.layer === layer) { return { index, slides }; }
      if (slides.at(start)?.layer === layer) { return { index: start, slides }; }
      // Only a direct tab selection can land on an empty layer.
      return { index: start, slides: slides.toSpliced(start, 0, { entries: [], layer, slide: 0 }) };
    },
  };
};

export { draftSlideSequence };
