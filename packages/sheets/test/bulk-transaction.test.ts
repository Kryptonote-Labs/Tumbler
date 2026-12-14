import { expect, test } from "bun:test";
import { applySpreadsheetCommand, createSpreadsheet, openSpreadsheetArtifact } from "../src/index.ts";

test("native paste retains typed values, formulas, dimensions and command ordering", () => {
  const source = createSpreadsheet().editCell("G3", "keep");
  const edited = applySpreadsheetCommand(source, {name: "batch", commands: [
    {name: "set-cell", sheetId: "1", reference: "D3", value: 12},
    {name: "set-cell", sheetId: "1", reference: "A3", value: "=literal"},
    {name: "set-cell", sheetId: "1", reference: "D3", value: 20},
    {name: "set-formula", sheetId: "1", reference: "B3", formula: "D3*2"},
    {name: "insert-rows", sheetId: "1", index: 2},
    {name: "set-cell", sheetId: "1", reference: "D3", value: true},
  ]});
  const result = openSpreadsheetArtifact(edited.bytes());
  expect(result.worksheet.cell("A4")?.value).toMatchObject({type: "string", value: "=literal"});
  expect(result.worksheet.cell("D3")?.value).toMatchObject({type: "boolean", value: true});
  expect(result.calculation.displayText("B4")).toBe("40");
  expect(result.worksheet.dimension).toEqual({start:{row:3,column:1}, end:{row:4,column:7}});
  expect(source.worksheet.cell("D3")).toBeUndefined();
});
