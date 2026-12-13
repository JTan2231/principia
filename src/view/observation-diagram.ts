import type { AshtrayObservation } from "./snapshots";
import type { Lifetime } from "./use-async-request";
import type { Mermaid } from "mermaid";

// Quote system names and encode any Mermaid syntax in older saved labels.
// Descriptions stay in the Markdown view and never enter the diagram source.
const nodeLabel = (name: string): string =>
  name.replaceAll(/[^a-z0-9_-]/gu, character => `#${character.codePointAt(0)};`);

const observationDiagram = (systems: readonly string[], connections: AshtrayObservation["connections"]): string => {
  const nodes = new Map(systems.map((name, index) => [name, `system${index}`]));
  const lines = ["flowchart LR"];
  for (const [name, node] of nodes) { lines.push(`${node}["${nodeLabel(name)}"]`); }

  // Both the labels and the description list follow the same connection ID order.
  const pairs = Map.groupBy(connections, ({ pair }) => pair.toSorted().map(name => nodes.get(name)).join(":"));
  for (const [key, group] of pairs) {
    const [first, second] = key.split(":");
    const ids = group.map(({ id }) => `c${id}`).join(", ");
    lines.push(`${first} ---|"${ids}"| ${second}`);
  }
  return lines.join("\n");
};

const loadScript = async (): Promise<void> => {
  const script = document.createElement("script");
  script.src = "./mermaid.min.js";
  const { promise, resolve, reject } = Promise.withResolvers<Event>();
  script.addEventListener("load", resolve, { once: true });
  script.addEventListener("error", () => { reject(new Error("Could not load Mermaid.")); }, { once: true });
  document.head.append(script);
  try { await promise; } finally { script.remove(); }
};

// Beyond this limit Mermaid substitutes a diagram of its own error message.
const maxTextSize = 50_000;

const loadMermaid = async (): Promise<Mermaid> => {
  await loadScript();
  const runtime: typeof globalThis & { readonly mermaid?: Mermaid } = globalThis;
  const renderer = runtime.mermaid;
  if (!renderer) { throw new Error("Mermaid is unavailable."); }
  renderer.initialize({
    flowchart: { useMaxWidth: false },
    fontFamily: "system-ui, sans-serif",
    htmlLabels: false,
    layout: "dagre",
    maxTextSize,
    securityLevel: "strict",
    startOnLoad: false,
    suppressErrorRendering: true,
    theme: "base",
    themeVariables: {
      edgeLabelBackground: "#f4f1f8", lineColor: "#736d81", primaryBorderColor: "#6244c9",
      primaryColor: "#ebe5fa", primaryTextColor: "#24212b",
    },
  });
  return renderer;
};

let mermaid: Promise<Mermaid> | false = false;
const idWords = 4;

const getMermaid = async (): Promise<Mermaid> => {
  mermaid ||= loadMermaid();
  try { return await mermaid; }
  catch (error) {
    mermaid = false;
    throw error;
  }
};

const renderSvg = async (renderer: Readonly<Pick<Mermaid, "render">>, source: string): Promise<string> => {
  const id = `observation-${crypto.getRandomValues(new Uint32Array(idWords)).join("-")}`;
  // Mermaid needs a connected SVG for layout. Keep its temporary DOM out of the record.
  const stage = document.createElement("div");
  stage.className = "observation-layout";
  document.body.append(stage);
  try {
    const { svg } = await renderer.render(id, source, stage);
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  } finally {
    stage.remove();
  }
};

const renderDiagram = async (source: string, signal: Lifetime): Promise<string> => {
  if (source.length > maxTextSize) { throw new Error("Diagram exceeds the Mermaid text limit."); }
  const renderer = await getMermaid();
  if (signal.aborted) { return ""; }
  return renderSvg(renderer, source);
};

export { observationDiagram, renderDiagram };
