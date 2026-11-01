// Design tokens for Project SELF. Dark botanical theme (from /app/design_guidelines.json).
// A plain key is a background; its `on` partner is the text/icon color on top of it.
// Build sheets with makeStyles so colors follow the active scheme.

import { useMemo } from "react";
import { Appearance, StyleSheet, useColorScheme } from "react-native";

export type ColorScheme = "light" | "dark";

const dark = {
  surface: "#101713",
  onSurface: "#EDF3E9",
  surfaceSecondary: "#1A261F",
  onSurfaceSecondary: "#EDF3E9",
  surfaceTertiary: "#25362C",
  onSurfaceTertiary: "#EDF3E9",
  surfaceInverse: "#EDF3E9",
  onSurfaceInverse: "#101713",
  muted: "#889F90",

  brand: "#A8D36B",
  onBrand: "#101713",
  brandPrimary: "#A8D36B",
  onBrandPrimary: "#101713",
  brandSecondary: "#C4E88F",
  onBrandSecondary: "#101713",
  brandTertiary: "#F0A77F",
  onBrandTertiary: "#101713",

  success: "#A8D36B",
  onSuccess: "#101713",
  warning: "#F0A77F",
  onWarning: "#101713",
  error: "#E57373",
  onError: "#101713",
  info: "#C4E88F",
  onInfo: "#101713",

  border: "#2A3B31",
  borderStrong: "#A8D36B",
  divider: "#2A3B31",

  // Extras
  brandPrimarySoft: "rgba(168,211,107,0.14)",
  brandTertiarySoft: "rgba(240,167,127,0.14)",
  scrimStart: "rgba(16,23,19,0)",
  scrimEnd: "rgba(16,23,19,0.96)",
  glass: "rgba(26,38,31,0.86)",
  backdrop: "rgba(0,0,0,0.6)",
};

export type ThemeColors = typeof dark;

export const defaultScheme = "dark" satisfies ColorScheme;

// Single dark identity: both schemes resolve to the dark palette.
export const themes: { light: ThemeColors; dark?: ThemeColors } = { light: dark, dark };

export function setColorScheme(scheme: ColorScheme | null) {
  Appearance.setColorScheme?.(scheme ?? "unspecified");
}

setColorScheme?.("dark");

export const spacing = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32, xxxl: 48 };
export const radius = { sm: 6, md: 12, lg: 20, pill: 999 };
export const font = { sm: 12, base: 14, lg: 16, xl: 20, xxl: 24, display: 34, mega: 56 };

export function useTheme(): { scheme: ColorScheme; colors: ThemeColors } {
  const system = useColorScheme();
  const scheme: ColorScheme = (system === "light" || system === "dark") && themes[system] ? system : defaultScheme;
  return { scheme, colors: themes[scheme] ?? dark };
}

export function makeStyles<T extends StyleSheet.NamedStyles<T> | StyleSheet.NamedStyles<any>>(
  factory: (colors: ThemeColors) => T & StyleSheet.NamedStyles<any>,
): () => T {
  return function useStyles(): T {
    const { colors } = useTheme();
    return useMemo(() => StyleSheet.create(factory(colors)), [colors]);
  };
}
