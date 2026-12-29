import type { ReaderSettings } from '../lib/local.ts';

const THEMES: { id: ReaderSettings['theme']; label: string }[] = [
  { id: 'white', label: '白' },
  { id: 'paper', label: '纸' },
  { id: 'green', label: '护眼' },
  { id: 'dark', label: '夜间' },
];

export function SettingsPanel({ value, onChange }: { value: ReaderSettings; onChange: (s: ReaderSettings) => void }) {
  const set = <K extends keyof ReaderSettings>(k: K, v: ReaderSettings[K]) => onChange({ ...value, [k]: v });
  return (
    <aside className="sheet settings">
      <div className="row">
        <span>字号</span>
        <button onClick={() => set('fontSize', Math.max(14, value.fontSize - 1))}>A−</button>
        <span className="value">{value.fontSize}</span>
        <button onClick={() => set('fontSize', Math.min(30, value.fontSize + 1))}>A+</button>
      </div>
      <div className="row">
        <span>行距</span>
        {[1.6, 1.9, 2.2].map((lh) => (
          <button key={lh} className={value.lineHeight === lh ? 'on' : ''} onClick={() => set('lineHeight', lh)}>
            {lh === 1.6 ? '紧凑' : lh === 1.9 ? '适中' : '宽松'}
          </button>
        ))}
      </div>
      <div className="row">
        <span>字体</span>
        <button className={value.font === 'serif' ? 'on' : ''} onClick={() => set('font', 'serif')}>宋体</button>
        <button className={value.font === 'sans' ? 'on' : ''} onClick={() => set('font', 'sans')}>黑体</button>
      </div>
      <div className="row">
        <span>背景</span>
        {THEMES.map((t) => (
          <button key={t.id} className={`swatch swatch-${t.id} ${value.theme === t.id ? 'on' : ''}`} onClick={() => set('theme', t.id)}>
            {t.label}
          </button>
        ))}
      </div>
    </aside>
  );
}
