import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { SearchPanel } from '../components/SearchPanel.tsx';
import { SelectionToolbar, type ToolbarState } from '../components/SelectionToolbar.tsx';
import { SettingsPanel } from '../components/SettingsPanel.tsx';
import { ThoughtsPanel } from '../components/ThoughtsPanel.tsx';
import { TocPanel } from '../components/TocPanel.tsx';
import { dataUrl } from '../config.ts';
import { bookPercent, fetchBook, fetchChapter } from '../lib/books.ts';
import * as local from '../lib/local.ts';
import { loadThoughts, type ThoughtsSource } from '../lib/thoughts.ts';
import type { Anchor, BookDetail, Chapter, Highlight, Thought, TocItem } from '../types.ts';

type Panel = 'toc' | 'settings' | 'thoughts' | 'search' | null;

interface Mark {
  s: number;
  e: number;
  cls: string;
  hid?: string;
}

/** 把段落按划线/想法区间切成片段渲染 */
function renderText(text: string, marks: Mark[]) {
  if (!marks.length) return text;
  const cuts = new Set([0, text.length]);
  for (const m of marks) {
    cuts.add(Math.max(0, Math.min(text.length, m.s)));
    cuts.add(Math.max(0, Math.min(text.length, m.e)));
  }
  const points = [...cuts].sort((a, b) => a - b);
  const out: React.ReactNode[] = [];
  for (let i = 0; i < points.length - 1; i++) {
    const [a, b] = [points[i], points[i + 1]];
    const covering = marks.filter((m) => m.s <= a && m.e >= b);
    const seg = text.slice(a, b);
    if (!covering.length) out.push(seg);
    else {
      const hid = covering.find((m) => m.hid)?.hid;
      out.push(
        <span key={a} className={covering.map((m) => m.cls).join(' ')} data-hid={hid}>
          {seg}
        </span>,
      );
    }
  }
  return out;
}

const IMAGE_RE = /^!\[([^\]]*)\]\((.+)\)$/s;
const SEPARATOR_RE = /^[*＊·•\s]{3,}$/;
const CAPTION_RE = /^（[图圖][，,）)]|^▲/;

/** 段落类型：插图 / 分隔符 / 图说（txt 中残留的） / 正文 */
function paragraphKind(text: string) {
  if (IMAGE_RE.test(text)) return 'image' as const;
  if (SEPARATOR_RE.test(text)) return 'separator' as const;
  if (CAPTION_RE.test(text)) return 'caption' as const;
  return 'text' as const;
}

/** 校正锚点：如果段落文本变动导致偏移失效，就按原文重新查找 */
function resolveAnchor(paragraphs: string[], a: Anchor): Anchor | null {
  // 公开引用可能被截断为“开头…”，此时按前缀匹配，长度沿用原偏移
  const truncated = a.quote.endsWith('…') && a.e - a.s > a.quote.length - 1;
  const needle = truncated ? a.quote.slice(0, -1) : a.quote;
  const len = truncated ? a.e - a.s : a.quote.length;
  const text = paragraphs[a.p];
  if (text && text.slice(a.s, a.s + needle.length) === needle) return a;
  if (text) {
    const at = text.indexOf(needle);
    if (at >= 0) return { ...a, s: at, e: at + len };
  }
  const p = paragraphs.findIndex((t) => t.includes(needle));
  if (p < 0) return null;
  const s = paragraphs[p].indexOf(needle);
  return { ...a, p, s, e: s + len };
}

