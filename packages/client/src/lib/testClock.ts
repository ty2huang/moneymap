import { timestampFromDate } from "@bufbuild/protobuf/wkt";
import type { Clock } from "./dates";

const span = (since: string, hours: number) => ({
  since: timestampFromDate(new Date(since)),
  utcOffsetSeconds: hours * 3600,
});

export const TORONTO: Clock = [
  span("2025-11-02T06:00:00Z", -5),
  span("2026-03-08T07:00:00Z", -4),
  span("2026-11-01T06:00:00Z", -5),
];
