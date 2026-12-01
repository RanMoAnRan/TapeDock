import { formatLocalDateTime } from './devkit';

export type JwtDecodeResult =
  | {
      ok: true;
      headerJson: string;
      payloadJson: string;
      signature: string;
      iatText: string | null;
      expText: string | null;
      nbfText: string | null;
      expired: boolean | null;
    }
  | { ok: false; error: string };

export const DEFAULT_JWT_SAMPLE =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJ1XzEwMjQiLCJyb2xlIjoiZW5naW5lZXIiLCJpYXQiOjE3NjQwMDAwMDAsImV4cCI6MTg5MzQ1NjAwMH0.dG9rZW5fc2lnbmF0dXJlX2RlbW8';

function decodeBase64UrlUtf8(segment: string): string {
  const base64 = segment.replace(/-/g, '+').replace(/_/g, '/');
  const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
}

export function decodeJwtToken(raw: string, nowMs = Date.now()): JwtDecodeResult {
  const cleaned = raw.trim().replace(/^Bearer\s+/i, '');
  if (!cleaned) {
    return { ok: false, error: '请输入 JWT Token' };
  }
  const parts = cleaned.split('.');
  if (parts.length !== 3 || !parts[0] || !parts[1]) {
    return { ok: false, error: 'JWT 格式不正确，应为 header.payload.signature 三段' };
  }
  try {
    const headerObj = JSON.parse(decodeBase64UrlUtf8(parts[0]));
    const payloadObj = JSON.parse(decodeBase64UrlUtf8(parts[1])) as Record<string, unknown>;
    const iatSec = typeof payloadObj.iat === 'number' ? payloadObj.iat : null;
    const expSec = typeof payloadObj.exp === 'number' ? payloadObj.exp : null;
    const nbfSec = typeof payloadObj.nbf === 'number' ? payloadObj.nbf : null;

    return {
      ok: true,
      headerJson: JSON.stringify(headerObj, null, 2),
      payloadJson: JSON.stringify(payloadObj, null, 2),
      signature: parts[2],
      iatText: iatSec !== null ? formatLocalDateTime(iatSec * 1000) : null,
      expText: expSec !== null ? formatLocalDateTime(expSec * 1000) : null,
      nbfText: nbfSec !== null ? formatLocalDateTime(nbfSec * 1000) : null,
      expired: expSec !== null ? expSec * 1000 < nowMs : null,
    };
  } catch {
    return { ok: false, error: 'JWT Base64URL 或 JSON 解码失败' };
  }
}

export interface RegexMatchItem {
  match: string;
  index: number;
  groups: string[];
}

export type RegexEvalResult =
  | { ok: true; matches: RegexMatchItem[]; truncated: boolean }
  | { ok: false; error: string };

export const REGEX_PRESETS: Array<{ label: string; pattern: string; sample: string }> = [
  { label: '邮箱', pattern: '[\\w.-]+@[\\w.-]+\\.[a-zA-Z]{2,}', sample: 'contact: dev@example.com, ops@corp.cn' },
  { label: '手机号', pattern: '1[3-9]\\d{9}', sample: '客服 13800138000 / 备用 18612345678' },
  { label: 'IPv4', pattern: '\\b(?:\\d{1,3}\\.){3}\\d{1,3}\\b', sample: 'upstream 10.0.12.8 -> 192.168.1.25' },
  { label: 'URL', pattern: 'https?://[\\w.-]+(?:/[\\w./?%&=-]*)?', sample: 'docs https://api.dev.io/v1/health?ok=1' },
  { label: '日期', pattern: '\\d{4}-\\d{2}-\\d{2}', sample: '发布窗口 2026-11-26 至 2026-12-03' },
];

