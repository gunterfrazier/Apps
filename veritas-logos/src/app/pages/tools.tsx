// ---------- The Tools tab ----------
// One place for searching and studying: the search, every tool as a block (pinned and most used first), then the
// study hub's ways into the current passage and every deeper tool. Edit lets the reader drag blocks and pin them.
import { useRef, useState } from "react";
import { moveTool, orderTools, resetToolOrder, setToolMode, togglePin, useToolPrefs, type Tool } from "../tools";
import { Icon, openTool, ToolIcon } from "../dock";
import { SearchView } from "./explore";
import { StudyHome } from "./hubs";

export function ToolsPage() {
  const [editing, setEditing] = useState(false);
  return (
    <div className="page tools-page">
      <div className="tools-head">
        <h1 className="page-title">{editing ? "Arrange tools" : "Tools"}</h1>
        <button type="button" className={`btn small${editing ? " primary" : ""}`} aria-pressed={editing} onClick={() => setEditing(!editing)}>{editing ? "Done" : "Edit"}</button>
      </div>
      {editing ? <ToolBlocks editing /> : <SearchView memory="vl.search.tools" idle={<><ToolBlocks editing={false} /><StudyHome embedded /></>} />}
    </div>
  );
}

function ToolBlocks({ editing }: { editing: boolean }) {
  const prefs = useToolPrefs();
  const tools = orderTools(prefs);
  const [dragging, setDragging] = useState<string | null>(null);
  const grid = useRef<HTMLDivElement>(null);
  const headed = !editing && prefs.mode === "used";

  // Dragging by the grip: the block moves into the place under the finger as it goes.
  const startDrag = (tool: Tool) => (e: React.PointerEvent<HTMLSpanElement>) => {
    e.preventDefault();
    const grip = e.currentTarget;
    grip.setPointerCapture(e.pointerId);
    setDragging(tool.id);
    const move = (ev: PointerEvent) => {
      const blocks = Array.from(grid.current?.querySelectorAll<HTMLElement>("[data-tool]") ?? []);
      const over = blocks.find((b) => { const r = b.getBoundingClientRect(); return ev.clientX >= r.left && ev.clientX <= r.right && ev.clientY >= r.top && ev.clientY <= r.bottom; });
      if (!over || over.dataset.tool === tool.id) return;
      moveTool(tool.id, blocks.indexOf(over));
    };
    const end = () => { setDragging(null); grip.removeEventListener("pointermove", move); grip.removeEventListener("pointerup", end); grip.removeEventListener("pointercancel", end); };
    grip.addEventListener("pointermove", move);
    grip.addEventListener("pointerup", end);
    grip.addEventListener("pointercancel", end);
  };

  return (
    <section className="tool-blocks" aria-labelledby="tool-blocks-title">
      {editing ? (
        <>
          <p className="fine">Drag a block by its handle, or use the arrows, to move it. {prefs.mode === "used" ? "A moved or pinned block stays where it is; the rest follow how often you use them." : "Blocks stay in your order."}</p>
          <div className="seg" role="group" aria-label="Order of the blocks">
            <button type="button" className={prefs.mode === "used" ? "on" : ""} aria-pressed={prefs.mode === "used"} onClick={() => setToolMode("used")}>Most used first</button>
            <button type="button" className={prefs.mode === "mine" ? "on" : ""} aria-pressed={prefs.mode === "mine"} onClick={() => setToolMode("mine")}>My order only</button>
          </div>
        </>
      ) : null}
      <h2 id="tool-blocks-title" className={editing ? "visually-hidden" : "sec-label"}>{headed ? "Pinned and most used" : "Your tools"}</h2>
      <div ref={grid} className={`tool-grid${editing ? " editing" : ""}`}>
        {tools.map((t, i) => {
          const pinned = prefs.pinned[t.id] !== undefined;
          if (!editing) return (
            <button key={t.id} type="button" data-tool={t.id} className="tool-block" onClick={() => openTool(t, "toolbox")}>
              <ToolIcon tool={t} /><span className="tool-block-text"><strong>{t.name}</strong><span>{t.sub}</span></span>
              {pinned && prefs.mode === "used" && <span className="tool-pin" title="Pinned"><Icon name="pin" size={14} width={2.2} /><span className="visually-hidden">Pinned</span></span>}
            </button>
          );
          return (
            <div key={t.id} data-tool={t.id} className={`tool-block${dragging === t.id ? " dragging" : ""}`}>
              <ToolIcon tool={t} /><span className="tool-block-text"><strong>{t.name}</strong><span>{t.sub}</span></span>
              <span className="tool-grip" onPointerDown={startDrag(t)} aria-hidden="true"><Icon name="grip" size={18} width={1.6} /></span>
              <span className="tool-edit-row">
                <button type="button" className="icon-btn" aria-label={`Move ${t.name} earlier`} disabled={i === 0} onClick={() => moveTool(t.id, i - 1)}>‹</button>
                <button type="button" className="icon-btn" aria-label={`Move ${t.name} later`} disabled={i === tools.length - 1} onClick={() => moveTool(t.id, i + 1)}>›</button>
                {prefs.mode === "used" && (
                  <button type="button" className={`icon-btn pin-btn${pinned ? " on" : ""}`} aria-pressed={pinned} aria-label={pinned ? `Unpin ${t.name}` : `Pin ${t.name} here`} onClick={() => togglePin(t.id)}><Icon name="pin" size={15} width={2} /></button>
                )}
              </span>
            </div>
          );
        })}
      </div>
      {editing && <button type="button" className="btn small" onClick={resetToolOrder}>Reset to most used</button>}
    </section>
  );
}
