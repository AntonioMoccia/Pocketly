/**
 * Indirizzo senza schermata, o schermata protetta per chi non la puo vedere
 * (per esempio la Home subito dopo "Esci"): si va dove si deve stare.
 */
import { Redirect, type Href } from "expo-router";
import { useSession } from "@/lib/session";

export default function NotFound() {
  const { status, me } = useSession();
  if (status === "loading") return null;
  if (status !== "signedIn") return <Redirect href={"/login" as Href} />;
  return <Redirect href={(me?.household ? "/" : "/setup") as Href} />;
}
