/**
 * Client dell'API di Pocketly per l'app.
 *
 * Il sito passa il cookie di sessione; l'app usa il token rilasciato da
 * `POST /auth/token` e lo manda come `Authorization: Bearer`. Indirizzo del
 * server e token stanno nel portachiavi del telefono (SecureStore), mai in
 * chiaro su disco: Pocketly e self-hosted, quindi l'indirizzo lo sceglie chi
 * accede.
 */
import * as SecureStore from "expo-secure-store";

const SERVER_KEY = "pocketly.server";
const TOKEN_KEY = "pocketly.token";

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    readonly body: {
      code: string;
      fieldErrors?: Record<string, string>;
      reason?: string;
      detail?: Record<string, unknown>;
    },
  ) {
    super(`API ${status}: ${code}`);
    this.name = "ApiError";
  }
}

type Query = Record<string, string | number | boolean | null | undefined>;

let server: string | null = null;
let token: string | null = null;
let onUnauthorized: (() => void) | null = null;

/** Normalizza quello che scrive l'utente: schema, niente barra finale. */
export function normalizeServer(input: string): string {
  const trimmed = input.trim().replace(/\/+$/, "");
  return /^https?:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`;
}

export async function loadCredentials(): Promise<{ server: string | null; token: string | null }> {
  server = await SecureStore.getItemAsync(SERVER_KEY);
  token = await SecureStore.getItemAsync(TOKEN_KEY);
  return { server, token };
}

export async function saveServer(value: string): Promise<void> {
  server = value;
  await SecureStore.setItemAsync(SERVER_KEY, value);
}

export async function saveToken(value: string | null): Promise<void> {
  token = value;
  if (value) await SecureStore.setItemAsync(TOKEN_KEY, value);
  else await SecureStore.deleteItemAsync(TOKEN_KEY);
}

export function currentServer(): string | null {
  return server;
}

/** Chiamato quando l'API rifiuta il token: la sessione e scaduta o revocata. */
export function setUnauthorizedHandler(handler: (() => void) | null): void {
  onUnauthorized = handler;
}

function withQuery(path: string, query?: Query): string {
  if (!query) return path;
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === null) continue;
    params.set(key, String(value));
  }
  const text = params.toString();
  return text ? `${path}?${text}` : path;
}

async function request<T>(method: string, path: string, body?: unknown, query?: Query): Promise<T> {
  if (!server) throw new ApiError(0, "noServer", { code: "noServer" });
  const headers: Record<string, string> = { accept: "application/json" };
  if (token) headers.authorization = `Bearer ${token}`;
  const isForm = typeof FormData !== "undefined" && body instanceof FormData;
  if (body !== undefined && !isForm) headers["content-type"] = "application/json";

  let response: Response;
  try {
    response = await fetch(`${server}/api/v1${withQuery(path, query)}`, {
      method,
      headers,
      body: body === undefined ? undefined : isForm ? (body as FormData) : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, "network", { code: "network" });
  }

  if (response.status === 204) return undefined as T;
  const text = await response.text();
  const data = text ? (JSON.parse(text) as unknown) : undefined;
  if (!response.ok) {
    const errorBody =
      data && typeof data === "object" && "code" in data
        ? (data as ApiError["body"])
        : { code: response.status === 404 ? "notFound" : "serverError" };
    if (response.status === 401 && token) onUnauthorized?.();
    throw new ApiError(response.status, errorBody.code, errorBody);
  }
  return data as T;
}

export const api = {
  get: <T>(path: string, query?: Query) => request<T>("GET", path, undefined, query),
  post: <T>(path: string, body?: unknown) => request<T>("POST", path, body ?? {}),
  put: <T>(path: string, body?: unknown) => request<T>("PUT", path, body ?? {}),
  delete: <T>(path: string) => request<T>("DELETE", path),
};

export function isNotFound(error: unknown): boolean {
  return error instanceof ApiError && error.status === 404;
}