export function evaluateRegex(pattern: string, flags: string, text: string): RegexEvalResult {
  if (!pattern) {
    return { ok: true, matches: [], truncated: false };
  }
  try {
    const cleanFlags = Array.from(new Set(flags.split('').filter((f) => 'gimsuy'.includes(f)))).join('');
    const re = new RegExp(pattern, cleanFlags);
    const matches: RegexMatchItem[] = [];
    const maxMatches = 200;

    if (!cleanFlags.includes('g')) {
      const m = re.exec(text);
      if (m) {
        matches.push({
          match: m[0],
          index: m.index,
          groups: m.slice(1).map((g) => g ?? ''),
        });
      }
      return { ok: true, matches, truncated: false };
    }

    let truncated = false;
    let m: RegExpExecArray | null;
    while ((m = re.exec(text)) !== null) {
      if (matches.length >= maxMatches) {
        truncated = true;
        break;
      }
      matches.push({
        match: m[0],
        index: m.index,
        groups: m.slice(1).map((g) => g ?? ''),
      });
      if (m[0].length === 0) {
        re.lastIndex += 1;
      }
    }
    return { ok: true, matches, truncated };
  } catch (err) {
    return {
      ok: false,
      error: `正则语法错误：${err instanceof Error ? err.message : '无效表达式'}`,
    };
  }
}

