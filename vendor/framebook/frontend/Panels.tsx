import type { ReactElement } from "react";
import { ancestors, bounds, editable, nodeName, orderedNodes, visible } from "../core/edit";
import type { CaptureNode, Frame, LayerState } from "../core/model";
import { CommitField, Icon, Tool } from "./controls";

type FrameProps = {
  frame?: Frame;
  selected?: CaptureNode;
  original: boolean;
  select: (id: string) => void;
};

export function ItemList({
  frame,
  selected,
  original,
  query,
  setQuery,
  select,
  toggle,
  toggleDrawing,
  context,
}: FrameProps & {
  query: string;
  setQuery: (s: string) => void;
  toggle: (id: string) => void;
  toggleDrawing: () => void;
  context: (x: number, y: number, n: CaptureNode) => void;
}): ReactElement {
  const filter = query.trim().toLocaleLowerCase();
  const drawing = frame?.edits.drawing;
  const items = frame
    ? orderedNodes(frame).filter((node) =>
        [nodeName(frame, node), node.id, node.sourceID ?? ""].some((s) =>
          s.toLocaleLowerCase().includes(filter),
        ),
      )
    : [];
  const showDrawing = drawing && "drawings".includes(filter);
  const count = (frame?.manifest.nodes.length ?? 0) + (drawing ? 1 : 0);
  return (
    <aside className="item-panel" aria-label="Frame items">
      <div className="panel-title">
        <Icon name="stack" />
        <h2>Frame items</h2>
        <span className="count">{count}</span>
      </div>
      <div className="search-wrap">
        <Icon name="find" size={14} />
        <input
          type="search"
          placeholder="Find a name or identifier"
          aria-label="Find a name or identifier"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>
      <div className="item-list">
        {frame && (
          <div className="list-heading" title={frame.name}>
            <Icon name="frame" size={14} />
            {frame.name}
          </div>
        )}
        {showDrawing && (
          <div className={"item drawing-row" + (!drawing.visible || original ? " muted-item" : "")}>
            <span className="item-content">
              <Icon name="pen" />
              <span>Drawings</span>
            </span>
            <Tool
              name={drawing.visible ? "eye" : "hidden"}
              label={drawing.visible ? "Hide drawings" : "Show drawings"}
              action={toggleDrawing}
              disabled={original}
            />
          </div>
        )}
        {frame &&
          items.map((node) => {
            const groups = ancestors(frame, node);
            const group = frame.manifest.nodes.some((n) => n.parentID === node.id);
            const name = nodeName(frame, node);
            const localVisible = frame.edits.layers.find((l) => l.id === node.id)?.visible !== false;
            const shown = original ? !node.sourceID : visible(frame, node);
            return (
              <div
                key={node.id}
                className={
                  "item" + (selected?.id === node.id ? " selected" : "") + (!shown ? " muted-item" : "")
                }
                onContextMenu={(e) => {
                  e.preventDefault();
                  select(node.id);
                  context(e.clientX, e.clientY, node);
                }}
              >
                <button
                  className="item-content"
                  style={{ paddingLeft: 7 + Math.min(groups.length, 5) * 10 }}
                  onClick={() => select(node.id)}
                  aria-pressed={selected?.id === node.id}
                >
                  <Icon name={group ? "stack" : "item"} size={15} />
                  <span className="item-label">
                    <strong title={name}>{name}</strong>
                    <small title={node.sourceID ?? node.id}>{node.sourceID ?? node.id}</small>
                  </span>
                </button>
                {editable(frame, node) ? (
                  <Tool
                    name={localVisible ? "eye" : "hidden"}
                    label={(localVisible ? "Hide " : "Show ") + name}
                    action={() => toggle(node.id)}
                    disabled={original}
                  />
                ) : (
                  <span className="locked" title="This item shares an image with its group">
                    <Icon name="lock" size={13} />
                  </span>
                )}
              </div>
            );
          })}
        {!items.length && !showDrawing && (
          <div className="side-empty">
            <Icon name={filter ? "find" : "stack"} size={26} />
            <span>
              {filter
                ? "No matching items"
                : frame
                  ? "No named items"
                  : "Select a frame to see its items"}
            </span>
          </div>
        )}
      </div>
    </aside>
  );
}

