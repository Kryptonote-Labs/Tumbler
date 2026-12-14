import { decodeSlideBytes } from './base64.ts';
import { entranceAnimation } from './animation.ts';
import { authorSlideAnimation } from './animation-authoring.ts';
import { slideTransition } from './transitions.ts';
import { setSlideTransition } from './transition-authoring.ts';
import { editPresentationChart, insertPresentationChart } from './chart-authoring.ts';
import { chartResourcesSchema } from '@tumblerjs/charts';
import { formatPresentationTable } from './table-format.ts';
import { gradientFill } from './gradient-authoring.ts';
import { backgroundFill, setPresentationBackground, setSlideBackground } from "./background-authoring.ts";
import { insertPresentationInk } from "./ink-authoring.ts";
import { findPresentationMatches } from "./search.ts";
import { editPresentationTable } from "./table-edit.ts";
import { pastePresentationObject } from "./clipboard.ts";
import { openPresentationArtifact } from "./artifact.ts";
import { z } from "zod";
import { isMathEquation, type MathEquation } from "@tumblerjs/core/math";
import { normalizeFormattingPatch, type FormattingPatch } from "@tumblerjs/core";
import { type PresentationArtifact } from "./artifact.ts";
import {
  deleteSlide,
  insertSlide,
  moveSlide,
  setSlideVisibility,
  setSlideNotes,
  slideById,
} from "./authoring-slides.ts";
import { arrangeObject, deleteObject, duplicateObject, insertObject } from "./authoring-objects.ts";
import { layoutNames } from "./layout-slots.ts";
import { applyPresentationLayout } from "./authoring-layout.ts";
import { paragraphFormat } from "./paragraph-format.ts";

import { authorMetadata } from './authoring-metadata.ts';
import { EMUS_PER_PIXEL } from './geometry.ts';

const number = z.number().finite();
// DrawingML stores body insets as ST_Coordinate32 values in EMUs.
const inset = number.nonnegative().max(2147483647 / EMUS_PER_PIXEL);
const id = z.string().min(1);
const equation = z.custom<MathEquation>(isMathEquation).describe('Structured equation {body:[nodes]} as in @tumblerjs/core/math.');
const target = { slideId: id, objectKey: id };
const range = { start: z.number().int().nonnegative(), end: z.number().int().nonnegative() };
const cell = z
  .object({ row: z.number().int().nonnegative(), column: z.number().int().nonnegative() })
  .strict()
  .optional();
const bounds = z
  .object({ x: number, y: number, width: number.nonnegative(), height: number.nonnegative() })
  .strict();
