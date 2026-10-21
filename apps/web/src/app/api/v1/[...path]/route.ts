/**
 * Inoltro dell'API per l'app mobile: cosi l'app usa un solo indirizzo, quello
 * del sito, anche dietro https o un tunnel che espone solo il sito.
 *
 * Solo per chi si autentica col token (`Authorization: Bearer`): il cookie
 * del browser non passa. Una pagina estranea aperta nel browser non puo
 * quindi usare la sessione del sito attraverso questo percorso.
 */
import { apiUrl } from "@/lib/api";

export const dynamic = "force-dynamic";

async function forward(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const target = `${apiUrl()}${url.pathname}${url.search}`;
  const headers = new Headers(request.headers);
  headers.delete("host");
  headers.delete("content-length");
  headers.delete("cookie");

  const response = await fetch(target, {
    method: request.method,
    headers,
    body:
      request.method === "GET" || request.method === "HEAD"
        ? undefined
        : await request.arrayBuffer(),
    redirect: "manual",
    cache: "no-store",
  });

  // `fetch` decomprime il corpo: le intestazioni di codifica non valgono piu.
  const out = new Headers(response.headers);
  out.delete("content-encoding");
  out.delete("content-length");
  out.delete("transfer-encoding");
  out.delete("set-cookie");
  return new Response(response.body, { status: response.status, headers: out });
}

export const GET = forward;
export const POST = forward;
export const PUT = forward;
export const DELETE = forward;
