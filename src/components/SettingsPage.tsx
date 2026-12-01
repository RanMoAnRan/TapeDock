import { useMemo, useRef, useState, type ChangeEvent } from 'react';
import { isMobileRuntime } from '../lib/platform';
import {
  DEFAULT_BOSS_JSON_PAGE_URL,
  DEFAULT_INDICES,
  INDEX_PRESETS,
  type AppSettings,
  type ColorScheme,
  type FontSize,
  type StealthNotificationMode,
  type StockSymbol,
} from '../types/market';

interface SettingsPageProps {
  settings: AppSettings;
  onUpdate: (patch: Partial<AppSettings>) => void;
  onExportBackup: () => string;
  onImportBackup: (rawText: string) => Promise<void>;
  onBack: () => void;
}

const POLL_OPTIONS = [2, 3, 5, 10];
const FONT_SIZE_OPTIONS: Array<{ value: FontSize; label: string }> = [
  { value: 'sm', label: '小' },
  { value: 'md', label: '标准' },
  { value: 'lg', label: '大' },
  { value: 'xl', label: '特大' },
];
const BADGE_THRESHOLD_OPTIONS = [0, 2, 3, 5];
const STEALTH_NOTIFY_OPTIONS: Array<{ value: StealthNotificationMode; label: string }> = [
  { value: 'disguised', label: '暗语' },
  { value: 'silent', label: '静默' },
  { value: 'normal', label: '正常' },
];

