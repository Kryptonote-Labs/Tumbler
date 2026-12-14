import { expect, test } from "bun:test";
import { displayExcelFormula, nativeExcelFormula } from "@tumblerjs/formulas";
import { openSpreadsheetArtifact } from "../src/index.ts";
import { buildWorkbookFixture } from "./workbook-fixture.ts";

const ns = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
function workbook() {
  return openSpreadsheetArtifact(buildWorkbookFixture({
    workbookRelationships: [{
      id: "meta", type: "http://schemas.openxmlformats.org/officeDocument/2006/relationships/sheetMetadata",
      target: "data/metadata.xml",
    }],
    parts: [{
      itemName: "xl/data/metadata.xml", contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheetMetadata+xml",
      xml: `<metadata xmlns="${ns}" xmlns:xda="http://schemas.microsoft.com/office/spreadsheetml/2017/dynamicarray">
        <metadataTypes count="2"><metadataType name="other"/><metadataType name="XLDAPR"/></metadataTypes>
        <futureMetadata name="XLDAPR" count="1"><bk><extLst><ext uri="array"><xda:dynamicArrayProperties fDynamic="1"/></ext></extLst></bk></futureMetadata>
        <cellMetadata count="2"><bk><rc t="1" v="0"/></bk><bk><rc t="2" v="0"/></bk></cellMetadata>
      </metadata>`,
    }],
    sheets: [{name: "Data", sheetId: 1, relationshipId: "data", xml: `<worksheet xmlns="${ns}"><sheetData>
      <row r="1"><c r="A1"><v>4</v></c><c r="B1" cm="2"><f t="array" ref="B1:B3">_xlfn.SEQUENCE(A1)</f></c>
        <c r="C1"><f>SUM(_xlfn.ANCHORARRAY(B1))</f></c><c r="D1" cm="1"><f t="array" ref="D1:D2">_xlfn.SEQUENCE(4)</f></c></row>
      <row r="2"><c r="B2"><v>98</v></c><c r="C2"><f>_xlfn.SINGLE(B1:B4)</f></c></row>
      <row r="3"><c r="B3"><v>99</v></c></row>
    </sheetData></worksheet>` }],
  }));
}

test("dynamic arrays resize beyond the saved rectangle and discard obsolete cached followers", () => {
  const a = workbook();
  expect(["B2","B4","C1","C2","D2","D3"].map(ref => a.calculation.displayText(ref))).toEqual(["2","4","10","2","2",""]);
  const b = openSpreadsheetArtifact(a.editCell("A1", 2).bytes());
  expect(["B2","B3","B4","C1"].map(ref => b.calculation.displayText(ref))).toEqual(["2","","","3"]);
  expect(b.worksheet.cell("B3")?.value).toMatchObject({value: 99});
  expect(b.editCell("B5", 100).editCell("A1", 6).calculation.displayText("B1")).toBe("#SPILL!");
});

test("formula operators round trip through native names without touching quoted text", () => {
  const formula = 'IF(1,@B1#,"B1#")';
  const stored = 'IF(1,_xlfn.SINGLE(_xlfn.ANCHORARRAY(B1)),"B1#")';
  expect(nativeExcelFormula(formula)).toBe(stored);
  expect(nativeExcelFormula(stored)).toBe(stored);
  expect(displayExcelFormula(stored)).toBe(formula);
  expect(workbook().editFormula("F1", "ROWS(B1#)").calculation.displayText("F1")).toBe("4");
});

test("new spills share metadata, survive a copy and release their anchor on overwrite", async () => {
  const { createSpreadsheet, applySpreadsheetCommand } = await import("../src/index.ts");
  const a = createSpreadsheet().editCell("A1", 3).editFormula("B1", "SEQUENCE(A1)").editFormula("C1", "SUM(B1#)");
  const b = openSpreadsheetArtifact(a.bytes());
  expect(b.worksheet.cell("B1")?.group).toMatchObject({ kind: "array", dynamic: true });
  expect(b.worksheet.cell("C1")?.group).toMatchObject({ kind: "array", dynamic: true });
  expect(b.calculation.displayText("C1")).toBe("6");
  const copy = applySpreadsheetCommand(b, {name:"copy-range", sheetId:"1", targetSheetId:"1", range:"B1", reference:"B6"});
  expect(copy.worksheet.cell("B6")?.group).toMatchObject({ dynamic: true, range: { start: { row: 6, column: 2 } } });
  expect(copy.editCell("A6", 2).calculation.displayText("B7")).toBe("2");
  const cleared = copy.editCell("B1", "done");
  expect(cleared.worksheet.cell("B1")?.group).toBeUndefined();
  expect(cleared.calculation.displayText("B2")).toBe("");
  expect(cleared.calculation.displayText("B1")).toBe("done");
  expect(cleared.editFormula("B1", '"_xlfn.SEQUENCE(2)"').worksheet.cell("B1")?.group).toBeUndefined();
});