function selectionAnchor(sel: Selection, paragraphs: string[]): { anchor: Anchor; rect: DOMRect } | null {
  if (sel.isCollapsed || !sel.rangeCount) return null;
  const range = sel.getRangeAt(0);
  const el = (n: Node) => (n.nodeType === 1 ? (n as Element) : n.parentElement);
  const startP = el(range.startContainer)?.closest<HTMLElement>('[data-p]');
  const endP = el(range.endContainer)?.closest<HTMLElement>('[data-p]');
  if (!startP) return null;
  const textEl = startP.querySelector('.ptext');
  if (!textEl) return null; // 插图、分隔符不能划线
  const p = Number(startP.dataset.p);
  const measure = document.createRange();
  measure.selectNodeContents(textEl);
  measure.setEnd(range.startContainer, range.startOffset);
  const s = measure.toString().length;
  let e = paragraphs[p].length;
  if (endP === startP) {
    measure.setEnd(range.endContainer, range.endOffset);
    e = measure.toString().length;
  }
  if (e <= s) return null;
  return { anchor: { p, s, e, quote: paragraphs[p].slice(s, e) }, rect: range.getBoundingClientRect() };
}

export function Reader() {
  const { bookId = '', chapterId = '' } = useParams();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  // 从搜索结果跳转过来：?p=段落&s=起&e=止
  const jump = useMemo(() => {
    const p = params.get('p');
    return p == null ? null : { p: Number(p), s: Number(params.get('s') ?? 0), e: Number(params.get('e') ?? 0) };
  }, [params]);
  const [meta, setMeta] = useState<{ book: BookDetail; toc: TocItem[] }>();
  const [chapter, setChapter] = useState<Chapter>();
  const [settings, setSettings] = useState(local.getSettings);
  const [highlights, setHighlights] = useState<Highlight[]>(() => local.getHighlights(bookId));
  const [thoughts, setThoughts] = useState<{ list: Thought[]; source: ThoughtsSource }>({ list: [], source: 'local' });
  const [panel, setPanel] = useState<Panel>(null);
  const [focusP, setFocusP] = useState<number | null>(null);
  const [compose, setCompose] = useState<Anchor | null | undefined>(undefined); // undefined = 不在编辑
  const [toolbar, setToolbar] = useState<ToolbarState | null>(null);
  const [chromeVisible, setChromeVisible] = useState(true);
  const [percent, setPercent] = useState(0);
  const articleRef = useRef<HTMLElement>(null);

  useEffect(() => {
    fetchBook(bookId).then(setMeta);
    setHighlights(local.getHighlights(bookId));
  }, [bookId]);

  useEffect(() => {
    setChapter(undefined);
    setToolbar(null);
    setFocusP(null);
    fetchChapter(bookId, chapterId).then(setChapter);
  }, [bookId, chapterId]);

  const reloadThoughts = useCallback(() => {
    loadThoughts(bookId, chapterId).then(setThoughts, console.error);
  }, [bookId, chapterId]);
  useEffect(reloadThoughts, [reloadThoughts]);

  // 主题作用到整个页面背景
  useEffect(() => {
    document.documentElement.dataset.theme = settings.theme;
    local.saveSettings(settings);
    return () => void delete document.documentElement.dataset.theme;
  }, [settings]);

  // 恢复阅读位置
  useEffect(() => {
    if (!chapter) return;
    if (jump) {
      requestAnimationFrame(() => document.querySelector(`[data-p="${jump.p}"]`)?.scrollIntoView({ block: 'center' }));
      return;
    }
    const saved = local.getProgress(bookId);
    const target = saved?.chapterId === chapterId ? saved.paragraph : 0;
    requestAnimationFrame(() => {
      if (target > 0) document.querySelector(`[data-p="${target}"]`)?.scrollIntoView({ block: 'start' });
      else window.scrollTo(0, 0);
    });
  }, [chapter, bookId, chapterId, jump]);

  // 记录阅读位置：取视口顶部第一个可见段落
  useEffect(() => {
    if (!chapter || !meta) return;
    const idx = meta.toc.findIndex((c) => c.id === chapterId);
    if (idx < 0) return;
    let timer = 0;
    const onScroll = () => {
      setToolbar(null);
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        const nodes = articleRef.current?.querySelectorAll<HTMLElement>('[data-p]') ?? [];
        let p = 0;
        for (const n of nodes) {
          if (n.getBoundingClientRect().bottom > 80) {
            p = Number(n.dataset.p);
            break;
          }
        }
        const doc = document.documentElement;
        const frac = Math.min(1, window.scrollY / Math.max(1, doc.scrollHeight - doc.clientHeight));
        const pct = bookPercent(meta.toc, idx, frac);
        setPercent(pct);
        local.setProgress(bookId, { chapterId, paragraph: p, percent: pct, updatedAt: new Date().toISOString() });
      }, 300);
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      window.clearTimeout(timer);
    };
  }, [chapter, meta, bookId, chapterId]);

  const idx = meta?.toc.findIndex((c) => c.id === chapterId) ?? -1;
  const prev = idx > 0 ? meta!.toc[idx - 1] : undefined;
  const next = meta && idx >= 0 && idx < meta.toc.length - 1 ? meta.toc[idx + 1] : undefined;
  const go = useCallback((c?: TocItem) => c && navigate(`/book/${bookId}/read/${c.id}`), [navigate, bookId]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest('textarea, input')) return;
      if (e.key === 'ArrowLeft') go(prev);
      if (e.key === 'ArrowRight') go(next);
      if (e.key === 'Escape') (setPanel(null), setToolbar(null));
      if (e.key === '/' || ((e.metaKey || e.ctrlKey) && e.key === 'k')) {
        e.preventDefault();
        setPanel('search');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [go, prev, next]);

  // 每段的标注
  const { marksByP, countByP } = useMemo(() => {
    const marksByP = new Map<number, Mark[]>();
    const countByP = new Map<number, number>();
    if (!chapter) return { marksByP, countByP };
    const push = (a: Anchor, m: Omit<Mark, 's' | 'e'>) => {
      const r = resolveAnchor(chapter.paragraphs, a);
      if (!r) return null;
      marksByP.set(r.p, [...(marksByP.get(r.p) ?? []), { s: r.s, e: r.e, ...m }]);
      return r;
    };
    for (const h of highlights) if (h.chapterId === chapterId) push(h.anchor, { cls: `hl hl-${h.color}`, hid: h.id });
    if (jump && jump.e > jump.s) marksByP.set(jump.p, [...(marksByP.get(jump.p) ?? []), { s: jump.s, e: jump.e, cls: 'search-mark' }]);
    for (const t of thoughts.list) {
      if (!t.anchor) continue;
      const r = push(t.anchor, { cls: 'th' });
      if (r) countByP.set(r.p, (countByP.get(r.p) ?? 0) + 1);
    }
    return { marksByP, countByP };
  }, [chapter, highlights, thoughts, chapterId, jump]);

  const onMouseUp = (e: React.MouseEvent) => {
    if (!chapter) return;
    const target = e.target as HTMLElement;
    const sel = window.getSelection();
    const hit = sel && selectionAnchor(sel, chapter.paragraphs);
    if (hit) {
      setToolbar({ ...hit });
      return;
    }
    const hid = target.closest<HTMLElement>('[data-hid]')?.dataset.hid;
    if (hid) {
      const h = highlights.find((x) => x.id === hid)!;
      setToolbar({ anchor: h.anchor, rect: target.getBoundingClientRect(), highlight: h });
      return;
    }
    if (target.closest('.th')) {
      openThoughts(Number(target.closest<HTMLElement>('[data-p]')!.dataset.p));
      return;
    }
    if (!target.closest('button, a')) setChromeVisible((v) => !v);
    setToolbar(null);
  };

  const openThoughts = (p: number | null) => {
    setFocusP(p);
    setCompose(undefined);
    setPanel('thoughts');
  };

  if (!meta || !chapter) return <div className="page loading">加载中…</div>;

  const showPartTitle = chapter.part && (idx === 0 || meta.toc[idx - 1].part !== chapter.part);

  return (
    <div className={`reader font-${settings.font}`} style={{ '--fs': `${settings.fontSize}px`, '--lh': settings.lineHeight, '--w': `${settings.width}px` } as React.CSSProperties}>
      <header className={`reader-top ${chromeVisible ? '' : 'hidden'}`}>
        <Link to={`/book/${bookId}`} className="link">
          ← {meta.book.title}
        </Link>
        <span className="muted small">{chapter.title}</span>
        <span className="muted small">{percent}%</span>
      </header>

      <article ref={articleRef} className="chapter" onMouseUp={onMouseUp}>
        {showPartTitle && <div className="part-title">{chapter.part}</div>}
        <h1>{chapter.title}</h1>
        {chapter.paragraphs.map((text, i) => {
          const kind = paragraphKind(text);
          if (kind === 'image') {
            const [, caption, src] = text.match(IMAGE_RE)!;
            return (
              <figure key={i} data-p={i}>
                <img src={/^https?:/.test(src) ? src : dataUrl(src)} alt={caption} loading="lazy" referrerPolicy="no-referrer" />
                {caption && <figcaption>{caption}</figcaption>}
              </figure>
            );
          }
          if (kind === 'separator')
            return (
              <div key={i} data-p={i} className="separator">
                ＊　＊　＊
              </div>
            );
          return (
            <p key={i} data-p={i} className={kind === 'caption' ? 'caption' : undefined}>
              <span className="ptext">{renderText(text, marksByP.get(i) ?? [])}</span>
              {countByP.get(i) ? (
                <button className="badge" onClick={() => openThoughts(i)} title="查看想法">
                  {countByP.get(i)}
                </button>
              ) : null}
            </p>
          );
        })}

        <footer className="chapter-nav">
          {prev ? <button className="btn" onClick={() => go(prev)}>上一章</button> : <span />}
          <button className="link" onClick={() => openThoughts(null)}>
            本章想法 {thoughts.list.length || ''}
          </button>
          {next ? <button className="btn btn-primary" onClick={() => go(next)}>下一章</button> : <span className="muted">全书完</span>}
        </footer>
      </article>

      <nav className={`reader-bar ${chromeVisible ? '' : 'hidden'}`}>
        <button onClick={() => setPanel(panel === 'toc' ? null : 'toc')}>目录</button>
        <button onClick={() => (panel === 'thoughts' ? setPanel(null) : openThoughts(null))}>想法 {thoughts.list.length || ''}</button>
        <button onClick={() => setPanel(panel === 'search' ? null : 'search')}>搜索</button>
        <button onClick={() => setPanel(panel === 'settings' ? null : 'settings')}>设置</button>
      </nav>

      {toolbar && (
        <SelectionToolbar
          state={toolbar}
          onHighlight={(color) => {
            const h: Highlight = { id: crypto.randomUUID(), bookId, chapterId, anchor: toolbar.anchor, color, createdAt: new Date().toISOString() };
            local.addHighlight(h);
            setHighlights(local.getHighlights(bookId));
            window.getSelection()?.removeAllRanges();
            setToolbar(null);
          }}
          onRemove={(h) => {
            local.removeHighlight(bookId, h.id);
            setHighlights(local.getHighlights(bookId));
            setToolbar(null);
          }}
          onThought={() => {
            setFocusP(toolbar.anchor.p);
            setCompose(toolbar.anchor);
            setPanel('thoughts');
            window.getSelection()?.removeAllRanges();
            setToolbar(null);
          }}
          onCopy={() => {
            navigator.clipboard.writeText(toolbar.anchor.quote);
            setToolbar(null);
          }}
        />
      )}

      {panel && <div className="scrim" onClick={() => setPanel(null)} />}
      {panel === 'toc' && <TocPanel bookId={bookId} toc={meta.toc} current={chapterId} onClose={() => setPanel(null)} />}
      {panel === 'search' && (
        <aside className="drawer drawer-right">
          <SearchPanel scope={{ bookId, title: meta.book.title }} autoFocus onPick={() => setPanel(null)} />
        </aside>
      )}
      {panel === 'settings' && <SettingsPanel value={settings} onChange={setSettings} />}
      {panel === 'thoughts' && (
        <ThoughtsPanel
          book={meta.book}
          chapter={chapter}
          thoughts={thoughts}
          focusP={focusP}
          compose={compose}
          onCompose={setCompose}
          onClearFocus={() => setFocusP(null)}
          onChanged={reloadThoughts}
          onClose={() => setPanel(null)}
        />
      )}
    </div>
  );
}
