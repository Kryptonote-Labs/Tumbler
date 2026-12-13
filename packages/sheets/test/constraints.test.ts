import { expect, test } from "bun:test";
import { applySpreadsheetCommand, openSpreadsheetArtifact } from "../src/index.ts";
import { buildWorkbookFixture } from "./workbook-fixture.ts";

function template(markup: string) {
  return openSpreadsheetArtifact(buildWorkbookFixture({sheets: [{name: "Template", sheetId: 1, relationshipId: "data",
    xml: `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData/>${markup}</worksheet>`}]}));
}

test("protected sheets reject locked edits and structural changes", () => {
  const a = template('<sheetProtection sheet="1"/>');
  expect(() => a.editCell("A1",999)).toThrow("locked");
  expect(() => applySpreadsheetCommand(a,{name:"insert-rows",sheetId:"1",index:1})).toThrow("protected");
});

test("validation sees the final transaction and rejects the entire invalid paste", () => {
  const a = template(`<dataValidations count="3">
    <dataValidation type="whole" showErrorMessage="1" sqref="A1:A3"><formula1>1</formula1><formula2>10</formula2></dataValidation>
    <dataValidation type="custom" showErrorMessage="1" sqref="B1:B3"><formula1>B1&gt;A1</formula1></dataValidation>
    <dataValidation type="list" showErrorMessage="1" sqref="C1:C3"><formula1>"Red,Blue"</formula1></dataValidation>
  </dataValidations>`);
  const paste = (values: (string | number)[][]) => applySpreadsheetCommand(a, {name:"set-range",sheetId:"1",reference:"A1",values});
  expect(paste([[2,3,"Blue"],[4,5,"Red"]]).calculation.displayText("C2")).toBe("Red");
  expect(() => paste([[1,2],[9,5]])).toThrow("B2");
  expect(() => a.editCell("A1",999)).toThrow("validation");
  expect(() => a.editCell("A1",1.5)).toThrow("validation");
  expect(() => a.editFormula("A1","500+499")).toThrow("validation");
  expect(() => a.editCell("C1","Purple")).toThrow("validation");
  expect(a.worksheet.rows).toHaveLength(0);
});
