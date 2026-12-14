import { expect, test } from "bun:test";
import { createSpreadsheet, formatSpreadsheetCellValue } from "../src/index.ts";

test("TEXT and formatted cells agree on elapsed totals, fractional seconds and calendar fields", () => {
  const book = createSpreadsheet();
  for (const [value, code, expected] of [
    [1.5, "[h]:mm:ss", "36:00:00"], [1.5, "[mm]:ss", "2160:00"], [1.5, "[ss]", "129600"],
    [0.5, "h:mm AM/PM", "12:00 PM"], [0.001, "mm:ss.0", "01:26.4"],
    [45000, "mmm d, yyyy", "Mar 15, 2023"], [45000, "dddd", "Wednesday"],
    [45000.75, "yyyy-mm-dd hh:mm", "2023-03-15 18:00"], [0.0001, "[ss].00", "08.64"],
  ] as const) {
    const a = book.editFormula("A1", `TEXT(${value},"${code}")`);
    expect(a.calculation.displayText("A1")).toBe(expected);
    expect(formatSpreadsheetCellValue({type: "number", value, lexical: String(value)}, {numberFormatCode: code})).toBe(expected);
  }
  expect(book.editFormula("A1", 'TEXT(-1,"hh:mm")').calculation.displayText("A1")).toBe("#VALUE!");
});
