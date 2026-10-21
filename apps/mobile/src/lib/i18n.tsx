/**
 * Testi dell'app: gli stessi file del sito (`apps/web/src/messages`), letti
 * con use-intl, il nucleo di next-intl. Una sola fonte per le due lingue: una
 * frase corretta sul sito si corregge anche qui. Le frasi solo dell'app
 * stanno nel gruppo `mobile`.
 */
import "./intl-polyfill";
import type { ReactNode } from "react";
import { IntlProvider } from "use-intl";
import { getLocales } from "expo-localization";
import it from "../../../web/src/messages/it.json";
import en from "../../../web/src/messages/en.json";

export type Locale = "it" | "en";

const MESSAGES = { it, en } as const;

export function deviceLocale(): Locale {
  return getLocales()[0]?.languageCode === "en" ? "en" : "it";
}

export function I18nProvider({
  locale,
  timeZone,
  children,
}: {
  locale: Locale;
  timeZone?: string;
  children: ReactNode;
}) {
  return (
    <IntlProvider
      locale={locale}
      messages={MESSAGES[locale]}
      timeZone={timeZone ?? "Europe/Rome"}
      // Una chiave mancante non deve far crollare una schermata: si vede la chiave.
      onError={() => undefined}
    >
      {children}
    </IntlProvider>
  );
}
