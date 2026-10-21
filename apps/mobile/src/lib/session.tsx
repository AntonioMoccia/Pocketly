/**
 * Sessione dell'app: server scelto, token e contesto dell'utente (`GET /me`).
 *
 * All'avvio legge il portachiavi e chiede `/me`: se il token non vale piu si
 * torna al login. L'accesso passa dal sito del server (vedi `connect.ts`):
 * l'app non vede mai password ne codici del secondo fattore.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import type { RequestContext, Role } from "@api/common/context";
import {
  api,
  ApiError,
  currentServer,
  loadCredentials,
  saveToken,
  setUnauthorizedHandler,
} from "./api";
import { connectToServer, type ConnectOutcome } from "./connect";
import { loadThemePreference } from "./theme";

export type { Role };

export type Me = {
  user: RequestContext["user"];
  household: RequestContext["household"] | null;
  role: Role | null;
};

type SessionState = {
  status: "loading" | "signedOut" | "signedIn";
  me: Me | null;
  server: string | null;
  /** Apre il login del server nel browser; "cancelled" se l'utente torna indietro. */
  connect(server: string): Promise<Exclude<ConnectOutcome["status"], "ok"> | "ok">;
  signOut(): Promise<void>;
  refreshMe(): Promise<void>;
};

const SessionContext = createContext<SessionState | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<SessionState["status"]>("loading");
  const [me, setMe] = useState<Me | null>(null);
  const [server, setServer] = useState<string | null>(null);

  const dropSession = useCallback(async () => {
    await saveToken(null);
    setMe(null);
    setStatus("signedOut");
  }, []);

  const refreshMe = useCallback(async () => {
    setMe(await api.get<Me>("/me"));
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(() => void dropSession());
    void (async () => {
      // Il tema scelto si applica mentre si carica, prima della prima schermata.
      const [stored] = await Promise.all([loadCredentials(), loadThemePreference()]);
      setServer(stored.server);
      if (!stored.server || !stored.token) {
        setStatus("signedOut");
        return;
      }
      try {
        setMe(await api.get<Me>("/me"));
        setStatus("signedIn");
      } catch (error) {
        // Senza rete si resta dentro con l'ultimo token: le schermate
        // mostrano l'errore e si riprova. Solo un 401 chiude la sessione.
        if (error instanceof ApiError && error.status === 401) await dropSession();
        else setStatus("signedIn");
      }
    })();
    return () => setUnauthorizedHandler(null);
  }, [dropSession]);

  const finish = useCallback(async (issued: string) => {
    await saveToken(issued);
    setMe(await api.get<Me>("/me"));
    setStatus("signedIn");
  }, []);

  const connect = useCallback<SessionState["connect"]>(
    async (rawServer) => {
      const outcome = await connectToServer(rawServer);
      setServer(currentServer());
      if (outcome.status !== "ok") return outcome.status;
      await finish(outcome.token);
      return "ok";
    },
    [finish],
  );

  const signOut = useCallback(async () => {
    try {
      await api.delete("/auth/token");
    } catch {
      // Anche se il server non risponde, il token sparisce dal telefono.
    }
    await dropSession();
  }, [dropSession]);

  const value = useMemo<SessionState>(
    () => ({ status, me, server: server ?? currentServer(), connect, signOut, refreshMe }),
    [status, me, server, connect, signOut, refreshMe],
  );
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionState {
  const value = useContext(SessionContext);
  if (!value) throw new Error("useSession fuori da SessionProvider");
  return value;
}

/** Contesto di un utente dentro un household: le schermate dell'app lo danno per certo. */
export function useMe() {
  const { me } = useSession();
  const household = me?.household;
  if (!me || !household) throw new Error("useMe senza household");
  return {
    user: me.user,
    household,
    role: me.role ?? "viewer",
    currency: household.baseCurrency,
    locale: me.user.locale === "en" ? "en" : "it",
    canWrite: me.role === "owner" || me.role === "member",
    isOwner: me.role === "owner",
  } as const;
}
