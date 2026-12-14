export const layoutNames = [
  "blank", "title", "title-content", "two-content",
  "title-only", "stacked-content", "content-and-two", "four-content",
] as const;
export type PresentationLayout = typeof layoutNames[number];
export const layoutTypes: Record<PresentationLayout, string> = { blank: "blank", title: "title", "title-content": "obj", "two-content": "twoObj",
    "title-only": "titleOnly", "stacked-content": "objOverObj",
    "content-and-two": "objAndTwoObj", "four-content": "fourObj" };
export type Role = "ctrTitle" | "subTitle" | "title" | "body";
export interface Slot {
  role: Role;
  index?: number;
  /** Bounds as fractions of the slide size. */
  x: number;
  y: number;
  width: number;
  height: number;
}

// Placement and type sizes follow the layouts of PowerPoint's default Office Theme.
const title = { role: "title", x: 0.0688, y: 0.0532, width: 0.8625, height: 0.1933 } as const;
export const LAYOUTS: Record<PresentationLayout, readonly Slot[]> = {
  blank: [],
  "title-only": [title],
  "stacked-content": [
    title,
    { role: "body", index: 1, x: 0.0688, y: 0.2662, width: 0.8625, height: 0.305 },
    { role: "body", index: 2, x: 0.0688, y: 0.5957, width: 0.8625, height: 0.305 },
  ],
  "content-and-two": [
    title,
    { role: "body", index: 1, x: 0.0688, y: 0.2662, width: 0.425, height: 0.6345 },
    { role: "body", index: 2, x: 0.5063, y: 0.2662, width: 0.425, height: 0.305 },
    { role: "body", index: 3, x: 0.5063, y: 0.5957, width: 0.425, height: 0.305 },
  ],
  "four-content": [
    title,
    { role: "body", index: 1, x: 0.0688, y: 0.2662, width: 0.425, height: 0.305 },
    { role: "body", index: 2, x: 0.5063, y: 0.2662, width: 0.425, height: 0.305 },
    { role: "body", index: 3, x: 0.0688, y: 0.5957, width: 0.425, height: 0.305 },
    { role: "body", index: 4, x: 0.5063, y: 0.5957, width: 0.425, height: 0.305 },
  ],
  title: [
    { role: "ctrTitle", x: 0.125, y: 0.1637, width: 0.75, height: 0.3481 },
    { role: "subTitle", index: 1, x: 0.125, y: 0.5252, width: 0.75, height: 0.2414 },
  ],
  "title-content": [
    title,
    { role: "body", index: 1, x: 0.0688, y: 0.2662, width: 0.8625, height: 0.6345 },
  ],
  "two-content": [
    title,
    { role: "body", index: 1, x: 0.0688, y: 0.2662, width: 0.425, height: 0.6345 },
    { role: "body", index: 2, x: 0.5063, y: 0.2662, width: 0.425, height: 0.6345 },
  ],
};
