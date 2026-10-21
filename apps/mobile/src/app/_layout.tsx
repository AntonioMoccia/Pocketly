/**
 * Radice dell'app: dati (React Query), sessione, lingua e tema. Le schermate
 * si aprono solo a chi le puo vedere: login per chi non e entrato, l'app per
 * chi ha un household, un avviso per chi deve ancora configurarlo dal sito.
 */
import { useEffect, useState } from "react";
import { useColorScheme } from "react-native";
import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { SessionProvider, useSession } from "@/lib/session";
import { deviceLocale, I18nProvider } from "@/lib/i18n";
import { usePalette } from "@/lib/theme";

SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: { queries: { staleTime: 30_000, retry: 1 } },
      }),
  );
  return (
    <QueryClientProvider client={client}>
      <SessionProvider>
        <Localized />
      </SessionProvider>
    </QueryClientProvider>
  );
}

function Localized() {
  const { me } = useSession();
  const userLocale = me?.user.locale;
  const locale = userLocale === "en" || userLocale === "it" ? userLocale : deviceLocale();
  return (
    <I18nProvider locale={locale} timeZone={me?.household?.timezone}>
      <Navigator />
    </I18nProvider>
  );
}

function Navigator() {
  const { status, me } = useSession();
  const scheme = useColorScheme();
  const palette = usePalette();
  const base = scheme === "dark" ? DarkTheme : DefaultTheme;

  useEffect(() => {
    if (status !== "loading") void SplashScreen.hideAsync();
  }, [status]);
  if (status === "loading") return null;

  const signedIn = status === "signedIn";
  const hasHousehold = Boolean(me?.household);

  return (
    <ThemeProvider
      value={{
        ...base,
        colors: {
          ...base.colors,
          primary: palette.accent,
          background: palette.surface,
          card: palette.surface,
          text: palette.ink,
          border: palette.border,
        },
      }}
    >
      <StatusBar style="auto" />
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Protected guard={!signedIn}>
          <Stack.Screen name="(auth)" />
        </Stack.Protected>
        <Stack.Protected guard={signedIn && hasHousehold}>
          <Stack.Screen name="(tabs)" />
        </Stack.Protected>
        <Stack.Protected guard={signedIn && !hasHousehold}>
          <Stack.Screen name="setup" />
        </Stack.Protected>
      </Stack>
    </ThemeProvider>
  );
}
