import { Platform } from "react-native";

// For amounts that can be negative. iOS's keyboards for numbers have no minus, and Android doesn't have the one with
// punctuation.
export const SIGNED_KEYBOARD = Platform.OS === "ios" ? "numbers-and-punctuation" : "numeric";
