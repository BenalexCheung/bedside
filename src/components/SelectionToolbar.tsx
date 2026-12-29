import type { Anchor, Highlight } from '../types.ts';

export interface ToolbarState {
  anchor: Anchor;
  rect: DOMRect;
  highlight?: Highlight; // 点击已有划线时
}

const COLORS: Highlight['color'][] = ['yellow', 'blue', 'red'];

export function SelectionToolbar(props: {
  state: ToolbarState;
  onHighlight: (c: Highlight['color']) => void;
  onRemove: (h: Highlight) => void;
  onThought: () => void;
  onCopy: () => void;
}) {
  const { rect, highlight } = props.state;
  const top = rect.top > 64 ? rect.top - 52 : rect.bottom + 10;
  const left = Math.min(Math.max(12, rect.left + rect.width / 2 - 130), window.innerWidth - 272);
  // 阻止 mousedown 默认行为，避免点击工具栏时选区被清掉
  return (
    <div className="sel-toolbar" style={{ top, left }} onMouseDown={(e) => e.preventDefault()} onMouseUp={(e) => e.stopPropagation()}>
      {highlight ? (
        <button onClick={() => props.onRemove(highlight)}>删除划线</button>
      ) : (
        COLORS.map((c) => <button key={c} className={`dot dot-${c}`} aria-label={`划线 ${c}`} onClick={() => props.onHighlight(c)} />)
      )}
      <button onClick={props.onThought}>写想法</button>
      <button onClick={props.onCopy}>复制</button>
    </div>
  );
}