export function Inspector({
  frame,
  selected,
  original,
  comments,
  layerChange,
  reorder,
  copy,
  paste,
  canPaste,
  select,
}: FrameProps & {
  comments: (s: string) => void;
  layerChange: (id: string, changes: Partial<LayerState>) => void;
  reorder: (forward: boolean) => void;
  copy: () => void;
  paste: () => void;
  canPaste: boolean;
}): ReactElement {
  const state =
    frame && selected && editable(frame, selected)
      ? frame.edits.layers.find((l) => l.id === selected.id)
      : undefined;
  const hiddenBy =
    frame && selected
      ? ancestors(frame, selected).find((n) =>
          frame.edits.layers.some((l) => l.id === n.layerID && !l.visible),
        )
      : undefined;
  const rect = frame && selected ? (original ? selected.frame : bounds(frame, selected)) : undefined;
  const digits = (v: number): string => String(Math.round(v * 10) / 10);
  const siblings =
    frame && selected
      ? orderedNodes(frame).filter((n) => n.parentID === selected.parentID && editable(frame, n))
      : [];
  const index = siblings.findIndex((n) => n.id === selected?.id);
  return (
    <aside className="inspector" aria-label="Inspector">
      <div className="panel-title">
        <Icon name="inspect" />
        <h2>Inspector</h2>
      </div>
      {frame ? (
        <>
          <section className="inspector-section">
            <label htmlFor="frame-comments" className="field-title">
              Frame comments
            </label>
            <textarea
              id="frame-comments"
              value={frame.comments}
              onChange={(e) => comments(e.target.value)}
              placeholder="Add comments for the export prompt…"
            />
          </section>
          {selected && rect ? (
            <section className="inspector-section">
              <h3>Selected item</h3>
              <label className="field">
                <span>Name</span>
                <CommitField
                  value={nodeName(frame, selected)}
                  label="Item name"
                  disabled={!state || original}
                  onCommit={(name) => layerChange(selected.id, { name })}
                />
              </label>
              <div className="source-id" title={selected.sourceID ?? selected.id}>
                {selected.sourceID ?? selected.id}
              </div>
              <div className="geometry">
                ({digits(rect.x)}, {digits(rect.y)}) · {digits(rect.width)} × {digits(rect.height)} pt
              </div>
              {selected.parentID && (
                <button className="text-action" onClick={() => select(selected.parentID!)}>
                  Select containing group
                </button>
              )}
              {state ? (
                <>
                  <h3 className="spaced">Item offset</h3>
                  <div className="coordinate-row">
                    {(["X", "Y"] as const).map((axis) => {
                      const key = axis === "X" ? "offsetX" : "offsetY";
                      return (
                        <label key={key}>
                          <span>{axis}</span>
                          <CommitField
                            label={axis + " offset"}
                            numeric
                            value={digits(state[key])}
                            disabled={original}
                            onCommit={(v) => layerChange(selected.id, { [key]: Number(v) })}
                          />
                        </label>
                      );
                    })}
                  </div>
                  <label className="visibility">
                    <span>Visible</span>
                    <input
                      type="checkbox"
                      checked={state.visible}
                      disabled={original}
                      onChange={(e) => layerChange(selected.id, { visible: e.target.checked })}
                    />
                  </label>
                  {hiddenBy && <p className="note">Hidden by {nodeName(frame, hiddenBy)}</p>}
                  <div className="pair">
                    <button disabled={original || index <= 0} onClick={() => reorder(false)}>
                      Back
                    </button>
                    <button
                      disabled={original || index < 0 || index === siblings.length - 1}
                      onClick={() => reorder(true)}
                    >
                      Front
                    </button>
                  </div>
                </>
              ) : (
                <p className="note">This item shares an image with its group.</p>
              )}
              <div className="pair spaced">
                <button disabled={original || !state} onClick={copy}>
                  Copy item
                </button>
                <button disabled={!canPaste} onClick={paste}>
                  Paste item
                </button>
              </div>
            </section>
          ) : (
            <section className="inspector-empty">
              <Icon name="inspect" size={27} />
              <h3>Select an item</h3>
              <p>Click an item on the canvas or choose one from Frame items.</p>
              <button disabled={!canPaste} onClick={paste}>
                Paste item
              </button>
            </section>
          )}
        </>
      ) : (
        <div className="side-empty">
          <Icon name="inspect" size={26} />
          <span>Select a frame to inspect it</span>
        </div>
      )}
    </aside>
  );
}
