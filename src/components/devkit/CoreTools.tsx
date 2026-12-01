import { useEffect, useState } from 'react';
import {
  DEFAULT_JSON_SAMPLE,
  decodeBase64Utf8,
  decodeUrlSafe,
  encodeBase64Utf8,
  encodeUrlSafe,
  escapeJsonString,
  formatJsonText,
  formatLocalDateTime,
  minifyJsonText,
  parseDateTimeInput,
  parseTimestampInput,
  unescapeJsonString,
} from '../../lib/devkit';
import { openExternalTab } from '../../lib/extensionApi';

async function copyToClipboard(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

export function JsonTool({ jsonPageUrl }: { jsonPageUrl: string }) {
  const [jsonText, setJsonText] = useState(DEFAULT_JSON_SAMPLE);
  const [feedback, setFeedback] = useState<{ ok: boolean; msg: string } | null>({
    ok: true,
    msg: `合法 JSON · 3 个字段 · ${DEFAULT_JSON_SAMPLE.length} 字符`,
  });

  const applyTransform = (
    fn: (raw: string) => { ok: true; output: string; summary?: string } | { ok: false; error: string }
  ) => {
    const res = fn(jsonText);
    if (res.ok) {
      setJsonText(res.output);
      setFeedback({ ok: true, msg: res.summary || '处理完成' });
    } else {
      setFeedback({ ok: false, msg: res.error });
    }
  };

  return (
    <section className="card devkit-card" aria-label="JSON 工具">
      <div className="devkit-toolbar">
        <div className="devkit-btn-row">
          <button type="button" className="add-chip" onClick={() => applyTransform(formatJsonText)}>
            格式化
          </button>
          <button type="button" className="add-chip" onClick={() => applyTransform(minifyJsonText)}>
            压缩
          </button>
          <button type="button" className="add-chip" onClick={() => applyTransform(unescapeJsonString)}>
            去转义
          </button>
          <button type="button" className="add-chip" onClick={() => applyTransform(escapeJsonString)}>
            转义
          </button>
          <button
            type="button"
            className="add-chip"
            onClick={() =>
              void copyToClipboard(jsonText).then((ok) =>
                setFeedback({ ok, msg: ok ? '已复制到剪贴板' : '复制失败' })
              )
            }
          >
            复制
          </button>
          <button
            type="button"
            className="add-chip"
            onClick={() => {
              setJsonText('');
              setFeedback(null);
            }}
          >
            清空
          </button>
        </div>
        {jsonPageUrl.trim() && (
          <button
            type="button"
            className="devkit-ext-btn"
            title={jsonPageUrl}
            onClick={() => {
              if (!openExternalTab(jsonPageUrl)) {
                setFeedback({ ok: false, msg: '未配置外部 JSON 页面地址' });
              }
            }}
          >
            大屏打开 ↗
          </button>
        )}
      </div>

      <textarea
        className="devkit-textarea devkit-textarea-fill num"
        value={jsonText}
        onChange={(e) => setJsonText(e.target.value)}
        placeholder='粘贴或输入 JSON，例如 {"code": 0, "data": []}'
        spellCheck={false}
      />

      {feedback && <div className={`devkit-status ${feedback.ok ? 'ok' : 'err'}`}>{feedback.msg}</div>}
    </section>
  );
}

export function TimestampTool() {
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [tsInput, setTsInput] = useState(() => String(Math.floor(Date.now() / 1000)));
  const [dtInput, setDtInput] = useState(() => formatLocalDateTime(Date.now()));
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const handleCopy = (text: string, label: string) => {
    void copyToClipboard(text).then((ok) => {
      setNotice(ok ? `已复制${label}` : '复制失败');
      window.setTimeout(() => setNotice(null), 1600);
    });
  };

  const tsParsed = parseTimestampInput(tsInput);
  const dtParsed = parseDateTimeInput(dtInput);
  const nowSec = Math.floor(nowMs / 1000);

  return (
    <section className="card devkit-card" aria-label="时间戳转换">
      <div className="devkit-section">
        <div className="devkit-section-head">
          <span className="setting-label">当前时间</span>
          <span className="devkit-mono num">{formatLocalDateTime(nowMs)}</span>
        </div>
        <div className="devkit-kv-row">
          <span className="setting-label">Unix 秒</span>
          <div className="devkit-kv-val">
            <code className="devkit-code num">{nowSec}</code>
            <button type="button" className="add-chip" onClick={() => handleCopy(String(nowSec), '秒级时间戳')}>
              复制
            </button>
          </div>
        </div>
        <div className="devkit-kv-row">
          <span className="setting-label">Unix 毫秒</span>
          <div className="devkit-kv-val">
            <code className="devkit-code num">{nowMs}</code>
            <button type="button" className="add-chip" onClick={() => handleCopy(String(nowMs), '毫秒时间戳')}>
              复制
            </button>
          </div>
        </div>
      </div>

      <div className="devkit-section">
        <div className="devkit-section-head">
          <span className="setting-label">时间戳 → 日期时间</span>
          <button type="button" className="text-btn" style={{ fontSize: 11 }} onClick={() => setTsInput(String(nowSec))}>
            填入当前
          </button>
        </div>
        <input
          type="text"
          className="search-input num"
          value={tsInput}
          onChange={(e) => setTsInput(e.target.value)}
          placeholder="输入 10 位秒或 13 位毫秒时间戳"
        />
        {tsParsed.ok ? (
          <div className="devkit-result-box">
            <div className="devkit-kv-row">
              <span className="setting-label">本地 ({tsParsed.unit === 's' ? '秒' : '毫秒'})</span>
              <div className="devkit-kv-val">
                <code className="devkit-code num">{tsParsed.local}</code>
                <button type="button" className="add-chip" onClick={() => handleCopy(tsParsed.local, '本地时间')}>
                  复制
                </button>
              </div>
            </div>
            <div className="devkit-kv-row">
              <span className="setting-label">ISO UTC</span>
              <div className="devkit-kv-val">
                <code className="devkit-code num">{tsParsed.iso}</code>
                <button type="button" className="add-chip" onClick={() => handleCopy(tsParsed.iso, 'ISO 时间')}>
                  复制
                </button>
              </div>
            </div>
          </div>
        ) : (
          <div className="devkit-status err">{tsParsed.error}</div>
        )}
      </div>

      <div className="devkit-section">
        <div className="devkit-section-head">
          <span className="setting-label">日期时间 → 时间戳</span>
          <button
            type="button"
            className="text-btn"
            style={{ fontSize: 11 }}
            onClick={() => setDtInput(formatLocalDateTime(Date.now()))}
          >
            填入当前
          </button>
        </div>
        <input
          type="text"
          className="search-input num"
          value={dtInput}
          onChange={(e) => setDtInput(e.target.value)}
          placeholder="例如 2026-11-26 14:30:00"
        />
        {dtParsed.ok ? (
          <div className="devkit-result-box">
            <div className="devkit-kv-row">
              <span className="setting-label">秒 (s)</span>
              <div className="devkit-kv-val">
                <code className="devkit-code num">{dtParsed.seconds}</code>
                <button
                  type="button"
                  className="add-chip"
                  onClick={() => handleCopy(String(dtParsed.seconds), '秒级时间戳')}
                >
                  复制
                </button>
              </div>
            </div>
            <div className="devkit-kv-row">
              <span className="setting-label">毫秒 (ms)</span>
              <div className="devkit-kv-val">
                <code className="devkit-code num">{dtParsed.ms}</code>
                <button
                  type="button"
                  className="add-chip"
                  onClick={() => handleCopy(String(dtParsed.ms), '毫秒时间戳')}
                >
                  复制
                </button>
              </div>
            </div>
          </div>
        ) : (
          <div className="devkit-status err">{dtParsed.error}</div>
        )}
      </div>

      {notice && <div className="devkit-status ok">{notice}</div>}
    </section>
  );
}

export function CodecTool() {
  const [mode, setMode] = useState<'url' | 'base64'>('url');
  const [input, setInput] = useState('https://api.example.com/v1/search?q=研发工具&page=1');
  const [output, setOutput] = useState('');
  const [feedback, setFeedback] = useState<{ ok: boolean; msg: string } | null>(null);

  const runCodec = (direction: 'encode' | 'decode') => {
    const fn =
      mode === 'url'
        ? direction === 'encode'
          ? encodeUrlSafe
          : decodeUrlSafe
        : direction === 'encode'
          ? encodeBase64Utf8
          : decodeBase64Utf8;

    const res = fn(input);
    if (res.ok) {
      setOutput(res.output);
      setFeedback({
        ok: true,
        msg: `${mode === 'url' ? 'URL' : 'Base64'} ${direction === 'encode' ? '编码' : '解码'}成功`,
      });
    } else {
      setFeedback({ ok: false, msg: res.error });
    }
  };

  return (
    <section className="card devkit-card" aria-label="编解码工具">
      <div className="devkit-toolbar">
        <div className="seg-group">
          <button
            type="button"
            className={`seg-btn ${mode === 'url' ? 'active' : ''}`}
            onClick={() => {
              setMode('url');
              setFeedback(null);
            }}
          >
            URL
          </button>
          <button
            type="button"
            className={`seg-btn ${mode === 'base64' ? 'active' : ''}`}
            onClick={() => {
              setMode('base64');
              setFeedback(null);
            }}
          >
            Base64
          </button>
        </div>

        <div className="devkit-btn-row">
          <button type="button" className="add-chip" onClick={() => runCodec('encode')}>
            编码
          </button>
          <button type="button" className="add-chip" onClick={() => runCodec('decode')}>
            解码
          </button>
          <button
            type="button"
            className="add-chip"
            onClick={() => {
              setInput(output);
              setOutput(input);
              setFeedback(null);
            }}
          >
            互换
          </button>
        </div>
      </div>

      <label className="devkit-field-label">
        <span>输入</span>
        <textarea
          className="devkit-textarea num"
          rows={5}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="输入待编码或待解码的文本..."
          spellCheck={false}
        />
      </label>

      <label className="devkit-field-label">
        <div className="devkit-section-head">
          <span>输出</span>
          <div className="devkit-btn-row">
            <button
              type="button"
              className="add-chip"
              onClick={() =>
                void copyToClipboard(output).then((ok) =>
                  setFeedback({ ok, msg: ok ? '已复制输出结果' : '复制失败' })
                )
              }
            >
              复制结果
            </button>
            <button
              type="button"
              className="add-chip"
              onClick={() => {
                setInput('');
                setOutput('');
                setFeedback(null);
              }}
            >
              清空
            </button>
          </div>
        </div>
        <textarea
          className="devkit-textarea num"
          rows={5}
          value={output}
          readOnly
          placeholder="转换结果将显示在这里..."
          spellCheck={false}
        />
      </label>

      {feedback && <div className={`devkit-status ${feedback.ok ? 'ok' : 'err'}`}>{feedback.msg}</div>}
    </section>
  );
}
