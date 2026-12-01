import { useState } from 'react';
import { CodecTool, JsonTool, TimestampTool } from './devkit/CoreTools';
import { JwtTool, RegexTool } from './devkit/JwtRegexTools';
import { GeneratorTool, TextTool } from './devkit/GenTextTools';
import { ColorTool, CronTool } from './devkit/CronColorTools';

interface BossScreenProps {
  jsonPageUrl: string;
  onExit: () => void;
}

type DevKitTab =
  | 'json'
  | 'timestamp'
  | 'codec'
  | 'jwt'
  | 'regex'
  | 'gen'
  | 'text'
  | 'cron'
  | 'color';

const DEVKIT_TABS: Array<{ id: DevKitTab; label: string }> = [
  { id: 'json', label: 'JSON' },
  { id: 'timestamp', label: '时间戳' },
  { id: 'codec', label: '编解码' },
  { id: 'jwt', label: 'JWT' },
  { id: 'regex', label: '正则' },
  { id: 'gen', label: '生成/Hash' },
  { id: 'text', label: '文本' },
  { id: 'cron', label: 'Cron' },
  { id: 'color', label: '颜色' },
];

export function BossScreen({ jsonPageUrl, onExit }: BossScreenProps) {
  const [activeTab, setActiveTab] = useState<DevKitTab>('json');

  return (
    <main className="app-shell boss-shell">
      <header className="topbar">
        <div className="brand-group">
          <span className="brand-title">DevKit</span>
          <span
            className="status-pill closed num"
            onDoubleClick={onExit}
            style={{ cursor: 'default', userSelect: 'none' }}
          >
            Local
          </span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <span className="setting-label num" style={{ fontSize: 10 }}>
            9 tools
          </span>
          <button
            type="button"
            className="text-btn boss-exit-btn"
            title="返回主界面 (Esc / B)"
            aria-label="返回主界面"
            onClick={onExit}
          >
            ← 返回
          </button>
        </div>
      </header>

      <nav className="devkit-nav" role="tablist" aria-label="开发工具切换">
        {DEVKIT_TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={activeTab === tab.id}
            className={`devkit-nav-pill ${activeTab === tab.id ? 'active' : ''}`}
            onClick={() => setActiveTab(tab.id)}
          >
            {tab.label}
          </button>
        ))}
      </nav>

      {activeTab === 'json' && <JsonTool jsonPageUrl={jsonPageUrl} />}
      {activeTab === 'timestamp' && <TimestampTool />}
      {activeTab === 'codec' && <CodecTool />}
      {activeTab === 'jwt' && <JwtTool />}
      {activeTab === 'regex' && <RegexTool />}
      {activeTab === 'gen' && <GeneratorTool />}
      {activeTab === 'text' && <TextTool />}
      {activeTab === 'cron' && <CronTool />}
      {activeTab === 'color' && <ColorTool />}

      <footer className="footer-bar">
        <span>DevKit · 本地工具箱</span>
        <span className="num">UTF-8</span>
      </footer>
    </main>
  );
}
