/**
 * Opzioni comuni degli Stack delle schede: titoli grandi su iOS, colori del
 * tema, sfondo caldo sotto il contenuto.
 */
import type { ComponentProps } from "react";
import type { Stack } from "expo-router";
import { usePalette } from "@/lib/theme";

type StackOptions = NonNullable<ComponentProps<typeof Stack>["screenOptions"]>;

export function useStackOptions(): StackOptions {
  const palette = usePalette();
  return {
    headerLargeTitleEnabled: true,
    headerTransparent: false,
    headerShadowVisible: false,
    headerLargeTitleShadowVisible: false,
    headerStyle: { backgroundColor: palette.surface },
    headerTintColor: palette.accent,
    headerTitleStyle: { color: palette.ink },
    headerLargeTitleStyle: { color: palette.ink },
    contentStyle: { backgroundColor: palette.surface },
    headerBackButtonDisplayMode: "minimal",
  };
}
