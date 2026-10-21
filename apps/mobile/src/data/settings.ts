/**
 * Dati delle impostazioni dell'app: le letture che la pagina del sito fa
 * oltre a quelle comuni di `queries.ts` (istanza, ultimi tassi), l'export dei
 * dati in un file e i pochi aiuti condivisi dalle schermate delle impostazioni.
 */
import { useQuery } from "@tanstack/react-query";
import { File, Paths } from "expo-file-system";
import * as Linking from "expo-linking";
import * as Sharing from "expo-sharing";
import * as WebBrowser from "expo-web-browser";
import { today } from "@pocketly/domain/date";
import type { RateMap } from "@pocketly/domain/fx";
import { api, ApiError, loadCredentials } from "@/lib/api";
import { webUrl } from "@/lib/web";

export type Instance = { edition: "self" | "cloud"; signup: "invite" | "open" };

/** Lettura semplice, come `useGet` di `queries.ts`: chiave = percorso e parametri. */
function useGet<T>(path: string | null, query?: Record<string, string | undefined>) {
  return useQuery({
    queryKey: [path, query ?? null],
    queryFn: async () => ((await api.get<T>(path!, query)) ?? null) as T,
    enabled: path !== null,
  });
}

export const useInstance = () => useGet<Instance>("/instance");
export const useLatestRates = () => useGet<{ date: string | null; rates: RateMap }>("/fx/latest");

/**
 * Export dei dati (JSON o CSV) come file vero, con lo stesso nome del
 * download del sito (`pocketly-AAAA-MM-GG.json|csv`). Si scarica nella cache
 * dell'app con lo stesso token del client `api`; il file si condivide poi
 * con il foglio di sistema (salva in File, invia, AirDrop).
 */
export async function downloadExport(format: "json" | "csv"): Promise<File> {
  const { server, token } = await loadCredentials();
  if (!server) throw new ApiError(0, "noServer", { code: "noServer" });
  const target = new File(Paths.cache, `pocketly-${today()}.${format}`);
  try {
    return await File.downloadFileAsync(`${server}/api/v1/export?format=${format}`, target, {
      headers: token ? { authorization: `Bearer ${token}` } : {},
      idempotent: true,
    });
  } catch {
    throw new ApiError(0, "serverError", { code: "serverError" });
  }
}

const EXPORT_TYPES = {
  json: { mimeType: "application/json", UTI: "public.json" },
  csv: { mimeType: "text/csv", UTI: "public.comma-separated-values-text" },
} as const;

/** Scarica l'export e apre il foglio di condivisione con il file. */
export async function shareExport(format: "json" | "csv"): Promise<void> {
  const file = await downloadExport(format);
  await Sharing.shareAsync(file.uri, { ...EXPORT_TYPES[format], dialogTitle: file.name });
}

/** Testo di un file scelto con il selettore: e una copia nella cache dell'app. */
export async function readPickedFile(uri: string): Promise<string> {
  const response = await fetch(uri);
  return response.text();
}

/**
 * Apre una pagina del sito nella sessione di accesso del browser, la stessa
 * del collegamento dell'app: li l'utente e gia entrato. Serve per cio che
 * richiede il browser (passkey, password, secondo fattore).
 */
export async function openWebSection(path: string): Promise<void> {
  await WebBrowser.openAuthSessionAsync(webUrl(path), Linking.createURL("settings"));
}

/**
 * Nome leggibile del client a partire dallo user agent, come sul sito
 * (`apps/web/src/data/sessions.ts`).
 */
export function describeClient(userAgent: string | null): string {
  if (!userAgent) return "—";
  const os = /iPhone|iPad/.test(userAgent)
    ? "iOS"
    : /Android/.test(userAgent)
      ? "Android"
      : /Mac OS X/.test(userAgent)
        ? "macOS"
        : /Windows/.test(userAgent)
          ? "Windows"
          : /Linux/.test(userAgent)
            ? "Linux"
            : null;
  const browser = /Edg\//.test(userAgent)
    ? "Edge"
    : /Firefox\//.test(userAgent)
      ? "Firefox"
      : /Chrome\//.test(userAgent)
        ? "Chrome"
        : /Safari\//.test(userAgent)
          ? "Safari"
          : null;
  if (browser) return os ? `${browser} · ${os}` : browser;
  return userAgent.split(" ")[0]?.slice(0, 60) ?? userAgent.slice(0, 60);
}
