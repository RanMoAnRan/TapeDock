import { describe, expect, it } from 'vitest';
import {
  decodeBase64Utf8,
  decodeUrlSafe,
  encodeBase64Utf8,
  encodeUrlSafe,
  escapeJsonString,
  formatJsonText,
  formatLocalDateTime,
  minifyJsonText,
  normalizeExternalUrl,
  parseDateTimeInput,
  parseTimestampInput,
  unescapeJsonString,
} from '../src/lib/devkit';

describe('devkit JSON helpers', () => {
  it('formats and minifies valid JSON with summary', () => {
    const formatted = formatJsonText('{"a":1,"b":[2,3]}');
    expect(formatted.ok).toBe(true);
    if (formatted.ok) {
      expect(formatted.output).toBe('{\n  "a": 1,\n  "b": [\n    2,\n    3\n  ]\n}');
      expect(formatted.summary).toContain('2 个字段');
    }

    const minified = minifyJsonText('{\n  "a": 1,\n  "b": true\n}');
    expect(minified.ok).toBe(true);
    if (minified.ok) {
      expect(minified.output).toBe('{"a":1,"b":true}');
    }
  });

  it('returns error on invalid JSON without throwing', () => {
    const res = formatJsonText('{"a": }');
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error).toContain('JSON');
    }
  });

  it('escapes and unescapes JSON strings', () => {
    const escaped = escapeJsonString('{"name":"测试"}');
    expect(escaped.ok).toBe(true);
    if (escaped.ok) {
      expect(escaped.output).toBe('"{\\"name\\":\\"测试\\"}"');
      const back = unescapeJsonString(escaped.output);
      expect(back.ok).toBe(true);
      if (back.ok) {
        expect(back.output).toBe('{"name":"测试"}');
      }
    }

    const rawUnescaped = unescapeJsonString('{\\"k\\":\\"v\\"}');
    expect(rawUnescaped.ok).toBe(true);
    if (rawUnescaped.ok) {
      expect(rawUnescaped.output).toBe('{"k":"v"}');
    }
  });
});

describe('devkit Timestamp helpers', () => {
  it('auto-detects 10-digit seconds and 13-digit milliseconds', () => {
    const sec = parseTimestampInput('1700000000');
    expect(sec.ok).toBe(true);
    if (sec.ok) {
      expect(sec.unit).toBe('s');
      expect(sec.ms).toBe(1700000000000);
      expect(sec.iso).toBe('2023-11-14T22:13:20.000Z');
    }

    const ms = parseTimestampInput('1700000000123');
    expect(ms.ok).toBe(true);
    if (ms.ok) {
      expect(ms.unit).toBe('ms');
      expect(ms.ms).toBe(1700000000123);
    }
  });

  it('rejects invalid timestamp input', () => {
    expect(parseTimestampInput('abc').ok).toBe(false);
    expect(parseTimestampInput('').ok).toBe(false);
  });

  it('converts datetime string to unix seconds and milliseconds', () => {
    const parsed = parseDateTimeInput('2026-11-26 12:00:00');
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(formatLocalDateTime(parsed.ms)).toBe('2026-11-26 12:00:00');
      expect(parsed.seconds).toBe(Math.floor(parsed.ms / 1000));
    }
  });
});

describe('devkit Codec & URL helpers', () => {
  it('encodes and decodes URL and UTF-8 Base64', () => {
    const urlEnc = encodeUrlSafe('https://a.com/?q=研发工具&k=1');
    expect(urlEnc.ok).toBe(true);
    if (urlEnc.ok) {
      const urlDec = decodeUrlSafe(urlEnc.output);
      expect(urlDec.ok).toBe(true);
      if (urlDec.ok) {
        expect(urlDec.output).toBe('https://a.com/?q=研发工具&k=1');
      }
    }

    const b64Enc = encodeBase64Utf8('你好 DevKit 2026');
    expect(b64Enc.ok).toBe(true);
    if (b64Enc.ok) {
      const b64Dec = decodeBase64Utf8(b64Enc.output);
      expect(b64Dec.ok).toBe(true);
      if (b64Dec.ok) {
        expect(b64Dec.output).toBe('你好 DevKit 2026');
      }
    }

    expect(decodeBase64Utf8('%%%not-base64%%%').ok).toBe(false);
  });

  it('normalizes extension:// URLs to chrome-extension://', () => {
    expect(
      normalizeExternalUrl('extension://hgjccjcpplholndifgionhehodlehogp/pages/jsonPages.html')
    ).toBe('chrome-extension://hgjccjcpplholndifgionhehodlehogp/pages/jsonPages.html');
    expect(normalizeExternalUrl('  https://example.com  ')).toBe('https://example.com');
    expect(normalizeExternalUrl('   ')).toBe('');
  });
});
