/**
 * "Consenti": l'API crea il codice monouso per l'utente della sessione e si
 * torna all'app con un redirect del server. Un rimando fatto da JavaScript
 * verso `exp://` o `pocketly://` dopo una chiamata asincrona non e piu un
 * gesto dell'utente e la finestra di accesso di iOS lo ignora; un 303 lo
 * intercetta sempre.
 */
import { api } from "@/lib/api";
import { getSession } from "@/lib/session";
import { appRedirect, connectPath, parseConnectRequest } from "@/lib/app-connect";

export const dynamic = "force-dynamic";

function seeOther(location: string): Response {
  return new Response(null, { status: 303, headers: { location } });
}

export async function POST(request: Request) {
  // Solo dal form della pagina di consenso, non da un altro sito.
  const origin = request.headers.get("origin");
  const host = request.headers.get("host");
  if (origin && host && new URL(origin).host !== host) {
    return new Response(null, { status: 403 });
  }

  const form = await request.formData();
  const connect = parseConnectRequest({
    challenge: form.get("challenge")?.toString(),
    redirect: form.get("redirect")?.toString(),
    device: form.get("device")?.toString(),
  });
  if (!connect) return seeOther("/connect");

  const session = await getSession();
  if (!session?.user) return seeOther(connectPath(connect));

  try {
    const { code } = await api.post<{ code: string }>("/auth/app/authorize", {
      challenge: connect.challenge,
      deviceName: connect.device,
    });
    return seeOther(appRedirect(connect.redirect, { code }));
  } catch {
    return seeOther(`${connectPath(connect)}&failed=1`);
  }
}
