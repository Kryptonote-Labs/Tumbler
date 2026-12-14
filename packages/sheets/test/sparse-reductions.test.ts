import { expect, test } from "bun:test";
import { createSpreadsheet, openSpreadsheetArtifact } from "../src/index.ts";
import { buildWorkbookFixture } from "./workbook-fixture.ts";

test("sparse products align relative offsets and preserve errors even beside blanks", () => {
  const a = createSpreadsheet().editCell("A1", 1).editCell("A2", 2).editCell("B2", 20)
    .editCell("A1048576", 999).editCell("B1048576", 9);
  for (const [formula, expected] of [
    ["SUMPRODUCT(A:A,B:B)", "9031"], ["SUMPRODUCT(A1:A1048575,B2:B1048576)", "20"],
    ["SUMPRODUCT(A:A,B:B,A:A)", "8982089"], ["SUMPRODUCT(A:A,C:C)", "0"],
    ["SUMPRODUCT(A:A,B1:B2)", "#VALUE!"], ["SUMSQ(A:A)", "998006"], ["SUMSQ(C:C)", "0"],
    ["GCD(B:B)", "1"], ["LCM(B:B)", "180"],
  ] as const) expect(a.editFormula("D1", formula).calculation.displayText("D1")).toBe(expected);
  const failed = a.editFormula("B99", "1/0").editFormula("D1", "SUMPRODUCT(A:A,B:B)");
  expect(failed.calculation.displayText("D1")).toBe("#DIV/0!");
});

test("whole-column subtotal preserves row visibility and nested aggregate semantics", () => {
  const a = openSpreadsheetArtifact(buildWorkbookFixture({sheets: [{
    name: "Inputs", sheetId: 1, relationshipId: "data",
    xml: `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>
      <row r="1"><c r="A1"><v>2</v></c></row>
      <row r="2" hidden="1"><c r="A2"><v>7</v></c></row>
      <row r="3"><c r="A3"><f>SUBTOTAL(9,A1:A2)</f></c></row>
      <row r="1048576"><c r="A1048576"><v>10</v></c></row>
    </sheetData></worksheet>`,
  }]}));
  expect(a.editFormula("B1", "SUBTOTAL(9,A:A)").calculation.displayText("B1")).toBe("19");
  expect(a.editFormula("B1", "SUBTOTAL(109,A:A)").calculation.displayText("B1")).toBe("12");
  expect(a.editFormula("B1", "AGGREGATE(9,1,A:A)").calculation.displayText("B1")).toBe("12");
});