const color = z.string().regex(/^(#[a-f\d]{6}|none)$/i);
const change = <T extends z.ZodType>(value: T) =>
  z.union([z.object({ set: value }).strict(), z.object({ inherit: z.literal(true) }).strict()]);
const patch = z
  .object({
    text: z
      .object({
        fontSize: change(z.number().min(1).max(4000)).optional(),
        fontFamily: change(z.string().trim().min(1).max(255)).optional(),
        bold: change(z.boolean()).optional(),
        italic: change(z.boolean()).optional(),
        underline: change(z.enum(["none", "single", "double"])).optional(),
        color: change(
          z.discriminatedUnion("type", [
            z.object({ type: z.literal("automatic") }).strict(),
            z
              .object({ type: z.literal("rgb"), value: z.string().regex(/^#[a-f\d]{6}$/i) })
              .strict(),
          ]),
        ).optional(),
      })
      .strict()
      .optional(),
    block: z
      .object({
        horizontalAlignment: change(z.enum(["start", "center", "end", "justify"])).optional(),
        verticalAlignment: change(z.enum(["top", "center", "bottom"])).optional(),
      })
      .strict()
      .optional(),
  })
  .strict()
  .transform((value) => normalizeFormattingPatch(value as FormattingPatch));
const tableBorder = z.object({ color, width: number.nonnegative(), dash: z.enum(['solid', 'dash', 'dot', 'double']) }).strict();
const chartContent = z.object({ xml: z.string(), workbook: z.string().optional(), resources: chartResourcesSchema.optional() }).strict();
const singlePresentationCommand = z.discriminatedUnion("name", [
  z.object({ name: z.literal('add-animation'), ...target, animation: entranceAnimation }).strict(),
  z.object({ name: z.literal('update-animation'), slideId: id, animationId: id, animation: entranceAnimation }).strict(),
  z.object({ name: z.literal('remove-animation'), slideId: id, animationId: id }).strict(),
  z.object({ name: z.literal('move-animation'), slideId: id, animationId: id, index: z.number().int().nonnegative() }).strict(),
  z.object({ name: z.literal('set-transition'), slideId: id, transition: slideTransition.nullable() }).strict(),
  z.object({ name: z.literal('edit-chart'), ...target, content: chartContent }).strict(),
  z.object({ name: z.literal('insert-chart'), slideId: id, bounds, content: chartContent }).strict(),
  z.object({ name: z.literal('format-table'), ...target,
    row: z.number().int().nonnegative(), column: z.number().int().nonnegative(),
    scope: z.enum(['cell', 'row', 'column', 'table']),
    fill: color.optional(), borders: z.object({ top: tableBorder.optional(), right: tableBorder.optional(), bottom: tableBorder.optional(), left: tableBorder.optional() }).strict().optional(),
    verticalAlignment: z.enum(['top', 'center', 'bottom']).optional(),
    padding: number.nonnegative().optional(),
  }).strict(),
  z
    .object({
      name: z.literal("edit-table"),
      ...target,
      action: z.enum([
        "resize-row",
        "resize-column",
        "distribute-rows",
        "distribute-columns",
        "insert-row",
        "delete-row",
        "insert-column",
        "delete-column",
        "merge",
        "split",
      ]),
      row: z.number().int().nonnegative(),
      column: z.number().int().nonnegative(),
      size: number.positive().optional(),
      endRow: z.number().int().nonnegative().optional(),
      endColumn: z.number().int().nonnegative().optional(),
    })
    .strict(),
  z
    .object({
      name: z.literal("paste-object"),
      samePresentation: z.boolean().optional(),
      slideId: id,
      source: z.string(),
      sourceSlideId: id,
      objectKey: id,
    })
    .strict(),
  z
    .object({
      name: z.literal("layout"),
      slideId: id,
      layout: z.enum(layoutNames),
    })
    .strict(),
  z
    .object({
      name: z.literal("insert-slide"),
      index: z.number().int().nonnegative(),
      sourceId: id.optional(),
      layoutSourceId: id.optional(),
    })
    .strict(),
  z.object({ name: z.literal("set-notes"), slideId: id, notes: z.string() }).strict(),
  z.object({ name: z.literal("delete-slide"), slideId: id }).strict(),
  z.object({ name: z.literal("set-master-objects-hidden"), slideId: id, hidden: z.boolean() }).strict(),
  z.object({ name: z.literal("set-slide-hidden"), slideId: id, hidden: z.boolean() }).strict(),
  z
    .object({ name: z.literal("move-slide"), slideId: id, index: z.number().int().nonnegative() })
    .strict(),
  z.object({ name: z.literal("set-background"), slideId: id, fill: backgroundFill, scope: z.literal("presentation").optional() }).strict(),
  z
    .object({
      name: z.literal("background"),
      slideId: id,
      color: z.string().regex(/^#[a-f\d]{6}$/i),
    })
    .strict(),
  z
    .object({
      name: z.literal("insert-object"),
      slideId: id,
      bounds,
      object: z.discriminatedUnion("kind", [
        z
          .object({
            kind: z.literal("shape"),
            geometry: z
              .enum([
                "rect",
                "roundRect",
                "ellipse",
                "triangle",
                "diamond",
                "line",
                "rightArrow",
                "chevron",
                "star5",
              ])
              .optional(),
            /** SVG path data in a width × height viewBox, drawn as editable custom geometry. A string is a host reference the host must resolve first. */
            path: z
              .union([
                z.object({ d: z.string().min(1).max(200_000), width: number.positive(), height: number.positive() }).strict(),
                z.string().min(1).max(200),
              ])
              .optional(),
            text: z.string().optional(),
            cornerRadius: number.nonnegative().optional(),
            fill: color.optional(),
            stroke: color.optional(),
            fontSize: number.min(1).max(4000).optional(),
            fontFamily: z.string().trim().min(1).max(255).optional(),
            bold: z.boolean().optional(),
            textColor: z.string().regex(/^#[a-f\d]{6}$/i).optional(),
            horizontalAlignment: z.enum(["start", "center", "end", "justify"]).optional(),
            verticalAlignment: z.enum(["top", "center", "bottom"]).optional(),
            textInset: z.tuple([inset, inset, inset, inset]).optional(),
          })
          .strict(),
        z
          .object({
            kind: z.literal("image"),
            data: z.string(),
            contentType: z.enum(["image/png", "image/jpeg", "image/gif"]),
          })
          .strict(),
        z
          .object({
            kind: z.literal("table"),
            rows: z.number().int().positive(),
            columns: z.number().int().positive(),
          })
          .strict(),
      ]),
    })
    .strict(),
  z.object({
    name: z.literal("insert-ink"), slideId: id,
    points: z.array(z.tuple([number, number, number.min(0).max(1)])).min(1),
    color: z.string().regex(/^#[a-f\d]{6}$/i), size: number.positive(),
    highlighter: z.boolean().optional(),
  }).strict(),
  z.object({ name: z.literal('set-link'), ...target, href: z.string(), start: z.number().int().nonnegative().optional(), end: z.number().int().nonnegative().optional(), cell }).strict(),
  z.object({ name: z.literal('rename-object'), ...target, value: z.string().trim().min(1) }).strict(),
  z.object({ name: z.literal('set-alt-text'), ...target, alt: z.string() }).strict(),
  z.object({ name: z.literal('replace-picture'), ...target, data: z.string(), contentType: z.enum(['image/png', 'image/jpeg', 'image/gif']) }).strict(),
  z.object({ name: z.literal("delete-object"), ...target }).strict(),
  z.object({ name: z.literal("duplicate-object"), ...target }).strict(),
  z
    .object({
      name: z.literal("arrange"),
      ...target,
      action: z.enum([
        "front",
        "back",
        "forward",
        "backward",
        "left",
        "center",
        "right",
        "top",
        "middle",
        "bottom",
      ]),
    })
    .strict(),
  z
    .object({
      name: z.literal("update-object"),
      ...target,
      ...bounds.shape,
      rotation: number.optional(),
      flipH: z.boolean().optional(),
      flipV: z.boolean().optional(),
    })
    .strict(),
  z
    .object({
      name: z.literal("edit-text"),
      ...target,
      ...range,
      cell,
      value: z.string(),
      formatting: patch.optional(),
    })
    .strict(),
  z.object({ name: z.literal("format-text"), ...target, ...range, cell, patch }).strict(),
  /** Replaces the range with an editable equation; a range holding one equation edits it in place. */
  z.object({ name: z.literal("set-equation"), ...target, ...range, cell, equation }).strict(),
  z
    .object({
      name: z.literal("style-shape"),
      ...target,
      fill: z.union([color, gradientFill]).optional(),
      stroke: color.optional(),
      strokeWidth: number.nonnegative().optional(),
      cornerRadius: number.nonnegative().optional(),
    })
    .strict(),
  z
    .object({
      name: z.literal("paragraph"),
      ...target,
      ...range,
      cell,
      bullet: z.enum(["none", "bullet", "number"]).optional(),
      level: z.number().int().min(0).max(8).optional(),
      lineSpacing: number.positive().optional(),
      before: number.nonnegative().optional(),
      after: number.nonnegative().optional(),
      verticalAlignment: z.enum(["top", "center", "bottom"]).optional(),
    })
    .strict(),
  z
    .object({
      name: z.literal("replace-all"),
      find: z.string().min(1),
      value: z.string(),
      caseSensitive: z.boolean().default(false),
      wholeWord: z.boolean().optional(),
    })
    .strict(),
]);
/** A group is applied and persisted as one undoable edit. Nested groups are unnecessary. */
export const presentationCommand = z.discriminatedUnion("name", [
  ...singlePresentationCommand.options,
  z
    .object({ name: z.literal("batch"), commands: z.array(singlePresentationCommand).min(1) })
    .strict(),
]);
export type PresentationCommand = z.infer<typeof presentationCommand>;

/** The same validated semantic commands serve a local editor, hosted service, and CLI. */
export function applyPresentationCommand(
  artifact: PresentationArtifact,
  input: PresentationCommand,
): PresentationArtifact {
  if (artifact.nativeCommand) return artifact.nativeCommand(input);
  const command = presentationCommand.parse(input);
  switch (command.name) {
    case 'edit-chart': return editPresentationChart(artifact, command.slideId, command.objectKey, command.content);
    case 'insert-chart': return insertPresentationChart(artifact, command.slideId, command.bounds, command.content);
    case "batch":
      return command.commands.reduce(applyPresentationCommand, artifact);
    case "format-table":
      return formatPresentationTable(artifact, command);
    case "edit-table":
      return editPresentationTable(artifact, command);
    case "paste-object":
      return pastePresentationObject(
        artifact,
        command.slideId,
        openPresentationArtifact(
          decodeSlideBytes(command.source),
          artifact.options,
        ),
        command.sourceSlideId,
        command.objectKey,
        command.samePresentation ? "local" : "paste",
      );
    case "layout":
      return applyPresentationLayout(artifact, command.slideId, command.layout);
    case "insert-slide":
      return insertSlide(artifact, command.index, command.sourceId, command.layoutSourceId);
    case "delete-slide":
      return deleteSlide(artifact, command.slideId);
    case "set-notes":
      return setSlideNotes(artifact, command.slideId, command.notes);
    case 'add-animation':
    case 'update-animation':
    case 'remove-animation':
    case 'move-animation':
      return authorSlideAnimation(artifact, command);
    case "set-transition":
      return setSlideTransition(artifact, command.slideId, command.transition);
    case "set-slide-hidden":
      return setSlideVisibility(artifact, command.slideId, "show", command.hidden);
    case "set-master-objects-hidden":
      return setSlideVisibility(artifact, command.slideId, "showMasterSp", command.hidden);
    case "move-slide":
      return moveSlide(artifact, command.slideId, command.index);
    case "background":
      return setSlideBackground(artifact, command.slideId, { kind: "solid", color: command.color });
    case "set-background":
      return command.scope === "presentation"
        ? setPresentationBackground(artifact, command.fill)
        : setSlideBackground(artifact, command.slideId, command.fill);
    case "insert-object":
      return insertObject(artifact, command.slideId, command.bounds, command.object);
    case "insert-ink":
      return insertPresentationInk(artifact, command);
    case 'set-link':
    case 'rename-object':
    case 'set-alt-text':
    case 'replace-picture':
      return authorMetadata(artifact, command);
    case "delete-object":
      return deleteObject(artifact, command.slideId, command.objectKey);
    case "duplicate-object":
      return duplicateObject(artifact, command.slideId, command.objectKey);
    case "arrange":
      return arrangeObject(artifact, command.slideId, command.objectKey, command.action);
    case "update-object":
      return artifact.updateObject(command);
    case "edit-text":
      return artifact.editText(command);
    case "format-text":
      return artifact.formatText(command);
    case "set-equation":
      return artifact.setEquation(command);
    case "style-shape":
      return artifact.styleShape(command);
    case "paragraph":
      return paragraphFormat(artifact, command);
    case "replace-all": {
      let result = artifact;
      const matches = findPresentationMatches(artifact.document, command.find, {
        matchCase: command.caseSensitive,
        wholeWord: command.wholeWord ?? false,
      });
      for (const { editable, ...target } of matches.reverse())
        if (editable) result = result.editText({ ...target, value: command.value });
      return result;
    }
  }
}
