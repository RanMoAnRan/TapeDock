import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchBufferWithTimeout, fetchJsonWithTimeout, fetchTextWithTimeout } from '../src/providers/shared';

describe('provider request deadline', () => {
  afterEach(() => vi.useRealTimers());

  it.each([
    ['json', fetchJsonWithTimeout],
    ['text', fetchTextWithTimeout],
    ['arrayBuffer', fetchBufferWithTimeout],
  ] as const)('aborts a %s body that stalls after the response headers arrive', async (method, read) => {
    vi.useFakeTimers();
    let signal: AbortSignal | null | undefined;
    const body = vi.fn(() => new Promise<never>(() => {}));
    const fetchImpl: typeof fetch = vi.fn(async (_, init) => {
      signal = init?.signal;
      return { ok: true, [method]: body } as unknown as Response;
    });

    const result = read('https://example.invalid', 600, fetchImpl);
    const assertion = expect(result).rejects.toThrow('请求超时（600 ms）');
    await vi.advanceTimersByTimeAsync(599);
    expect(body).toHaveBeenCalledOnce();
    expect(signal?.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await assertion;
    expect(signal?.aborted).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('clears its timer on success and on an HTTP error', async () => {
    vi.useFakeTimers();
    const fetchGood: typeof fetch = async () => ({ ok: true, json: async () => ({ ok: 1 }) }) as Response;
    const fetchBad: typeof fetch = async () => ({ ok: false, status: 503 }) as Response;
    await expect(fetchJsonWithTimeout('https://example.invalid', 600, fetchGood)).resolves.toEqual({ ok: 1 });
    await expect(fetchTextWithTimeout('https://example.invalid', 600, fetchBad)).rejects.toThrow('HTTP 503');
    expect(vi.getTimerCount()).toBe(0);
  });
});
