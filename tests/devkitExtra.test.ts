import { describe, expect, it } from 'vitest';
import {
  computeTextStats,
  convertCase,
  decodeJwtToken,
  digestTextHex,
  evaluateRegex,
  generatePassword,
  generateUuidV4,
  parseColorInput,
  parseCronExpression,
  transformLines,
} from '../src/lib/devkitExtra';

describe('devkitExtra JWT decoder', () => {
  it('decodes valid JWT header, payload, and expiry metadata', () => {
    // {"alg":"HS256","typ":"JWT"} . {"sub":"u_1001","name":"测试","exp":1893456000} . sig
    const header = btoa(JSON.stringify({ alg: 'HS256', typ: 'JWT' }))
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '');
    const payloadBytes = new TextEncoder().encode(
      JSON.stringify({ sub: 'u_1001', name: '测试', exp: 1893456000, iat: 1700000000 })
    );
    let bin = '';
    payloadBytes.forEach((b) => (bin += String.fromCharCode(b)));
    const payload = btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    const token = `${header}.${payload}.mock_signature`;

    const res = decodeJwtToken(token, 1750000000000);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.headerJson).toContain('"HS256"');
      expect(res.payloadJson).toContain('"测试"');
      expect(res.expired).toBe(false);
      expect(res.expText).toBeTruthy();
      expect(res.iatText).toBeTruthy();
    }

    const expiredRes = decodeJwtToken(token, 1900000000000);
    expect(expiredRes.ok).toBe(true);
    if (expiredRes.ok) {
      expect(expiredRes.expired).toBe(true);
    }
  });

  it('rejects malformed JWT', () => {
    expect(decodeJwtToken('not-a-jwt').ok).toBe(false);
    expect(decodeJwtToken('a.b').ok).toBe(false);
  });
});

describe('devkitExtra Regex tester', () => {
  it('finds all matches and capture groups with g flag', () => {
    const res = evaluateRegex('(\\w+)=(\\d+)', 'g', 'a=10, b=20');
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.matches).toHaveLength(2);
      expect(res.matches[0].match).toBe('a=10');
      expect(res.matches[0].groups).toEqual(['a', '10']);
      expect(res.matches[1].index).toBe(6);
    }
  });

  it('guards against zero-length infinite loops and invalid patterns', () => {
    const empty = evaluateRegex('^', 'g', 'abc');
    expect(empty.ok).toBe(true);
    expect(evaluateRegex('[unclosed', 'g', 'abc').ok).toBe(false);
  });
});

describe('devkitExtra Generator & Hash', () => {
  it('generates valid UUID v4 and custom passwords', () => {
    const uuid = generateUuidV4();
    expect(uuid).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);

    const pwd = generatePassword(20, { upper: true, lower: true, digits: true, symbols: false });
    expect(pwd).toHaveLength(20);
    expect(pwd).toMatch(/^[A-Za-z0-9]+$/);
  });

  it('computes SHA-256 and SHA-1 hex digests', async () => {
    const sha256 = await digestTextHex('hello', 'SHA-256');
    expect(sha256).toBe('2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824');

    const sha1 = await digestTextHex('hello', 'SHA-1');
    expect(sha1).toBe('aaf4c61ddcc5e8a2dabede0f3b482cd9aea9434d');
  });
});

describe('devkitExtra Text & Case helpers', () => {
  it('converts naming styles accurately', () => {
    expect(convertCase('user_order_id', 'camel')).toBe('userOrderId');
    expect(convertCase('userOrderId', 'snake')).toBe('user_order_id');
    expect(convertCase('userOrderId', 'kebab')).toBe('user-order-id');
    expect(convertCase('user-order-id', 'pascal')).toBe('UserOrderId');
    expect(convertCase('userOrderId', 'constant')).toBe('USER_ORDER_ID');
  });

  it('computes text stats and transforms lines', () => {
    const stats = computeTextStats('hello\n世界\n');
    expect(stats.lines).toBe(3);
    expect(stats.nonEmptyLines).toBe(2);
    expect(stats.chars).toBe(9);
    expect(stats.bytes).toBe(13);

    expect(transformLines('b\na\nb\n\nc', 'dedupe')).toBe('b\na\n\nc');
    expect(transformLines('b\na\nc', 'sort_asc')).toBe('a\nb\nc');
    expect(transformLines('b\n\n  \na', 'trim_empty')).toBe('b\na');
  });
});

describe('devkitExtra Cron parser', () => {
  it('parses 5-field cron and computes next 5 runs', () => {
    const base = new Date('2026-11-26T08:50:00');
    const res = parseCronExpression('*/5 9 * * 1-5', base, 5);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.nextRuns).toHaveLength(5);
      expect(res.nextRuns[0]).toBe('2026-11-26 09:00:00');
      expect(res.nextRuns[1]).toBe('2026-11-26 09:05:00');
      expect(res.summary).toContain('每 5 分钟');
    }

    expect(parseCronExpression('* * *').ok).toBe(false);
    expect(parseCronExpression('99 * * * *').ok).toBe(false);
  });
});

describe('devkitExtra Color converter', () => {
  it('converts HEX, RGB, and HSL bidirectionally', () => {
    const fromHex = parseColorInput('#2563eb');
    expect(fromHex.ok).toBe(true);
    if (fromHex.ok) {
      expect(fromHex.hex).toBe('#2563EB');
      expect(fromHex.rgb).toBe('rgb(37, 99, 235)');
      expect(fromHex.hsl).toMatch(/^hsl\(221,\s*83%,\s*53%\)$/);
    }

    const fromShortHex = parseColorInput('#0f0');
    expect(fromShortHex.ok).toBe(true);
    if (fromShortHex.ok) {
      expect(fromShortHex.hex).toBe('#00FF00');
      expect(fromShortHex.rgb).toBe('rgb(0, 255, 0)');
    }

    const fromRgb = parseColorInput('rgb(255, 0, 0)');
    expect(fromRgb.ok).toBe(true);
    if (fromRgb.ok) {
      expect(fromRgb.hex).toBe('#FF0000');
      expect(fromRgb.hsl).toBe('hsl(0, 100%, 50%)');
    }

    const fromHsl = parseColorInput('hsl(240, 100%, 50%)');
    expect(fromHsl.ok).toBe(true);
    if (fromHsl.ok) {
      expect(fromHsl.hex).toBe('#0000FF');
    }

    expect(parseColorInput('not-a-color').ok).toBe(false);
  });
});
