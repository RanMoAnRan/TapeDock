import type { StockSymbol } from '../types/market';

export const EASTMONEY_PUBLIC_TOKEN = 'D43BF722C8E33BDC906FB84D85E326E8';

export function parseOptionalNumber(raw: unknown): number | null {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? raw : null;
  }
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed === '--' || trimmed === '-') return null;
  const num = Number(trimmed);
  return Number.isFinite(num) ? num : null;
}

export function toEastmoneySecid(symbol: StockSymbol): string | null {
  const code = symbol.toLowerCase().trim();
  if (code.startsWith('sh') && code.length > 2) return `1.${code.slice(2)}`;
  if ((code.startsWith('sz') || code.startsWith('bj')) && code.length > 2) {
    return `0.${code.slice(2)}`;
  }
  return null;
}

async function fetchBodyWithTimeout<T>(
  url: string,
  readBody: (response: Response) => Promise<T>,
  timeoutMs: number,
  fetchImpl: typeof fetch
): Promise<T> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(new Error(`请求超时（${timeoutMs} ms）`));
      controller.abort();
    }, timeoutMs);
  });
  try {
    return await Promise.race([
      deadline,
      (async () => {
        const res = await fetchImpl(url, { signal: controller.signal, cache: 'no-store' });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return await readBody(res);
      })(),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchJsonWithTimeout(
  url: string,
  timeoutMs = 6000,
  fetchImpl: typeof fetch = fetch
): Promise<unknown> {
  return fetchBodyWithTimeout(url, (res) => res.json(), timeoutMs, fetchImpl);
}

export function fetchTextWithTimeout(
  url: string,
  timeoutMs = 6000,
  fetchImpl: typeof fetch = fetch
): Promise<string> {
  return fetchBodyWithTimeout(url, (res) => res.text(), timeoutMs, fetchImpl);
}

export function fetchBufferWithTimeout(
  url: string,
  timeoutMs = 6000,
  fetchImpl: typeof fetch = fetch
): Promise<ArrayBuffer> {
  return fetchBodyWithTimeout(url, (res) => res.arrayBuffer(), timeoutMs, fetchImpl);
}