export function generateUuidV4(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export interface PasswordOptions {
  upper: boolean;
  lower: boolean;
  digits: boolean;
  symbols: boolean;
}

export function generatePassword(length: number, opts: PasswordOptions): string {
  const safeLen = Math.max(4, Math.min(64, Math.floor(length) || 16));
  let charset = '';
  if (opts.upper) charset += 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  if (opts.lower) charset += 'abcdefghijklmnopqrstuvwxyz';
  if (opts.digits) charset += '0123456789';
  if (opts.symbols) charset += '!@#$%^&*()-_=+[]{}';
  if (!charset) charset = 'abcdefghijklmnopqrstuvwxyz0123456789';

  const rand = new Uint32Array(safeLen);
  crypto.getRandomValues(rand);
  let out = '';
  for (let i = 0; i < safeLen; i += 1) {
    out += charset[rand[i] % charset.length];
  }
  return out;
}

export async function digestTextHex(text: string, algorithm: 'SHA-256' | 'SHA-1'): Promise<string> {
  const data = new TextEncoder().encode(text);
  const hashBuf = await crypto.subtle.digest(algorithm, data);
  return Array.from(new Uint8Array(hashBuf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export type CaseStyle = 'camel' | 'pascal' | 'snake' | 'kebab' | 'constant';

function splitWords(input: string): string[] {
  return input
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .split(/[^a-zA-Z0-9\u4e00-\u9fff]+/)
    .map((w) => w.trim())
    .filter(Boolean);
}

export function convertCase(input: string, style: CaseStyle): string {
  return input
    .split('\n')
    .map((line) => {
      const words = splitWords(line);
      if (words.length === 0) return '';
      const lower = words.map((w) => w.toLowerCase());
      switch (style) {
        case 'camel':
          return lower
            .map((w, i) => (i === 0 ? w : w.charAt(0).toUpperCase() + w.slice(1)))
            .join('');
        case 'pascal':
          return lower.map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join('');
        case 'snake':
          return lower.join('_');
        case 'kebab':
          return lower.join('-');
        case 'constant':
          return lower.join('_').toUpperCase();
      }
    })
    .join('\n');
}

export interface TextStats {
  lines: number;
  nonEmptyLines: number;
  chars: number;
  bytes: number;
}

export function computeTextStats(text: string): TextStats {
  const linesArr = text.length === 0 ? [] : text.split('\n');
  return {
    lines: linesArr.length,
    nonEmptyLines: linesArr.filter((l) => l.trim().length > 0).length,
    chars: text.length,
    bytes: new TextEncoder().encode(text).length,
  };
}

export type LineTransform = 'dedupe' | 'sort_asc' | 'sort_desc' | 'trim_empty';

export function transformLines(text: string, mode: LineTransform): string {
  const lines = text.split('\n');
  if (mode === 'dedupe') {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const line of lines) {
      if (!seen.has(line)) {
        seen.add(line);
        out.push(line);
      }
    }
    return out.join('\n');
  }
  if (mode === 'sort_asc') {
    return [...lines].sort((a, b) => a.localeCompare(b)).join('\n');
  }
  if (mode === 'sort_desc') {
    return [...lines].sort((a, b) => b.localeCompare(a)).join('\n');
  }
  return lines.filter((l) => l.trim().length > 0).join('\n');
}

export type CronParseResult =
  | { ok: true; summary: string; nextRuns: string[] }
  | { ok: false; error: string };

export const CRON_PRESETS: Array<{ label: string; expr: string }> = [
  { label: '每5分钟', expr: '*/5 * * * *' },
  { label: '每小时整', expr: '0 * * * *' },
  { label: '工作日9点', expr: '0 9 * * 1-5' },
  { label: '每日零点', expr: '0 0 * * *' },
  { label: '每周一9:30', expr: '30 9 * * 1' },
];

function parseCronField(
  raw: string,
  min: number,
  max: number,
  isDow = false
): Set<number> | null {
  const result = new Set<number>();
  const parts = raw.split(',');
  for (const part of parts) {
    if (!part) return null;
    const [rangePart, stepPart] = part.split('/');
    if (part.split('/').length > 2) return null;
    const step = stepPart !== undefined ? Number(stepPart) : 1;
    if (!Number.isInteger(step) || step <= 0) return null;

    let start = min;
    let end = max;
    if (rangePart === '*') {
      start = min;
      end = max;
    } else if (rangePart.includes('-')) {
      const [sStr, eStr] = rangePart.split('-');
      if (rangePart.split('-').length !== 2) return null;
      start = Number(sStr);
      end = Number(eStr);
      if (!Number.isInteger(start) || !Number.isInteger(end)) return null;
      if (start < min || end > (isDow ? 7 : max) || start > end) return null;
    } else {
      const val = Number(rangePart);
      if (!Number.isInteger(val)) return null;
      if (val < min || val > (isDow ? 7 : max)) return null;
      start = val;
      end = stepPart !== undefined ? max : val;
    }

    for (let v = start; v <= end; v += step) {
      result.add(isDow && v === 7 ? 0 : v);
    }
  }
  return result.size > 0 ? result : null;
}

function describeField(raw: string, unit: string): string {
  if (raw === '*') return `每${unit}`;
  if (raw.startsWith('*/')) return `每 ${raw.slice(2)} ${unit}`;
  return `${unit} ${raw}`;
}

export function parseCronExpression(
  expr: string,
  fromDate = new Date(),
  count = 5
): CronParseResult {
  const fields = expr.trim().split(/\s+/);
  if (fields.length !== 5) {
    return { ok: false, error: '请输入标准 5 位 Cron（分 时 日 月 周），例如 */5 * * * *' };
  }
  const [minRaw, hourRaw, domRaw, monRaw, dowRaw] = fields;
  const mins = parseCronField(minRaw, 0, 59);
  const hours = parseCronField(hourRaw, 0, 23);
  const doms = parseCronField(domRaw, 1, 31);
  const mons = parseCronField(monRaw, 1, 12);
  const dows = parseCronField(dowRaw, 0, 6, true);

  if (!mins || !hours || !doms || !mons || !dows) {
    return { ok: false, error: 'Cron 字段取值超出合法范围或格式错误' };
  }

  const domWild = domRaw === '*';
  const dowWild = dowRaw === '*';
  const cursor = new Date(fromDate.getTime());
  cursor.setSeconds(0, 0);
  cursor.setMinutes(cursor.getMinutes() + 1);

  const nextRuns: string[] = [];
  const maxIterations = 525600; // 1 year in minutes
  for (let i = 0; i < maxIterations && nextRuns.length < count; i += 1) {
    const mon = cursor.getMonth() + 1;
    const dom = cursor.getDate();
    const dow = cursor.getDay();
    const hour = cursor.getHours();
    const min = cursor.getMinutes();

    const dayMatch =
      domWild && dowWild
        ? true
        : domWild
          ? dows.has(dow)
          : dowWild
            ? doms.has(dom)
            : doms.has(dom) || dows.has(dow);

    if (mons.has(mon) && dayMatch && hours.has(hour) && mins.has(min)) {
      nextRuns.push(formatLocalDateTime(cursor.getTime()));
    }
    cursor.setMinutes(cursor.getMinutes() + 1);
  }

  const parts: string[] = [];
  if (monRaw !== '*') parts.push(`第 ${monRaw} 月`);
  if (dowRaw !== '*') parts.push(`周 ${dowRaw}`);
  if (domRaw !== '*') parts.push(`${domRaw} 日`);
  parts.push(describeField(hourRaw, '小时'));
  parts.push(describeField(minRaw, '分钟'));

  return {
    ok: true,
    summary: parts.join(' · '),
    nextRuns,
  };
}

export type ColorParseResult =
  | { ok: true; hex: string; rgb: string; hsl: string; r: number; g: number; b: number }
  | { ok: false; error: string };

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  let h = 0;
  let s = 0;

  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case rn:
        h = (gn - bn) / d + (gn < bn ? 6 : 0);
        break;
      case gn:
        h = (bn - rn) / d + 2;
        break;
      default:
        h = (rn - gn) / d + 4;
        break;
    }
    h /= 6;
  }
  return [Math.round(h * 360), Math.round(s * 100), Math.round(l * 100)];
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  const hn = (((h % 360) + 360) % 360) / 360;
  const sn = Math.max(0, Math.min(100, s)) / 100;
  const ln = Math.max(0, Math.min(100, l)) / 100;

  if (sn === 0) {
    const v = Math.round(ln * 255);
    return [v, v, v];
  }
  const hue2rgb = (p: number, q: number, t: number) => {
    let tt = t;
    if (tt < 0) tt += 1;
    if (tt > 1) tt -= 1;
    if (tt < 1 / 6) return p + (q - p) * 6 * tt;
    if (tt < 1 / 2) return q;
    if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
    return p;
  };
  const q = ln < 0.5 ? ln * (1 + sn) : ln + sn - ln * sn;
  const p = 2 * ln - q;
  return [
    Math.round(hue2rgb(p, q, hn + 1 / 3) * 255),
    Math.round(hue2rgb(p, q, hn) * 255),
    Math.round(hue2rgb(p, q, hn - 1 / 3) * 255),
  ];
}

