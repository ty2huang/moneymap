// Every icon is drawn on a square of 24, with lines of 1.8 and round ends.
export type Shape =
  | readonly ["path", { d: string; strokeWidth?: number }]
  | readonly ["circle", { cx: number; cy: number; r: number; fill?: string; stroke?: string }]
  | readonly ["rect", { x: number; y: number; width: number; height: number; rx?: number }];

const ICONS = {
  grid: [
    ["rect", { x: 3, y: 3, width: 7.5, height: 9, rx: 1.5 }],
    ["rect", { x: 13.5, y: 3, width: 7.5, height: 5, rx: 1.5 }],
    ["rect", { x: 13.5, y: 11, width: 7.5, height: 10, rx: 1.5 }],
    ["rect", { x: 3, y: 15, width: 7.5, height: 6, rx: 1.5 }],
  ],
  wallet: [
    [
      "path",
      {
        d: "M19 7V5.5A1.5 1.5 0 0 0 17.5 4H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-9a2 2 0 0 0-2-2H5",
      },
    ],
    ["circle", { cx: 16.5, cy: 13.5, r: 1.2, fill: "currentColor", stroke: "none" }],
  ],
  home: [
    ["path", { d: "M3.5 10.5 12 3.5l8.5 7" }],
    ["path", { d: "M5.5 9v11.5h13V9" }],
    ["path", { d: "M10 20.5v-6h4v6" }],
  ],
  users: [
    ["circle", { cx: 9, cy: 8, r: 3.5 }],
    ["path", { d: "M2.5 20a6.5 6.5 0 0 1 13 0" }],
    ["path", { d: "M16 4.6a3.5 3.5 0 0 1 0 6.8" }],
    ["path", { d: "M18 14.2a6.5 6.5 0 0 1 3.5 5.8" }],
  ],
  userPlus: [
    ["circle", { cx: 9, cy: 8, r: 3.5 }],
    ["path", { d: "M2.5 20a6.5 6.5 0 0 1 13 0" }],
    ["path", { d: "M19 8v6" }],
    ["path", { d: "M16 11h6" }],
  ],
  landmark: [
    ["path", { d: "M3 21h18" }],
    ["path", { d: "M5 21v-9.5" }],
    ["path", { d: "M19 21v-9.5" }],
    ["path", { d: "M9.7 21v-9.5" }],
    ["path", { d: "M14.3 21v-9.5" }],
    ["path", { d: "M2.5 9 12 3.5 21.5 9z" }],
  ],
  card: [
    ["rect", { x: 2.5, y: 5, width: 19, height: 14, rx: 2.2 }],
    ["path", { d: "M2.5 10h19" }],
    ["path", { d: "M6 15h4" }],
  ],
  percent: [
    ["path", { d: "M19 5 5 19" }],
    ["circle", { cx: 6.5, cy: 6.5, r: 2.5 }],
    ["circle", { cx: 17.5, cy: 17.5, r: 2.5 }],
  ],
  trending: [
    ["path", { d: "m3 17 6-6 4 4 8-8" }],
    ["path", { d: "M15 7h6v6" }],
  ],
  car: [
    ["path", { d: "M5 17H3.5v-4.5L5.6 7.4A2 2 0 0 1 7.4 6h9.2a2 2 0 0 1 1.8 1.4l2.1 5.1V17H19" }],
    ["path", { d: "M3.5 12.5h17" }],
    ["circle", { cx: 7.5, cy: 17, r: 2 }],
    ["circle", { cx: 16.5, cy: 17, r: 2 }],
    ["path", { d: "M9.5 17h5" }],
  ],
  gem: [
    ["path", { d: "M6 3.5h12l3.5 5.5L12 20.5 2.5 9z" }],
    ["path", { d: "M2.5 9h19" }],
    ["path", { d: "m12 20.5-3.5-11.5L12 3.5l3.5 5.5z" }],
  ],
  briefcase: [
    ["rect", { x: 3, y: 7, width: 18, height: 13, rx: 2 }],
    ["path", { d: "M8.5 7V5.5a2 2 0 0 1 2-2h3a2 2 0 0 1 2 2V7" }],
    ["path", { d: "M3 12.5h18" }],
  ],
  package: [
    ["path", { d: "M21 8 12 3 3 8v8l9 5 9-5z" }],
    ["path", { d: "m3 8 9 5 9-5" }],
    ["path", { d: "M12 13v8" }],
  ],
  plus: [["path", { d: "M12 5v14M5 12h14" }]],
  transfer: [
    ["path", { d: "M4 8h15" }],
    ["path", { d: "m15 4 4 4-4 4" }],
    ["path", { d: "M20 16H5" }],
    ["path", { d: "m9 12-4 4 4 4" }],
  ],
  more: [
    ["circle", { cx: 5, cy: 12, r: 1.4, fill: "currentColor", stroke: "none" }],
    ["circle", { cx: 12, cy: 12, r: 1.4, fill: "currentColor", stroke: "none" }],
    ["circle", { cx: 19, cy: 12, r: 1.4, fill: "currentColor", stroke: "none" }],
  ],
  chevronDown: [["path", { d: "m6 9 6 6 6-6" }]],
  chevronRight: [["path", { d: "m9 6 6 6-6 6" }]],
  chevronLeft: [["path", { d: "m15 6-6 6 6 6" }]],
  selector: [
    ["path", { d: "m7 15 5 5 5-5" }],
    ["path", { d: "m7 9 5-5 5 5" }],
  ],
  logout: [
    ["path", { d: "M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" }],
    ["path", { d: "m16 17 5-5-5-5" }],
    ["path", { d: "M21 12H9" }],
  ],
  filter: [["path", { d: "M4 5h16l-6.2 7.4V19l-3.6-2v-4.6z" }]],
  search: [
    ["circle", { cx: 11, cy: 11, r: 7 }],
    ["path", { d: "m20 20-3.5-3.5" }],
  ],
  check: [["path", { d: "M20 6 9 17l-5-5" }]],
  x: [["path", { d: "M18 6 6 18M6 6l12 12" }]],
  copy: [
    ["rect", { x: 9, y: 9, width: 12, height: 12, rx: 2 }],
    ["path", { d: "M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1" }],
  ],
  refresh: [
    ["path", { d: "M20.5 12a8.5 8.5 0 0 1-14.8 5.7L3.5 15.5" }],
    ["path", { d: "M3.5 12a8.5 8.5 0 0 1 14.8-5.7l2.2 2.2" }],
    ["path", { d: "M20.5 3.5v5h-5" }],
    ["path", { d: "M3.5 20.5v-5h5" }],
  ],
  mail: [
    ["rect", { x: 3, y: 5, width: 18, height: 14, rx: 2 }],
    ["path", { d: "m3.5 7 8.5 6 8.5-6" }],
  ],
  pencil: [
    ["path", { d: "M16.5 3.5a2.1 2.1 0 0 1 3 3L7.5 18.5 3 20l1.5-4.5z" }],
    ["path", { d: "m14.5 5.5 3 3" }],
  ],
  trash: [
    ["path", { d: "M3.5 6h17" }],
    ["path", { d: "M8.5 6V4h7v2" }],
    ["path", { d: "m18.5 6-.9 14h-11.2L5.5 6" }],
    ["path", { d: "M10 10.5v6M14 10.5v6" }],
  ],
  power: [
    ["path", { d: "M12 2.5V12" }],
    ["path", { d: "M18.4 6.6a9 9 0 1 1-12.8 0" }],
  ],
  rotate: [
    ["path", { d: "M3.5 12a8.5 8.5 0 1 0 2.8-6.3L3.5 8.5" }],
    ["path", { d: "M3.5 3.5v5h5" }],
  ],
  list: [
    ["path", { d: "M8.5 6h12M8.5 12h12M8.5 18h12" }],
    ["circle", { cx: 4, cy: 6, r: 1, fill: "currentColor" }],
    ["circle", { cx: 4, cy: 12, r: 1, fill: "currentColor" }],
    ["circle", { cx: 4, cy: 18, r: 1, fill: "currentColor" }],
  ],
  pills: [
    ["rect", { x: 3, y: 5, width: 10, height: 6, rx: 3 }],
    ["rect", { x: 16, y: 5, width: 5, height: 6, rx: 2.5 }],
    ["rect", { x: 3, y: 14, width: 5, height: 6, rx: 2.5 }],
    ["rect", { x: 11, y: 14, width: 10, height: 6, rx: 3 }],
  ],
  tag: [
    ["path", { d: "M20.6 13.4 13.4 20.6a2 2 0 0 1-2.8 0L3 13V3h10l7.6 7.6a2 2 0 0 1 0 2.8z" }],
    ["circle", { cx: 7.5, cy: 7.5, r: 1.4, fill: "currentColor" }],
  ],
  bars: [
    ["path", { d: "M3 3v18h18" }],
    ["path", { d: "M8 17v-5" }],
    ["path", { d: "M12.5 17V8" }],
    ["path", { d: "M17 17v-8" }],
  ],
  lineChart: [
    ["path", { d: "M3 3v18h18" }],
    ["path", { d: "m7 15 4-4 3 3 6-6" }],
  ],
  link: [
    ["path", { d: "M10 13.5a4.5 4.5 0 0 0 6.8.5l3-3a4.5 4.5 0 0 0-6.4-6.4l-1.6 1.6" }],
    ["path", { d: "M14 10.5a4.5 4.5 0 0 0-6.8-.5l-3 3a4.5 4.5 0 0 0 6.4 6.4l1.6-1.6" }],
  ],
  alert: [
    [
      "path",
      { d: "M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" },
    ],
    ["path", { d: "M12 9v4" }],
    ["path", { d: "M12 17h.01" }],
  ],
  info: [
    ["circle", { cx: 12, cy: 12, r: 9 }],
    ["path", { d: "M12 16v-4.5" }],
    ["path", { d: "M12 8h.01" }],
  ],
  help: [
    ["circle", { cx: 12, cy: 12, r: 9 }],
    ["path", { d: "M9.6 9.3a2.5 2.5 0 0 1 4.8.9c0 1.7-2.4 2.2-2.4 3.6" }],
    ["path", { d: "M12 17h.01" }],
  ],
  history: [
    ["path", { d: "M3.5 12a8.5 8.5 0 1 0 2.8-6.3L3.5 8.5" }],
    ["path", { d: "M3.5 3.5v5h5" }],
    ["path", { d: "M12 7.5V12l3 2" }],
  ],
  clock: [
    ["circle", { cx: 12, cy: 12, r: 9 }],
    ["path", { d: "M12 7v5l3 2" }],
  ],
  key: [
    ["circle", { cx: 7.5, cy: 15.5, r: 4.5 }],
    ["path", { d: "m10.7 12.3 9.8-9.8" }],
    ["path", { d: "m16.5 6.5 3 3" }],
    ["path", { d: "m19 4 2 2" }],
  ],
  eye: [
    ["path", { d: "M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" }],
    ["circle", { cx: 12, cy: 12, r: 3 }],
  ],
  eyeOff: [
    [
      "path",
      {
        d: "M9.9 5.2A9.8 9.8 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-2.7 3.6M6.4 6.5C3.5 8.5 2 12 2 12s3.5 7 10 7a9.6 9.6 0 0 0 5.2-1.5",
      },
    ],
    ["path", { d: "M9.9 9.9a3 3 0 0 0 4.2 4.2" }],
    ["path", { d: "m3 3 18 18" }],
  ],
  grip: [
    [
      "path",
      { d: "M9 5.5h.01M15 5.5h.01M9 12h.01M15 12h.01M9 18.5h.01M15 18.5h.01", strokeWidth: 2.8 },
    ],
  ],
  menu: [["path", { d: "M4 6h16M4 12h16M4 18h16" }]],
  arrowUp: [
    ["path", { d: "M12 19V5" }],
    ["path", { d: "m5 12 7-7 7 7" }],
  ],
  arrowDown: [
    ["path", { d: "M12 5v14" }],
    ["path", { d: "m19 12-7 7-7-7" }],
  ],
  download: [
    ["path", { d: "M12 4v11" }],
    ["path", { d: "m7.5 10.5 4.5 4.5 4.5-4.5" }],
    ["path", { d: "M4.5 19.5h15" }],
  ],
  arrowLeft: [
    ["path", { d: "M19 12H5" }],
    ["path", { d: "m11 6-6 6 6 6" }],
  ],
  arrowRight: [
    ["path", { d: "M5 12h14" }],
    ["path", { d: "m13 6 6 6-6 6" }],
  ],
  sold: [
    ["circle", { cx: 12, cy: 12, r: 9 }],
    ["path", { d: "m8 12 3 3 5-6" }],
  ],
  sliders: [
    ["path", { d: "M4 7h9M19 7h1M4 17h1M11 17h9" }],
    ["circle", { cx: 16, cy: 7, r: 2.6 }],
    ["circle", { cx: 8, cy: 17, r: 2.6 }],
  ],
  gauge: [
    ["path", { d: "M2.5 17.5a9.5 9.5 0 0 1 19 0" }],
    ["path", { d: "m12 17.5 4.5-5" }],
    ["circle", { cx: 12, cy: 17.5, r: 1.4, fill: "currentColor", stroke: "none" }],
  ],
  folder: [
    [
      "path",
      {
        d: "M3.5 6.5a2 2 0 0 1 2-2h4l2.2 2.5h6.8a2 2 0 0 1 2 2v8.5a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z",
      },
    ],
  ],
  drive: [
    ["rect", { x: 3, y: 13, width: 18, height: 7, rx: 2 }],
    ["path", { d: "M4 13.5 6.4 5.6a2 2 0 0 1 1.9-1.4h7.4a2 2 0 0 1 1.9 1.4L20 13.5" }],
    ["path", { d: "M7 16.5h.01M10.5 16.5h.01", strokeWidth: 2.6 }],
  ],
  server: [
    ["rect", { x: 3, y: 3.5, width: 18, height: 7.5, rx: 1.8 }],
    ["rect", { x: 3, y: 13, width: 18, height: 7.5, rx: 1.8 }],
    ["path", { d: "M7 7.25h.01M7 16.75h.01", strokeWidth: 2.6 }],
  ],
  shield: [["path", { d: "M12 21.5s8-3.8 8-10V5.2L12 2.5 4 5.2v6.3c0 6.2 8 10 8 10z" }]],
  bolt: [["path", { d: "M13 2.5 4.5 13.5H12l-1 8 8.5-11H12z" }]],
  utensils: [
    ["path", { d: "M7 3v18" }],
    ["path", { d: "M4 3v5a3 3 0 0 0 6 0V3" }],
    ["path", { d: "M17.5 21V3c-2.3 1.2-3.5 4-3.5 7.5V14h3.5" }],
  ],
  heart: [
    [
      "path",
      {
        d: "M12 20.5S3.5 15.6 3.5 9.4A4.8 4.8 0 0 1 12 6.4a4.8 4.8 0 0 1 8.5 3c0 6.2-8.5 11.1-8.5 11.1z",
      },
    ],
  ],
  smile: [
    ["circle", { cx: 12, cy: 12, r: 9 }],
    ["path", { d: "M8.3 14.2a4.4 4.4 0 0 0 7.4 0" }],
    ["path", { d: "M9 9.5h.01M15 9.5h.01" }],
  ],
  bag: [
    ["path", { d: "M5.5 8h13l1 12.5h-15z" }],
    ["path", { d: "M8.5 11V7a3.5 3.5 0 0 1 7 0v4" }],
  ],
  scissors: [
    ["circle", { cx: 6, cy: 6.5, r: 2.8 }],
    ["circle", { cx: 6, cy: 17.5, r: 2.8 }],
    ["path", { d: "M8.3 8.2 20 17.5M8.3 15.8 20 6.5" }],
  ],
  ticket: [
    ["path", { d: "M3 9V6h18v3a3 3 0 0 0 0 6v3H3v-3a3 3 0 0 0 0-6z" }],
    ["path", { d: "M14 6v2M14 11v2M14 16v2" }],
  ],
  plane: [
    ["path", { d: "M21 3 3 10.5l7 3.5 3.5 7z" }],
    ["path", { d: "M21 3 10 14" }],
  ],
  book: [
    [
      "path",
      {
        d: "M12 6.5c-1.6-1.4-4.5-2-9-2v13.5c4.5 0 7.4.6 9 2 1.6-1.4 4.5-2 9-2V4.5c-4.5 0-7.4.6-9 2z",
      },
    ],
    ["path", { d: "M12 6.5V20" }],
  ],
  gift: [
    ["rect", { x: 3.5, y: 8, width: 17, height: 4.5, rx: 1 }],
    ["path", { d: "M5 12.5v8h14v-8M12 8v12.5" }],
    [
      "path",
      { d: "M12 8C9 8 7 7 7 5.2 7 3 10.5 2.5 12 8zM12 8c3 0 5-1 5-2.8C17 3 13.5 2.5 12 8z" },
    ],
  ],
  receipt: [
    ["path", { d: "M5 3v18l2.3-1.5 2.4 1.5 2.3-1.5 2.3 1.5 2.4-1.5L19 21V3z" }],
    ["path", { d: "M9 8h6M9 12h6" }],
  ],
  laptop: [
    ["rect", { x: 4.5, y: 5, width: 15, height: 10.5, rx: 1.5 }],
    ["path", { d: "M2.5 19.5h19" }],
  ],
  paw: [
    ["circle", { cx: 5.5, cy: 11.5, r: 1.7 }],
    ["circle", { cx: 9.3, cy: 6.5, r: 1.7 }],
    ["circle", { cx: 14.7, cy: 6.5, r: 1.7 }],
    ["circle", { cx: 18.5, cy: 11.5, r: 1.7 }],
    [
      "path",
      {
        d: "M12 12c-2.5 0-4.7 2.8-4.7 5 0 1.6 1.2 2.5 2.5 2.5.9 0 1.4-.4 2.2-.4s1.3.4 2.2.4c1.3 0 2.5-.9 2.5-2.5 0-2.2-2.2-5-4.7-5z",
      },
    ],
  ],
  wrench: [
    [
      "path",
      {
        d: "M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.8-3.8a6 6 0 0 1-8 8l-6.9 6.9a2.1 2.1 0 0 1-3-3l6.9-6.9a6 6 0 0 1 8-8z",
      },
    ],
  ],
  music: [
    ["circle", { cx: 6, cy: 18, r: 2.8 }],
    ["circle", { cx: 17.5, cy: 16, r: 2.8 }],
    ["path", { d: "M8.8 18V5.5l11.5-2.3V16" }],
  ],
  leaf: [
    ["path", { d: "M20 4C10 4 5 9 5 14.5c0 3 2 4.5 5 4.5 6.5 0 10-5 10-15z" }],
    ["path", { d: "M3.5 21c1.5-4.5 4.5-7.5 9-9.5" }],
  ],
  fold: [
    ["path", { d: "m7 4 5 5 5-5" }],
    ["path", { d: "m7 20 5-5 5 5" }],
  ],
  unfold: [
    ["path", { d: "m7 9 5-5 5 5" }],
    ["path", { d: "m7 15 5 5 5-5" }],
  ],
  calendar: [
    ["rect", { x: 3.5, y: 5, width: 17, height: 15.5, rx: 2 }],
    ["path", { d: "M3.5 10h17M8 3v4M16 3v4" }],
  ],
  undo: [
    ["path", { d: "M9 14 4 9l5-5" }],
    ["path", { d: "M4 9h10.5a5.5 5.5 0 0 1 0 11H11" }],
  ],
  redo: [
    ["path", { d: "m15 14 5-5-5-5" }],
    ["path", { d: "M20 9H9.5a5.5 5.5 0 0 0 0 11H13" }],
  ],
  wifi: [
    ["path", { d: "M2.5 9a14 14 0 0 1 19 0" }],
    ["path", { d: "M5.8 12.7a9.2 9.2 0 0 1 12.4 0" }],
    ["path", { d: "M9 16.3a4.5 4.5 0 0 1 6 0" }],
    ["path", { d: "M12 20h.01" }],
  ],
  globe: [
    ["circle", { cx: 12, cy: 12, r: 9 }],
    ["path", { d: "M3 12h18" }],
    [
      "path",
      { d: "M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9c-2.5-2.6-3.8-5.6-3.8-9S9.5 5.6 12 3z" },
    ],
  ],
  computer: [
    ["rect", { x: 3, y: 4, width: 18, height: 12.5, rx: 2 }],
    ["path", { d: "M8.5 20.5h7M12 16.5v4" }],
  ],
  phone: [
    ["rect", { x: 6.5, y: 2.5, width: 11, height: 19, rx: 2.5 }],
    ["path", { d: "M10.5 18.5h3" }],
  ],
  external: [
    ["path", { d: "M14 4h6v6" }],
    ["path", { d: "m20 4-9 9" }],
    ["path", { d: "M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" }],
  ],
  sparkle: [
    [
      "path",
      {
        d: "M12 3v4M12 17v4M3 12h4M17 12h4M5.6 5.6l2.8 2.8M15.6 15.6l2.8 2.8M5.6 18.4l2.8-2.8M15.6 8.4l2.8-2.8",
      },
    ],
  ],
} satisfies Record<string, readonly Shape[]>;

export type IconName = keyof typeof ICONS;

export const shapesOf = (name: IconName): readonly Shape[] => ICONS[name];

// Icon names come from records, and a newer app may have saved one that this one doesn't have.
export const iconNamed = (name: string): IconName =>
  Object.hasOwn(ICONS, name) ? (name as IconName) : "tag";
