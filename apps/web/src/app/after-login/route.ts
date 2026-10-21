/**
 * Dove andare appena entrati: alla pagina di consenso dell'app, se l'accesso
 * e partito da li, altrimenti alla Home. Un solo punto per password, secondo
 * fattore e passkey.
 */
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { CONNECT_COOKIE } from "@/lib/app-connect";

export const dynamic = "force-dynamic";

export async function GET() {
  const store = await cookies();
  const target = store.get(CONNECT_COOKIE)?.value;
  store.delete(CONNECT_COOKIE);
  // Solo la pagina di consenso dell'app: il cookie non porta altrove.
  redirect(target?.startsWith("/connect?") ? target : "/");
}