function buildColorResult(r: number, g: number, b: number): ColorParseResult {
  const hex = `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('').toUpperCase()}`;
  const [h, s, l] = rgbToHsl(r, g, b);
  return {
    ok: true,
    hex,
    rgb: `rgb(${r}, ${g}, ${b})`,
    hsl: `hsl(${h}, ${s}%, ${l}%)`,
    r,
    g,
    b,
  };
}

export function parseColorInput(raw: string): ColorParseResult {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { ok: false, error: '请输入 HEX / RGB / HSL 颜色值' };
  }

  const hexMatch = /^#?([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.exec(trimmed);
  if (hexMatch) {
    let h = hexMatch[1];
    if (h.length === 3) {
      h = h
        .split('')
        .map((c) => c + c)
        .join('');
    }
    const r = parseInt(h.slice(0, 2), 16);
    const g = parseInt(h.slice(2, 4), 16);
    const b = parseInt(h.slice(4, 6), 16);
    return buildColorResult(r, g, b);
  }

  const rgbMatch = /^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})(?:\s*,\s*[\d.]+)?\s*\)$/i.exec(
    trimmed
  );
  if (rgbMatch) {
    const r = Number(rgbMatch[1]);
    const g = Number(rgbMatch[2]);
    const b = Number(rgbMatch[3]);
    if (r <= 255 && g <= 255 && b <= 255) {
      return buildColorResult(r, g, b);
    }
    return { ok: false, error: 'RGB 分量需在 0-255 之间' };
  }

  const hslMatch = /^hsla?\(\s*(-?\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)%\s*,\s*(\d+(?:\.\d+)?)%(?:\s*,\s*[\d.]+)?\s*\)$/i.exec(
    trimmed
  );
  if (hslMatch) {
    const h = Number(hslMatch[1]);
    const s = Number(hslMatch[2]);
    const l = Number(hslMatch[3]);
    if (s >= 0 && s <= 100 && l >= 0 && l <= 100) {
      const [r, g, b] = hslToRgb(h, s, l);
      return buildColorResult(r, g, b);
    }
    return { ok: false, error: 'HSL 饱和度/亮度需在 0%-100% 之间' };
  }

  return { ok: false, error: '支持 #2563EB、rgb(37, 99, 235) 或 hsl(221, 83%, 53%)' };
}
