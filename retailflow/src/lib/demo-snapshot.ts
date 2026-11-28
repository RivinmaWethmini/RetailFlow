import { initialData, snapshotOf } from "@/store/retail";

/** Static read-only snapshot of seeded data for marketing demos (independent of /app state). */
export const demoSnapshot = snapshotOf(initialData());
