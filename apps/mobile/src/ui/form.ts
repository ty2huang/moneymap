import { createContext, type RefObject } from "react";
import {
  AccessibilityInfo,
  type HostInstance,
  Platform,
  type ScrollViewInstance,
} from "react-native";

interface Form {
  // Goes up each time someone submits it.
  attempt: number;
  // The ref of a problem's text.
  reveal: (problem: HostInstance | null) => void;
}

export const FormContext = createContext<Form>({ attempt: 0, reveal: () => {} });

// The label and the box of a field are above its problem.
const FIELD_ABOVE = 100;

// Scrolls to the first problem when some appear, and moves screen readers there.
export function revealer(
  scroll: RefObject<ScrollViewInstance | null>,
  content: RefObject<HostInstance | null>,
): Form["reveal"] {
  let isFound = false;
  return (problem) => {
    if (!problem || isFound) return;
    isFound = true;
    requestAnimationFrame(() => {
      isFound = false;
      if (!content.current) return;
      problem.measureLayout(content.current, (_, y) =>
        scroll.current?.scrollTo({ y: Math.max(0, y - FIELD_ABOVE) }),
      );
      if (Platform.OS !== "web") AccessibilityInfo.sendAccessibilityEvent(problem, "focus");
    });
  };
}
