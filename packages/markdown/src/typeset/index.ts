export { createFonts, type Extent, type Font, type Fonts, type MeasureText, type TextFace } from './fonts';
export { createCache, setDocument, type DocumentContext, type Mark, type SetBlock, type Sheet } from './document';
export type { Cell, InlineObject, Line, Look } from './inline';
export { placeSheets, type Caret, type PlacedDocument, type PlacedSheet, type Row } from './geometry';
export { paintPage, paintRows, type PaintOptions } from './paint';
export { printPages, type PrintedDocument, type PrintedPage } from './pages';