export function SettingsPage({
  settings,
  onUpdate,
  onExportBackup,
  onImportBackup,
  onBack,
}: SettingsPageProps) {
  const isMobile = useMemo(() => isMobileRuntime(), []);
  const [importOpen, setImportOpen] = useState(false);
  const [importText, setImportText] = useState('');
  const [backupFeedback, setBackupFeedback] = useState<{ ok: boolean; msg: string } | null>(null);
  const [importing, setImporting] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const restoreBackup = async (read: () => string | Promise<string>, successMessage: string) => {
    if (importing) return;
    setImporting(true);
    setBackupFeedback(null);
    try {
      await onImportBackup(await read());
      setImportText('');
      setImportOpen(false);
      setBackupFeedback({ ok: true, msg: successMessage });
    } catch (err) {
      setBackupFeedback({ ok: false, msg: err instanceof Error ? err.message : '导入失败' });
    } finally {
      setImporting(false);
    }
  };

  const handleFileImport = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    void restoreBackup(() => file.text(), `已从 ${file.name} 导入恢复`);
  };

  const toggleIndex = (symbol: StockSymbol) => {
    const exists = settings.indices.includes(symbol);
    if (exists) {
      if (settings.indices.length <= 1) return;
      onUpdate({ indices: settings.indices.filter((s) => s !== symbol) });
      return;
    }
    if (settings.indices.length >= 3) {
      onUpdate({ indices: [...settings.indices.slice(0, 2), symbol] });
      return;
    }
    onUpdate({ indices: [...settings.indices, symbol] });
  };

  const setScheme = (colorScheme: ColorScheme) => {
    onUpdate({ colorScheme });
  };

  const handleExport = () => {
    const json = onExportBackup();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const dateStr = new Date().toISOString().slice(0, 10);
    a.href = url;
    a.download = `tapedock-backup-${dateStr}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setBackupFeedback({ ok: true, msg: '已导出 JSON 备份文件' });
  };

  const handleImportSubmit = () => {
    void restoreBackup(() => importText, '配置与自选已成功导入恢复');
  };

  return (
    <>
      <header className="topbar settings-page-header">
        <button
          type="button"
          className="back-btn"
          aria-label="返回看盘"
          onClick={onBack}
        >
          ← 返回
        </button>
        <span className="settings-page-title">偏好设置</span>
        <button type="button" className="text-btn" onClick={onBack}>
          完成
        </button>
      </header>

      <section className="card settings-page" aria-label="偏好设置">
        <div className="setting-row">
          <div className="setting-label">交易时段刷新频率</div>
          <div className="seg-group">
            {POLL_OPTIONS.map((sec) => (
              <button
                key={sec}
                type="button"
                className={`seg-btn ${settings.pollIntervalSec === sec ? 'active' : ''}`}
                onClick={() => onUpdate({ pollIntervalSec: sec })}
              >
                {sec}s
              </button>
            ))}
          </div>
        </div>

        <div className="setting-row">
          <div className="setting-label">涨跌配色习惯</div>
          <div className="seg-group">
            <button
              type="button"
              className={`seg-btn ${settings.colorScheme === 'cn' ? 'active' : ''}`}
              onClick={() => setScheme('cn')}
            >
              红涨绿跌
            </button>
            <button
              type="button"
              className={`seg-btn ${settings.colorScheme === 'intl' ? 'active' : ''}`}
              onClick={() => setScheme('intl')}
            >
              绿涨红跌
            </button>
          </div>
        </div>

        <div className="setting-row">
          <div className="setting-label">界面字体大小</div>
          <div className="seg-group" role="group" aria-label="界面字体大小">
            {FONT_SIZE_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                className={`seg-btn ${settings.fontSize === opt.value ? 'active' : ''}`}
                aria-pressed={settings.fontSize === opt.value}
                onClick={() => onUpdate({ fontSize: opt.value })}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="setting-block">
          <div className="setting-block-head">
            <span className="setting-label">列表与隐私偏好</span>
          </div>
          <label className="setting-check-row">
            <span>自选列表显示当日迷你分时图</span>
            <input
              type="checkbox"
              checked={settings.showSparkline}
              onChange={(e) => onUpdate({ showSparkline: e.target.checked })}
            />
          </label>
          <label className="setting-check-row">
            <span>摸鱼模式隐藏股票名称（仅留代码）</span>
            <input
              type="checkbox"
              checked={settings.hideNamesInStealth}
              onChange={(e) => onUpdate({ hideNamesInStealth: e.target.checked })}
            />
          </label>
          <label className="setting-check-row">
            <span>摸鱼模式低对比度（防侧视）</span>
            <input
              type="checkbox"
              checked={settings.lowContrastStealth}
              onChange={(e) => onUpdate({ lowContrastStealth: e.target.checked })}
            />
          </label>
          <label className="setting-check-row">
            <span>摸鱼模式极简伪装（隐藏指数/持仓/走势图）</span>
            <input
              type="checkbox"
              checked={settings.minimalStealth}
              onChange={(e) => onUpdate({ minimalStealth: e.target.checked })}
            />
          </label>
          {!isMobile && (
          <label className="setting-check-row">
            <span>开启网页悬浮球（悬停显示名称/最新价/涨跌幅）</span>
            <input
              type="checkbox"
              checked={settings.hoverWatchlistInStealth}
              onChange={(e) => onUpdate({ hoverWatchlistInStealth: e.target.checked })}
            />
          </label>
          )}
          <div className="setting-row" style={{ paddingTop: 4, paddingBottom: 4 }}>
            <span className="setting-label">摸鱼预警通知</span>
            <div className="seg-group">
              {STEALTH_NOTIFY_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  className={`seg-btn ${settings.stealthNotificationMode === opt.value ? 'active' : ''}`}
                  onClick={() => onUpdate({ stealthNotificationMode: opt.value })}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
          {!isMobile && (
          <>
          <div className="setting-row" style={{ paddingBottom: 4 }}>
            <span className="setting-label">
              扩展图标盯盘：{settings.badgeSymbol ? settings.badgeSymbol.toUpperCase() : '未钉选'}
            </span>
            {settings.badgeSymbol && (
              <button
                type="button"
                className="text-btn"
                style={{ fontSize: 11 }}
                onClick={() => onUpdate({ badgeSymbol: null })}
              >
                取消钉选
              </button>
            )}
          </div>
          <div className="setting-row" style={{ paddingBottom: 2 }}>
            <span className="setting-label">图标异动才亮</span>
            <div className="seg-group">
              {BADGE_THRESHOLD_OPTIONS.map((pct) => (
                <button
                  key={pct}
                  type="button"
                  className={`seg-btn ${settings.badgeAlertThresholdPct === pct ? 'active' : ''}`}
                  onClick={() => onUpdate({ badgeAlertThresholdPct: pct })}
                >
                  {pct === 0 ? '常显' : `±${pct}%`}
                </button>
              ))}
            </div>
          </div>
          </>
          )}
        </div>

        <div className="setting-block">
          <div className="setting-block-head">
            <span className="setting-label">老板模式外部 JSON 页面</span>
            <button
              type="button"
              className="text-btn"
              style={{ fontSize: 11 }}
              onClick={() => onUpdate({ bossJsonPageUrl: DEFAULT_BOSS_JSON_PAGE_URL })}
            >
              恢复默认
            </button>
          </div>
          <input
            type="text"
            className="search-input num"
            value={settings.bossJsonPageUrl}
            onChange={(e) => onUpdate({ bossJsonPageUrl: e.target.value })}
            placeholder="chrome-extension://.../pages/jsonPages.html"
          />
        </div>

        <div className="setting-block">
          <div className="setting-block-head">
            <span className="setting-label">顶部指数条 ({settings.indices.length}/3)</span>
            <button
              type="button"
              className="text-btn"
              style={{ fontSize: 11 }}
              onClick={() => onUpdate({ indices: [...DEFAULT_INDICES] })}
            >
              恢复默认
            </button>
          </div>
          <div className="preset-grid">
            {INDEX_PRESETS.map((preset) => {
              const active = settings.indices.includes(preset.symbol);
              return (
                <button
                  key={preset.symbol}
                  type="button"
                  className={`preset-chip ${active ? 'active' : ''}`}
                  onClick={() => toggleIndex(preset.symbol)}
                >
                  {preset.name}
                </button>
              );
            })}
          </div>
        </div>

        <div className="setting-block">
          <div className="setting-block-head">
            <span className="setting-label">数据备份（自选 / 分组 / 持仓 / 预警）</span>
          </div>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            <button type="button" className="add-chip" onClick={handleExport} disabled={importing}>
              导出 JSON
            </button>
            <button
              type="button"
              className="add-chip"
              onClick={() => fileInputRef.current?.click()}
              disabled={importing}
            >
              选择文件导入
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,application/json"
              style={{ display: 'none' }}
              onChange={handleFileImport}
            />
            <button
              type="button"
              className="add-chip"
              disabled={importing}
              onClick={() => {
                setImportOpen((v) => !v);
                setBackupFeedback(null);
              }}
            >
              {importOpen ? '收起粘贴' : '粘贴导入'}
            </button>
          </div>

          {importOpen && (
            <div style={{ marginTop: 6 }}>
              <textarea
                className="backup-textarea num"
                rows={4}
                placeholder="粘贴之前导出的 JSON 备份内容..."
                value={importText}
                onChange={(e) => setImportText(e.target.value)}
              />
              <div style={{ marginTop: 5, display: 'flex', justifyContent: 'flex-end', gap: 6 }}>
                <button type="button" className="add-chip" onClick={handleImportSubmit} disabled={importing}>
                  {importing ? '正在恢复…' : '确认覆盖恢复'}
                </button>
              </div>
            </div>
          )}

          {backupFeedback && (
            <div
              className="search-meta"
              style={{ color: backupFeedback.ok ? 'var(--accent)' : 'var(--up)' }}
            >
              {backupFeedback.msg}
            </div>
          )}
        </div>

        {!isMobile && (
        <div className="shortcut-hint">
          快捷键：<code>⌘K</code> / <code>/</code> 搜股/基金 · <code>S</code> 摸鱼 · <code>Alt+B</code> 全局老板键 ·{' '}
          <code>R</code> 刷新 · <code>J/K</code> 详情切票 · <code>Esc</code> 返回
        </div>
        )}
      </section>
    </>
  );
}
