import { StatusBar } from "expo-status-bar";
import { createContext, use } from "react";

// Whether another page is over this one, with a light top. The phone uses the style of whichever was drawn last.
export const IsCovered = createContext(false);

// For pages with a dark top.
export const LightStatusBar = () => !use(IsCovered) && <StatusBar style="light" />;
