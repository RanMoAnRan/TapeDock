import { describe, expect, it } from 'vitest';
import { setBoundedMap, setBoundedRecord } from '../src/lib/cache';

describe('bounded cache utilities', () => {
  it('evicts least-recently-updated Map entries when exceeding maxSize', () => {
    const map = new Map<string, number>();
    setBoundedMap(map, 'a', 1, 2);
    setBoundedMap(map, 'b', 2, 2);
    // Refresh 'a' so 'b' becomes oldest
    setBoundedMap(map, 'a', 10, 2);
    setBoundedMap(map, 'c', 3, 2);

    expect(Array.from(map.entries())).toEqual([
      ['a', 10],
      ['c', 3],
    ]);
  });

  it('evicts oldest Record entries when exceeding maxSize', () => {
    const rec: Record<string, number> = {};
    setBoundedRecord(rec, 'a', 1, 2);
    setBoundedRecord(rec, 'b', 2, 2);
    setBoundedRecord(rec, 'a', 10, 2);
    setBoundedRecord(rec, 'c', 3, 2);

    expect(rec).toEqual({ a: 10, c: 3 });
  });
});
