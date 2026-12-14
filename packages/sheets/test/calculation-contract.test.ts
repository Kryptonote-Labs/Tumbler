import { expect, test } from "bun:test";
import { createSpreadsheet, inspectSpreadsheet, openSpreadsheetArtifact } from "../src/index.ts";
import { buildWorkbookFixture } from "./workbook-fixture.ts";

function imported(rows: string) {
  return openSpreadsheetArtifact(buildWorkbookFixture({sheets: [{
    name: "Inputs", sheetId: 1, relationshipId: "inputs",
    xml: `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rows}</sheetData></worksheet>`,
  }]}));
}

test("local inspection agrees with sparse inspection for spills, blanks and failed formulas", () => {
  const sheet = imported(`<row r="1"><c r="A1"><f>SEQUENCE(5)</f></c><c r="B1"><f>UNKNOWN()</f></c></row>
    <row r="2"><c r="B2"/></row><row r="1048576"><c r="XFD1048576"><v>7</v></c></row>`);
  const start = {row: 1, column: 1};
  const local = sheet.calculation.inspect({start, end: {row: 2, column: 2}});
  const all = sheet.calculation.inspect({start, end: {row: 1048576, column: 16384}});
  expect(local).toEqual(all.slice(0, 4));
  expect(local.map(cell => cell.value)).toEqual([1, "#N/A", 2, null]);
  expect(local[1]?.diagnostic).toBeDefined();
  expect(all.at(-1)?.reference).toBe("XFD1048576");
});

test("shared formula followers recalculate after edits and XLSX round trips", () => {
  const source = imported(`<row r="1"><c r="A1"><v>5</v></c><c r="B1"><f t="shared" ref="B1:B2" si="0">$A1*2</f><v>10</v></c></row>
    <row r="2"><c r="A2"><v>6</v></c><c r="B2"><f t="shared" si="0"/><v>12</v></c><c r="C2"><f>SUM(B1:B2)</f><v>22</v></c></row>`);
  const edited = openSpreadsheetArtifact(source.editCell("A2", 50).bytes());
  expect(edited.worksheet.cell("B2")?.formula).toBe("$A2*2");
  expect(edited.calculation.displayText("C2")).toBe("110");
  expect(edited.calculation.diagnostics).toEqual([]);
});

test("failed dependencies stay unavailable in either evaluation order", () => {
  const sheet = imported(`<row r="1"><c r="A1"><f>B1+1</f><v>7</v></c><c r="B1"><f>UNKNOWN(D1)</f><v>6</v></c><c r="C1"><f>B1+2</f><v>8</v></c></row>`);
  const cells = inspectSpreadsheet(sheet).cells;
  expect(cells.map(c => c.value)).toEqual(["#N/A", "#N/A", "#N/A"]);
  expect(cells.every(c => c.diagnostic)).toBe(true);
  expect(sheet.worksheet.cell("B1")?.value).toMatchObject({value: 6});
});

test("sparse ranges count implicit blanks and align projected values at the grid edge", () => {
  const a = createSpreadsheet().editCell("A1048576", 5).editCell("B1048576", 10).editCell("B3", 4);
  for (const [formula, expected] of [
    ["SUM(A1:A1048576)", "5"], ["COUNTBLANK(A:A)", "1048575"], ['COUNTIF(A:A,"")', "1048575"],
    ["SUMIF(A:A,5,B:B)", "10"], ['SUMIF(A:A,"",B:B)', "4"], ["ROWS(A1:A100001)", "100001"],
  ] as const) expect(a.editFormula("C1", formula).calculation.displayText("C1")).toBe(expected);
});

test("comparisons preserve type and leading zeroes", () => {
  for (const formula of ['5="5"', '"001"="1"', '"2"<10', 'TRUE="TRUE"']) {
    expect(createSpreadsheet().editFormula("A1", formula).calculation.displayText("A1")).toBe("FALSE");
  }
});

test("array outputs belong to the anchor even when the producer wrote cached cells", () => {
  const a = imported(`<row r="1"><c r="A1"><v>6</v></c><c r="B1"><f t="array" ref="B1:B2">A1:A2*2</f><v>12</v></c></row>
    <row r="2"><c r="A2"><v>7</v></c><c r="B2"><v>14</v></c></row>`).editCell("A2", 50);
  expect(a.calculation.displayText("B2")).toBe("100");
  expect(() => a.editCell("B2", 2)).toThrow("array formula");
  const dynamic = createSpreadsheet().editFormula("A1","SEQUENCE(3)");
  expect(inspectSpreadsheet(dynamic, "1", "A2:A3").cells.map(c => c.value)).toEqual([2,3]);
});

test("multi-criteria aggregates align whole columns and include result-only rows", () => {
  const a = imported(`<row r="1"><c r="A1"><v>1</v></c><c r="B1"><v>2</v></c><c r="C1"><v>5</v></c></row>
    <row r="4"><c r="B4"><v>2</v></c><c r="C4"><v>7</v></c></row>
    <row r="8"><c r="C8"><v>4</v></c></row>
    <row r="1048576"><c r="A1048576"><v>1</v></c><c r="B1048576"><v>2</v></c><c r="C1048576"><v>9</v></c></row>`);
  for (const [formula, expected] of [
    ["COUNTIFS(A:A,1,B:B,2)", "2"], ["SUMIFS(C:C,A:A,1,B:B,2)", "14"],
    ["AVERAGEIFS(C:C,A:A,1,B:B,2)", "7"], ['COUNTIFS(A:A,"",B:B,"")', "1048573"],
    ['SUMIFS(C:C,A:A,"",B:B,"")', "4"], ['SUMIFS(C:C,A:A,"",B:B,2)', "7"],
    ["COUNTIFS(A2:A1048576,1,B2:B1048576,2)", "1"], ["AVERAGEIFS(C:C,A:A,77)", "#DIV/0!"],
    ["COUNTIFS(A:A,1,B1:B2,2)", "#VALUE!"],
  ] as const) expect(a.editFormula("D1", formula).calculation.displayText("D1")).toBe(expected);
});
