import { useState } from 'react';
import {
  DEFAULT_JWT_SAMPLE,
  REGEX_PRESETS,
  decodeJwtToken,
  evaluateRegex,
} from '../../lib/devkitExtra';

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

export function JwtTool() {
  const [token, setToken] = useState(DEFAULT_JWT_SAMPLE);
  const [notice, setNotice] = useState<string | null>(null);
  const decoded = decodeJwtToken(token);

  const handleCopy = (val: string, label: string) => {
    void copyText(val).then((ok) => {
      setNotice(ok ? `已复制 ${label}` : '复制失败');
      window.setTimeout(() => setNotice(null), 1500);
    });
  };

  return (
    <section className="card devkit-card" aria-label="JWT 解析">
      <div className="devkit-section-head">
        <span className="setting-label">JWT Token（支持 Bearer 前缀）</span>
        <button type="button" className="text-btn" style={{ fontSize: 11 }} onClick={() => setToken('')}>
          清空
        </button>
      </div>
      <textarea
        className="devkit-textarea num"
        rows={3}
        value={token}
        onChange={(e) => setToken(e.target.value)}
        placeholder="粘贴 eyJhbGci... 格式的 JWT Token"
        spellCheck={false}
      />

      {decoded.ok ? (
        <>
          {(decoded.expText || decoded.iatText || decoded.nbfText) && (
            <div className="devkit-result-box">
              {decoded.expText && (
                <div className="devkit-kv-row">
                  <span className="setting-label">过期时间 (exp)</span>
                  <span className={`devkit-mono num ${decoded.expired ? 'down' : ''}`}>
                    {decoded.expText} {decoded.expired ? '(已过期)' : '(有效)'}
                  </span>
                </div>
              )}
              {decoded.iatText && (
                <div className="devkit-kv-row">
                  <span className="setting-label">签发时间 (iat)</span>
                  <span className="devkit-mono num">{decoded.iatText}</span>
                </div>
              )}
              {decoded.nbfText && (
                <div className="devkit-kv-row">
                  <span className="setting-label">生效时间 (nbf)</span>
                  <span className="devkit-mono num">{decoded.nbfText}</span>
                </div>
              )}
            </div>
          )}

          <div className="devkit-field-label">
            <div className="devkit-section-head">
              <span>Header</span>
              <button type="button" className="add-chip" onClick={() => handleCopy(decoded.headerJson, 'Header')}>
                复制
              </button>
            </div>
            <pre className="devkit-pre num">{decoded.headerJson}</pre>
          </div>

          <div className="devkit-field-label">
            <div className="devkit-section-head">
              <span>Payload</span>
              <button type="button" className="add-chip" onClick={() => handleCopy(decoded.payloadJson, 'Payload')}>
                复制
              </button>
            </div>
            <pre className="devkit-pre num">{decoded.payloadJson}</pre>
          </div>
        </>
      ) : (
        <div className="devkit-status err">{decoded.error}</div>
      )}

      {notice && <div className="devkit-status ok">{notice}</div>}
    </section>
  );
}

export function RegexTool() {
  const [pattern, setPattern] = useState(REGEX_PRESETS[0].pattern);
  const [flags, setFlags] = useState('g');
  const [sample, setSample] = useState(REGEX_PRESETS[0].sample);

  const toggleFlag = (f: string) => {
    setFlags((prev) => (prev.includes(f) ? prev.replace(f, '') : prev + f));
  };

  const result = evaluateRegex(pattern, flags, sample);

  return (
    <section className="card devkit-card" aria-label="正则测试">
      <div className="devkit-btn-row">
        {REGEX_PRESETS.map((p) => (
          <button
            key={p.label}
            type="button"
            className="add-chip"
            onClick={() => {
              setPattern(p.pattern);
              setSample(p.sample);
            }}
          >
            {p.label}
          </button>
        ))}
      </div>

      <div className="devkit-regex-row">
        <input
          type="text"
          className="search-input num"
          value={pattern}
          onChange={(e) => setPattern(e.target.value)}
          placeholder="正则表达式，例如 (\w+)=(\d+)"
          spellCheck={false}
        />
        <div className="seg-group">
          {(['g', 'i', 'm'] as const).map((f) => (
            <button
              key={f}
              type="button"
              className={`seg-btn ${flags.includes(f) ? 'active' : ''}`}
              onClick={() => toggleFlag(f)}
            >
              {f}
            </button>
          ))}
        </div>
      </div>

      <label className="devkit-field-label">
        <span>测试文本</span>
        <textarea
          className="devkit-textarea num"
          rows={4}
          value={sample}
          onChange={(e) => setSample(e.target.value)}
          placeholder="输入待匹配的文本..."
          spellCheck={false}
        />
      </label>

      {result.ok ? (
        <div className="devkit-section" style={{ borderBottom: 'none', paddingBottom: 0 }}>
          <div className="devkit-section-head">
            <span className="setting-label">
              匹配结果：{result.matches.length} 处{result.truncated ? ' (已截断前 200 处)' : ''}
            </span>
          </div>
          {result.matches.length === 0 ? (
            <div className="devkit-status ok">无匹配项</div>
          ) : (
            <div className="devkit-match-list">
              {result.matches.map((m, idx) => (
                <div key={`${m.index}-${idx}`} className="devkit-match-item num">
                  <span className="devkit-match-idx">#{idx + 1} @{m.index}</span>
                  <code className="devkit-code" style={{ maxWidth: 'none' }}>{m.match || '(空匹配)'}</code>
                  {m.groups.length > 0 && (
                    <span className="setting-label">分组: [{m.groups.join(', ')}]</span>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      ) : (
        <div className="devkit-status err">{result.error}</div>
      )}
    </section>
  );
}
