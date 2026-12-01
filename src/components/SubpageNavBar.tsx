import { useEffect, useRef } from 'react';
import type { BreadcrumbTarget, SubpageBreadcrumbItem } from '../lib/stockNavigation';

interface SubpageNavBarProps {
  items: SubpageBreadcrumbItem[];
  onGoStocksRoot: () => void;
  onGoFundsRoot: () => void;
  onSelectTarget: (target: BreadcrumbTarget) => void;
}

export function SubpageNavBar({
  items,
  onGoStocksRoot,
  onGoFundsRoot,
  onSelectTarget,
}: SubpageNavBarProps) {
  const navRef = useRef<HTMLElement | null>(null);
  const trailKey = items.map((item) => item.key).join('|');

  useEffect(() => {
    const el = navRef.current;
    if (!el) return;
    el.scrollLeft = el.scrollWidth;
  }, [trailKey]);

  if (items.length === 0) return null;

  return (
    <div className="subpage-nav-bar" role="region" aria-label="快捷返回与当前路径">
      <div className="subpage-quick-roots">
        <button
          type="button"
          className="subpage-root-chip"
          title="清空当前跳转，直达自选股票列表"
          onClick={onGoStocksRoot}
        >
          自选股
        </button>
        <button
          type="button"
          className="subpage-root-chip"
          title="清空当前跳转，直达自选基金列表"
          onClick={onGoFundsRoot}
        >
          自选基金
        </button>
      </div>

      <span className="subpage-nav-sep" aria-hidden="true" />

      <nav ref={navRef} className="subpage-breadcrumb" aria-label="导航路径">
        <ol className="subpage-breadcrumb-list">
          {items.map((item) => (
            <li key={item.key}>
              <a
                href={`#${item.key}`}
                aria-current={item.isCurrent ? 'page' : undefined}
                title={item.isCurrent ? item.label : `跳回：${item.label}`}
                onClick={(e) => {
                  e.preventDefault();
                  if (!item.isCurrent) {
                    onSelectTarget(item.target);
                  }
                }}
              >
                {item.label}
              </a>
            </li>
          ))}
        </ol>
      </nav>
    </div>
  );
}
