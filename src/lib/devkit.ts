export type TextToolResult =
  | { ok: true; output: string; summary?: string }
  | { ok: false; error: string };

export type TimestampParseResult =
  | { ok: true; unit: 's' | 'ms'; ms: number; seconds: number; local: string; iso: string }
  | { ok: false; error: string };

export type DateTimeParseResult =
  | { ok: true; ms: number; seconds: number; local: string; iso: string }
  | { ok: false; error: string };

export const DEFAULT_JSON_SAMPLE = JSON.stringify(
  {
    code: 0,
    message: 'ok',
    data: {
      traceId: '9f4c2a18d7e1',
      region: 'cn-hangzhou',
      latencyMs: 14,
      cached: true,
    },
  },
  null,
  2
);

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function formatLocalDateTime(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(
    d.getHours()
  )}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
}

function summarizeJsonValue(value: unknown, length: number): string {
  if (Array.isArray(value)) {
    return `合法 JSON · 数组 ${value.length} 项 · ${length} 字符`;
  }
  if (value !== null && typeof value === 'object') {
    const keys = Object.keys(value as Record<string, unknown>).length;
    return `合法 JSON · ${keys} 个字段 · ${length} 字符`;
  }
  return `合法 JSON · ${length} 字符`;
}

export function formatJsonText(raw: string): TextToolResult {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { ok: false, error: 'JSON 内容为空' };
  }
  try {
    const parsed = JSON.parse(trimmed);
    const output = JSON.stringify(parsed, null, 2);
    return { ok: true, output, summary: summarizeJsonValue(parsed, output.length) };
  } catch (err) {
    return {
      ok: false,
      error: `JSON 语法错误：${err instanceof Error ? err.message : '解析失败'}`,
    };
  }
}

export function minifyJsonText(raw: string): TextToolResult {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { ok: false, error: 'JSON 内容为空' };
  }
  try {
    const parsed = JSON.parse(trimmed);
    const output = JSON.stringify(parsed);
    return { ok: true, output, summary: summarizeJsonValue(parsed, output.length) };
  } catch (err) {
    return {
      ok: false,
      error: `JSON 语法错误：${err instanceof Error ? err.message : '解析失败'}`,
    };
  }
}

export function escapeJsonString(raw: string): TextToolResult {
  if (!raw) {
    return { ok: false, error: '输入内容为空' };
  }
  const output = JSON.stringify(raw);
  return { ok: true, output, summary: `已转义 · ${output.length} 字符` };
}

export function unescapeJsonString(raw: string): TextToolResult {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { ok: false, error: '输入内容为空' };
  }
  try {
    if (trimmed.startsWith('"') && trimmed.endsWith('"')) {
      const parsed = JSON.parse(trimmed);
      if (typeof parsed === 'string') {
        return { ok: true, output: parsed, summary: `已去转义 · ${parsed.length} 字符` };
      }
    }
    const wrapped = JSON.parse(`"${trimmed.replace(/(?<!\\)"/g, '\\"')}"`);
    if (typeof wrapped === 'string') {
      return { ok: true, output: wrapped, summary: `已去转义 · ${wrapped.length} 字符` };
    }
    return { ok: false, error: '无法去转义该文本' };
  } catch {
    return { ok: false, error: '去转义失败：请检查转义字符格式' };
  }
}

export function parseTimestampInput(raw: string): TimestampParseResult {
  const trimmed = raw.trim();
  if (!trimmed || !/^-?\d+$/.test(trimmed)) {
    return { ok: false, error: '请输入有效整数时间戳（10 位秒或 13 位毫秒）' };
  }
  const num = Number(trimmed);
  if (!Number.isFinite(num)) {
    return { ok: false, error: '时间戳数值超出范围' };
  }
  const digits = trimmed.replace(/^-/, '').length;
  const unit: 's' | 'ms' = digits <= 10 ? 's' : 'ms';
  const ms = unit === 's' ? num * 1000 : num;
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) {
    return { ok: false, error: '无法解析为有效日期时间' };
  }
  return {
    ok: true,
    unit,
    ms,
    seconds: Math.floor(ms / 1000),
    local: formatLocalDateTime(ms),
    iso: d.toISOString(),
  };
}

export function parseDateTimeInput(raw: string): DateTimeParseResult {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { ok: false, error: '请输入日期时间，例如 2026-11-26 12:00:00' };
  }
  const normalized = /^\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}(:\d{2})?$/.test(trimmed)
    ? trimmed.replace(/\s+/, 'T')
    : trimmed;
  const d = new Date(normalized);
  if (Number.isNaN(d.getTime())) {
    return { ok: false, error: '无法识别的日期时间格式' };
  }
  const ms = d.getTime();
  return {
    ok: true,
    ms,
    seconds: Math.floor(ms / 1000),
    local: formatLocalDateTime(ms),
    iso: d.toISOString(),
  };
}

export function encodeUrlSafe(raw: string): TextToolResult {
  try {
    return { ok: true, output: encodeURIComponent(raw) };
  } catch {
    return { ok: false, error: 'URL 编码失败' };
  }
}

export function decodeUrlSafe(raw: string): TextToolResult {
  try {
    return { ok: true, output: decodeURIComponent(raw) };
  } catch {
    return { ok: false, error: 'URL 解码失败：包含非法百分号编码' };
  }
}

export function encodeBase64Utf8(raw: string): TextToolResult {
  try {
    const bytes = new TextEncoder().encode(raw);
    let binary = '';
    for (let i = 0; i < bytes.length; i += 1) {
      binary += String.fromCharCode(bytes[i]);
    }
    return { ok: true, output: btoa(binary) };
  } catch {
    return { ok: false, error: 'Base64 编码失败' };
  }
}

export function decodeBase64Utf8(raw: string): TextToolResult {
  try {
    const cleaned = raw.trim().replace(/\s+/g, '');
    const binary = atob(cleaned);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return { ok: true, output: new TextDecoder('utf-8', { fatal: false }).decode(bytes) };
  } catch {
    return { ok: false, error: 'Base64 解码失败：输入不是合法的 Base64 字符串' };
  }
}

export function normalizeExternalUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('extension://')) {
    return `chrome-${trimmed}`;
  }
  return trimmed;
}
