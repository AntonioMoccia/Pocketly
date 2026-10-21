/**
 * Richiesta dell'app senza sessione: si ricorda la richiesta in un cookie e
 * si passa dal login. Dopo l'accesso (password, secondo fattore o passkey)
 * `/after-login` riporta alla pagina di consenso.
 */
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { publicUrl } from "@/lib/api";
import { CONNECT_COOKIE, connectPath, parseConnectRequest } from "@/lib/app-connect";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const connect = parseConnectRequest({
    challenge: params.get("challenge"),
    redirect: params.get("redirect"),
    device: params.get("device"),
  });
  if (connect) {
    const store = await cookies();
    store.set(CONNECT_COOKIE, connectPath(connect), {
      httpOnly: true,
      sameSite: "lax",
      secure: publicUrl().startsWith("https://"),
      path: "/",
      maxAge: 10 * 60,
    });
  }
  redirect("/login");
}
