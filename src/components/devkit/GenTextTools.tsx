import { useEffect, useState } from 'react';
import {
  computeTextStats,
  convertCase,
  digestTextHex,
  generatePassword,
  generateUuidV4,
  transformLines,
  type CaseStyle,
} from '../../lib/devkitExtra';

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

export function GeneratorTool() {
  const [uuids, setUuids] = useState<string[]>(() => [generateUuidV4()]);
  const [pwdLen, setPwdLen] = useState(16);
  const [useSymbols, setUseSymbols] = useState(false);
  const [pwd, setPwd] = useState(() =>
    generatePassword(16, { upper: true, lower: true, digits: true, symbols: false })
  );
  const [hashInput, setHashInput] = useState('hello world');
  const [sha256, setSha256] = useState('');
  const [sha1, setSha1] = useState('');
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void Promise.all([
      digestTextHex(hashInput, 'SHA-256'),
      digestTextHex(hashInput, 'SHA-1'),
    ])
      .then(([h256, h1]) => {
        if (!active) return;
        setSha256(h256);
        setSha1(h1);
      })
      .catch(() => {
        if (!active) return;
        setSha256('');
        setSha1('');
      });
    return () => {
      active = false;
    };
  }, [hashInput]);

  const handleCopy = (val: string, label: string) => {
    void copyText(val).then((ok) => {
      setNotice(ok ? `已复制 ${label}` : '复制失败');
      window.setTimeout(() => setNotice(null), 1500);
    });
  };

  const regenPassword = (len = pwdLen, symbols = useSymbols) => {
    setPwd(generatePassword(len, { upper: true, lower: true, digits: true, symbols }));
  };

  return (
    <section className="card devkit-card" aria-label="生成与哈希">
      <div className="devkit-section">
        <div className="devkit-section-head">
          <span className="setting-label">UUID v4</span>
          <div className="devkit-btn-row">
            <button type="button" className="add-chip" onClick={() => setUuids([generateUuidV4()])}>
              生成 1 个
            </button>
            <button
              type="button"
              className="add-chip"
              onClick={() => setUuids(Array.from({ length: 5 }, () => generateUuidV4()))}
            >
              生成 5 个
            </button>
            <button type="button" className="add-chip" onClick={() => handleCopy(uuids.join('\n'), 'UUID')}>
              复制
            </button>
          </div>
        </div>
        <pre className="devkit-pre num">{uuids.join('\n')}</pre>
      </div>

      <div className="devkit-section">
        <div className="devkit-section-head">
          <span className="setting-label">随机密码 / Token</span>
          <div className="devkit-btn-row">
            {[12, 16, 24, 32].map((len) => (
              <button
                key={len}
                type="button"
                className={`add-chip ${pwdLen === len ? 'pinned' : ''}`}
                onClick={() => {
                  setPwdLen(len);
                  regenPassword(len, useSymbols);
                }}
              >
                {len}位
              </button>
            ))}
          </div>
        </div>
        <div className="devkit-kv-row">
          <label className="setting-label" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
            <input
              type="checkbox"
              checked={useSymbols}
              onChange={(e) => {
                setUseSymbols(e.target.checked);
                regenPassword(pwdLen, e.target.checked);
              }}
            />
            含符号
          </label>
          <div className="devkit-btn-row">
            <button type="button" className="add-chip" onClick={() => regenPassword()}>
              换一个
            </button>
            <button type="button" className="add-chip" onClick={() => handleCopy(pwd, '随机密码')}>
              复制
            </button>
          </div>
        </div>
        <code className="devkit-code num" style={{ maxWidth: 'none' }}>{pwd}</code>
      </div>

      <div className="devkit-section">
        <div className="devkit-section-head">
          <span className="setting-label">文本摘要 (SHA-256 / SHA-1)</span>
        </div>
        <input
          type="text"
          className="search-input num"
          value={hashInput}
          onChange={(e) => setHashInput(e.target.value)}
          placeholder="输入待计算哈希的文本"
        />
        <div className="devkit-result-box">
          <div className="devkit-kv-row">
            <span className="setting-label">SHA-256</span>
            <button type="button" className="add-chip" onClick={() => handleCopy(sha256, 'SHA-256')}>
              复制
            </button>
          </div>
          <code className="devkit-code num" style={{ maxWidth: 'none' }}>{sha256 || '--'}</code>
          <div className="devkit-kv-row">
            <span className="setting-label">SHA-1</span>
            <button type="button" className="add-chip" onClick={() => handleCopy(sha1, 'SHA-1')}>
              复制
            </button>
          </div>
          <code className="devkit-code num" style={{ maxWidth: 'none' }}>{sha1 || '--'}</code>
        </div>
      </div>

      {notice && <div className="devkit-status ok">{notice}</div>}
    </section>
  );
}

const CASE_BUTTONS: Array<{ style: CaseStyle; label: string }> = [
  { style: 'camel', label: 'camelCase' },
  { style: 'pascal', label: 'PascalCase' },
  { style: 'snake', label: 'snake_case' },
  { style: 'kebab', label: 'kebab-case' },
  { style: 'constant', label: 'CONST_CASE' },
];

export function TextTool() {
  const [text, setText] = useState('user_order_id\ncreated_at\nuser_order_id');
  const [notice, setNotice] = useState<string | null>(null);
  const stats = computeTextStats(text);

  return (
    <section className="card devkit-card" aria-label="命名与文本工具">
      <div className="devkit-btn-row">
        {CASE_BUTTONS.map((btn) => (
          <button
            key={btn.style}
            type="button"
            className="add-chip"
            onClick={() => setText((prev) => convertCase(prev, btn.style))}
          >
            {btn.label}
          </button>
        ))}
      </div>

      <div className="devkit-btn-row">
        <button type="button" className="add-chip" onClick={() => setText((prev) => transformLines(prev, 'dedupe'))}>
          行去重
        </button>
        <button type="button" className="add-chip" onClick={() => setText((prev) => transformLines(prev, 'sort_asc'))}>
          A→Z
        </button>
        <button type="button" className="add-chip" onClick={() => setText((prev) => transformLines(prev, 'sort_desc'))}>
          Z→A
        </button>
        <button type="button" className="add-chip" onClick={() => setText((prev) => transformLines(prev, 'trim_empty'))}>
          去空行
        </button>
        <button
          type="button"
          className="add-chip"
          onClick={() =>
            void copyText(text).then((ok) => {
              setNotice(ok ? '已复制文本' : '复制失败');
              window.setTimeout(() => setNotice(null), 1500);
            })
          }
        >
          复制
        </button>
        <button type="button" className="add-chip" onClick={() => setText('')}>
          清空
        </button>
      </div>

      <textarea
        className="devkit-textarea devkit-textarea-fill num"
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder="输入变量名或多行文本..."
        spellCheck={false}
      />

      <div className="devkit-status ok num">
        {stats.lines} 行（非空 {stats.nonEmptyLines}）· {stats.chars} 字符 · {stats.bytes} 字节
        {notice ? ` · ${notice}` : ''}
      </div>
    </section>
  );
}
