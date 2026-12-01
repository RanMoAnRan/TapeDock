import { useState } from 'react';
import { CRON_PRESETS, parseColorInput, parseCronExpression } from '../../lib/devkitExtra';

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

export function CronTool() {
  const [expr, setExpr] = useState('*/5 9 * * 1-5');
  const parsed = parseCronExpression(expr);

  return (
    <section className="card devkit-card" aria-label="Cron 表达式解析">
      <div className="devkit-btn-row">
        {CRON_PRESETS.map((p) => (
          <button key={p.label} type="button" className="add-chip" onClick={() => setExpr(p.expr)}>
            {p.label}
          </button>
        ))}
      </div>

      <input
        type="text"
        className="search-input num"
        value={expr}
        onChange={(e) => setExpr(e.target.value)}
        placeholder="分 时 日 月 周，例如 */5 * * * *"
        spellCheck={false}
      />
      <div className="setting-label" style={{ fontSize: 10 }}>
        格式：分(0-59) 时(0-23) 日(1-31) 月(1-12) 周(0-6)
      </div>

      {parsed.ok ? (
        <>
          <div className="devkit-status ok">{parsed.summary}</div>
          <div className="devkit-result-box">
            <span className="setting-label">接下来 5 次触发时间</span>
            {parsed.nextRuns.length === 0 ? (
              <span className="setting-label">未来一年内无匹配时间</span>
            ) : (
              parsed.nextRuns.map((run, idx) => (
                <div key={run} className="devkit-kv-row num">
                  <span className="setting-label">#{idx + 1}</span>
                  <code className="devkit-code">{run}</code>
                </div>
              ))
            )}
          </div>
        </>
      ) : (
        <div className="devkit-status err">{parsed.error}</div>
      )}
    </section>
  );
}

export function ColorTool() {
  const [input, setInput] = useState('#2563EB');
  const [notice, setNotice] = useState<string | null>(null);
  const parsed = parseColorInput(input);

  const handleCopy = (val: string) => {
    void copyText(val).then((ok) => {
      setNotice(ok ? `已复制 ${val}` : '复制失败');
      window.setTimeout(() => setNotice(null), 1500);
    });
  };

  return (
    <section className="card devkit-card" aria-label="颜色转换">
      <div className="devkit-color-row">
        <input
          type="color"
          className="devkit-color-picker"
          aria-label="选择颜色"
          value={parsed.ok ? parsed.hex : '#2563EB'}
          onChange={(e) => setInput(e.target.value.toUpperCase())}
        />
        <input
          type="text"
          className="search-input num"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="#2563EB / rgb(37, 99, 235) / hsl(221, 83%, 53%)"
          spellCheck={false}
        />
      </div>

      {parsed.ok ? (
        <>
          <div className="devkit-color-swatch" style={{ backgroundColor: parsed.hex }}>
            <span className="devkit-swatch-tag num">{parsed.hex}</span>
          </div>
          <div className="devkit-result-box">
            {(
              [
                ['HEX', parsed.hex],
                ['RGB', parsed.rgb],
                ['HSL', parsed.hsl],
              ] as const
            ).map(([label, val]) => (
              <div key={label} className="devkit-kv-row">
                <span className="setting-label">{label}</span>
                <div className="devkit-kv-val">
                  <code className="devkit-code num">{val}</code>
                  <button type="button" className="add-chip" onClick={() => handleCopy(val)}>
                    复制
                  </button>
                </div>
              </div>
            ))}
          </div>
        </>
      ) : (
        <div className="devkit-status err">{parsed.error}</div>
      )}

      {notice && <div className="devkit-status ok">{notice}</div>}
    </section>
  );
}
