import { expect, test } from "bun:test";
import { createSpreadsheet } from "../src/index.ts";

test("whole-column lookups keep original coordinates across gaps and spilled keys", () => {
  const a = createSpreadsheet().editFormula("A1", "SEQUENCE(2)").editCell("B2", 20)
    .editCell("A1048576", 999).editCell("B1048576", 9);
  for (const [formula, expected] of [
    ["VLOOKUP(2,A:B,2,FALSE)", "20"], ["VLOOKUP(999,A:B,2,FALSE)", "9"],
    ["INDEX(B:B,MATCH(2,A:A,0))", "20"], ["MATCH(999,A:A,0)", "1048576"],
    ["XLOOKUP(999,A:A,B:B)", "9"], ["XMATCH(999,A:A)", "1048576"],
    ["LOOKUP(2,A:A,B:B)", "20"], ["LOOKUP(999,A:B)", "9"],
    ['XLOOKUP(3,A:A,B:B,"none")', "none"],
  ] as const) expect(a.editFormula("D1", formula).calculation.displayText("D1")).toBe(expected);
});

test("classic lookups honor escaped wildcards and choose the closest sorted key", () => {
  const a = createSpreadsheet().editCell("A1", "Alice").editCell("A2", "Cat").editCell("A3", "Celine")
    .editCell("A4", "D*").editCell("B2", 2).editCell("B3", 2).editCell("B4", 4);
  for (const [formula, expected] of [
    ['MATCH("C*",A:A,0)', "2"], ['VLOOKUP("C?t",A:B,2,FALSE)', "2"], ['MATCH("D~*",A1:A4,0)', "4"],
    ['MATCH("Cz",A1:A4,1)', "3"], ["MATCH(2,B2:B4,1)", "2"], ["MATCH(2,B2:B4,0)", "1"],
    ["XMATCH(2,B:B,0,-1)", "3"], ['HLOOKUP("A*",A1:B2,2,FALSE)', "Cat"],
  ] as const) expect(a.editFormula("D1", formula).calculation.displayText("D1")).toBe(expected);
});
