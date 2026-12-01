/**
 * Maintain an insertion-ordered bounded Map (evicts least-recently-updated entries).
 */
export function setBoundedMap<K, V>(
  map: Map<K, V>,
  key: K,
  value: V,
  maxSize: number
): void {
  if (map.has(key)) {
    map.delete(key);
  }
  map.set(key, value);
  while (map.size > maxSize) {
    const oldestKey = map.keys().next().value;
    if (oldestKey === undefined) break;
    map.delete(oldestKey);
  }
}

/** Concurrent callers of the same request share its result, including its error. */
export function shareInFlight<K, V>(
  pending: Map<K, Promise<V>>,
  key: K,
  start: () => Promise<V>
): Promise<V> {
  const existing = pending.get(key);
  if (existing) return existing;
  const request = Promise.resolve().then(start).finally(() => {
    pending.delete(key);
  });
  pending.set(key, request);
  return request;
}

/**
 * Maintain a bounded plain Record cache by evicting oldest inserted keys.
 */
export function setBoundedRecord<V>(
  record: Record<string, V>,
  key: string,
  value: V,
  maxSize: number
): void {
  if (Object.prototype.hasOwnProperty.call(record, key)) {
    delete record[key];
  }
  record[key] = value;
  const keys = Object.keys(record);
  const overflow = keys.length - maxSize;
  for (let i = 0; i < overflow; i += 1) {
    delete record[keys[i]];
  }
}
