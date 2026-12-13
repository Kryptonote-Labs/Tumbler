import {expect, test} from 'bun:test';
import {applySpreadsheetCommand as apply, createSpreadsheet, openSpreadsheetArtifact} from '../src/index.ts';

test('cut retargets absolute and relative dependencies and keeps overlapping values intact', () => {
  const a = createSpreadsheet().editCell("A1",5).editCell("A2",6).editFormula("B1","A1*2")
    .editFormula("B2",'SUM($A$1:A2)+IF("A1"="A1",1,0)');
  const b = openSpreadsheetArtifact(apply(a,{name:"move-range",sheetId:"1",range:"A1:A2",targetSheetId:"1",reference:"A2"}).bytes());
  expect(b.calculation.displayText("A1")).toBe("");
  expect(b.calculation.displayText("A2")).toBe("5");
  expect(b.calculation.displayText("A3")).toBe("6");
  expect(b.worksheet.cell("B1")?.formula).toBe("A2*2");
  expect(b.calculation.displayText("B1")).toBe("10");
  expect(b.worksheet.cell("B2")?.formula).toBe('SUM($A$2:A3)+IF("A1"="A1",1,0)');
  expect(b.calculation.displayText("B2")).toBe("12");
});

test('cross-sheet moves preserve incoming, internal and outgoing references', () => {
  const a = apply(createSpreadsheet().editCell("A1",2).editFormula("B1","A1+D1").editCell("D1",5)
    .editFormula("C1","B1*2"), {name:"add-sheet",nameValue:"Bob's data"});
  const b = apply(a,{name:"move-range",sheetId:"1",range:"A1:B1",targetSheetId:"2",reference:"E2"});
  expect(b.selectSheet("Sheet1").calculation.displayText("C1")).toBe("14");
  expect(b.selectSheet("Bob's data").worksheet.cell("F2")?.formula).toBe("E2+'Sheet1'!D1");
});

test('copy retains styles and literal types, translates formulas and clears destination holes', () => {
  const a = apply(createSpreadsheet().editCell("A1","001").editFormula("B1","(A1)+$A$1").editCell("C2",7),
    {name:"format-cells",sheetId:"1",range:"A1",patch:{text:{bold:{set:true}}}});
  const b = apply(a,{name:"copy-range",sheetId:"1",range:"A1:C1",targetSheetId:"1",reference:"A2"});
  expect(b.worksheet.cellStyle("A2").font.bold).toBe(true);
  expect(b.worksheet.cell("A2")?.value).toMatchObject({type:"string",value:"001"});
  expect(b.worksheet.cell("B2")?.formula).toBe("(A2)+$A$1");
  expect(b.calculation.displayText("C2")).toBe("");
  expect(a.calculation.displayText("C2")).toBe("7");
});

test('standalone spill copies use visible values while moving part of a spill is rejected', () => {
  const a = createSpreadsheet().editFormula('A1','SEQUENCE(3)');
  const transfer = {sheetId:'1', range:'A2:A3', targetSheetId:'1', reference:'B1'};
  const copy = apply(a,{name:'copy-range',...transfer});
  expect(copy.calculation.displayText('B1')).toBe('2');
  expect(copy.calculation.displayText('B2')).toBe('3');
  expect(() => apply(a,{name:'move-range',...transfer})).toThrow('spill');
});
