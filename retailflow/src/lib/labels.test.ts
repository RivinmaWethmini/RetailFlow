import { describe, expect, it } from "vitest";
import { formatDisplayLabel, friendlyErrorMessage } from "./labels";

describe("Commercial UI label formatter & error sanitizer", () => {
  it("converts raw enum values into human-readable labels with zero underscores", () => {
    const rawEnums = [
      ["LOW_STOCK", "Low stock"],
      ["OUT_OF_STOCK", "Out of stock"],
      ["CASH_ON_DELIVERY", "Cash on delivery"],
      ["CARD_TERMINAL", "Card payment"],
      ["BANK_TRANSFER", "Bank transfer"],
      ["PAYMENT_PENDING", "Payment pending"],
      ["IN_PROGRESS", "In progress"],
      ["OPENING_BALANCE", "Opening stock"],
      ["STOCK_RECEIPT", "Stock received"],
      ["ADJUSTMENT_IN", "Stock added"],
      ["ADJUSTMENT_OUT", "Stock removed"],
      ["SALE_DEDUCTION", "Sale"],
      ["PARTIALLY_RETURNED", "Partially returned"],
      ["in_transit", "In transit"],
      ["stock_movements", "Stock movements"],
    ] as const;

    for (const [raw, expected] of rawEnums) {
      const out = formatDisplayLabel(raw);
      expect(out).toBe(expected);
      expect(out).not.toContain("_");
    }
  });

  it("maps technical errors to friendly business-facing messages", () => {
    expect(friendlyErrorMessage(new Error("Prisma transaction failed on P2002"))).toBe(
      "We couldn't save your changes. Please try again.",
    );
    expect(friendlyErrorMessage(new Error("Unique constraint violation on sku"))).toBe(
      "This code or identifier is already in use. Please enter a different value.",
    );
    expect(friendlyErrorMessage(new Error("Insufficient stock for SKU-01"))).toBe(
      "The available stock has changed. Please review quantities before continuing.",
    );
  });
});
