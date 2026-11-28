export interface QueuedSale {
  key: string; // idempotency key
  createdAt: string;
  items: { name: string; qty: number; price: number }[];
  total: number;
}

export interface SyncReport {
  accepted: QueuedSale[];
  duplicates: QueuedSale[];
  serverKeys: string[];
}

/**
 * LOCAL SIMULATION of server sync. The "server" is just a set of idempotency keys held in the browser.
 * A real backend must enforce idempotency on its own side (unique constraint on the key per tenant).
 */
export function syncQueue(queue: QueuedSale[], serverKeys: string[]): SyncReport {
  const seen = new Set(serverKeys);
  const accepted: QueuedSale[] = [];
  const duplicates: QueuedSale[] = [];
  for (const q of queue) {
    if (seen.has(q.key)) duplicates.push(q);
    else { seen.add(q.key); accepted.push(q); }
  }
  return { accepted, duplicates, serverKeys: [...seen] };
}
