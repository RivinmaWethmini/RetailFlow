import { escapeCsvCell, parseCsv, serializeCsv } from "../src/common/utils/csv.util";

describe("CSV Utility (RFC-4180 & Formula Injection Protection)", () => {
  it("neutralizes spreadsheet formula-injection prefixes", () => {
    expect(escapeCsvCell("=SUM(A1:A5)")).toBe("'=SUM(A1:A5)");
    expect(escapeCsvCell("+1234")).toBe("'+1234");
    expect(escapeCsvCell("-10")).toBe("'-10");
    expect(escapeCsvCell("@cmd")).toBe("'@cmd");
    expect(escapeCsvCell('Normal, "Quoted"')).toBe('"Normal, ""Quoted"""');
  });

  it("round-trips serialized CSV with commas and quotes cleanly", () => {
    const csv = serializeCsv(["product_name", "sku", "selling_price"], [
      ['Linen "Resort" Shirt, Ivory', "LL-001", "6850.00"],
    ]);
    const parsed = parseCsv(csv);
    expect(parsed.headers).toEqual(["product_name", "sku", "selling_price"]);
    expect(parsed.rows).toEqual([
      { product_name: 'Linen "Resort" Shirt, Ivory', sku: "LL-001", selling_price: "6850.00" },
    ]);
  });

  it("enforces max row limit to prevent memory exhaustion", () => {
    const csv = "a,b\n1,2\n3,4\n5,6\n";
    expect(() => parseCsv(csv, 2)).toThrow(/exceeds maximum/i);
  });
});
