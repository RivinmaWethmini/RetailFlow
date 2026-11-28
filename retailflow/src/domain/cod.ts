import type { Delivery, Settlement } from "./types";
import { round2 } from "@/lib/utils";

export type CodStatus = "matched" | "missing" | "partial" | "duplicate";
export interface CodRow {
  deliveryId: string; orderId: string; courier: string; tracking: string;
  expected: number; received: number; status: CodStatus; difference: number; records: number;
}

/** Compares delivered COD parcels with illustrative courier settlement records (matched by tracking number). */
export function reconcileCod(deliveries: Delivery[], settlements: Settlement[]) {
  const byTrack = new Map<string, Settlement[]>();
  for (const s of settlements) byTrack.set(s.tracking, [...(byTrack.get(s.tracking) ?? []), s]);
  const rows: CodRow[] = deliveries
    .filter((d) => d.status === "delivered" && d.cod > 0)
    .map((d) => {
      const recs = byTrack.get(d.tracking) ?? [];
      const received = round2(recs.reduce((a, r) => a + r.amount, 0));
      let status: CodStatus;
      if (recs.length === 0) status = "missing";
      else if (recs.length > 1) status = "duplicate";
      else if (received + 0.5 < d.cod) status = "partial";
      else status = "matched";
      return { deliveryId: d.id, orderId: d.orderId, courier: d.courier, tracking: d.tracking, expected: d.cod, received, status, difference: round2(received - d.cod), records: recs.length };
    });
  const sum = (st: CodStatus) => rows.filter((r) => r.status === st);
  return {
    rows,
    counts: { matched: sum("matched").length, missing: sum("missing").length, partial: sum("partial").length, duplicate: sum("duplicate").length },
    missingAmount: round2(sum("missing").reduce((a, r) => a + r.expected, 0)),
    shortfall: round2(sum("partial").reduce((a, r) => a - r.difference, 0)),
    duplicateExcess: round2(sum("duplicate").reduce((a, r) => a + r.difference, 0)),
  };
}
