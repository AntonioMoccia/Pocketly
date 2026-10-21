/**
 * "Aggiorna ora" di una banca, come `SyncNowForm` del sito: legge subito
 * saldi e movimenti e scrive com'e andata al posto della descrizione.
 */
import { useState } from "react";
import { View } from "react-native";
import { useTranslations } from "use-intl";
import { useAction } from "@/data/queries";
import { api } from "@/lib/api";
import { Button, Card, Text, useErrorMessage } from "./ui";

type SyncResult = {
  outcome: "ok" | "rate_limited" | "expired" | "error" | "skipped";
  imported: number;
};

export function SyncNowCard({ connectionId }: { connectionId: string }) {
  const t = useTranslations("bank");
  const message = useErrorMessage();
  const [result, setResult] = useState<string | null>(null);
  const action = useAction(() =>
    api.post<SyncResult>(`/bank/connections/${encodeURIComponent(connectionId)}/sync`),
  );

  async function sync() {
    try {
      const outcome = await action.mutateAsync(undefined);
      setResult(
        outcome.outcome === "ok"
          ? t("synced", { count: outcome.imported })
          : outcome.outcome === "skipped"
            ? t("tooSoon")
            : outcome.outcome === "rate_limited"
              ? t("rateLimited")
              : outcome.outcome === "expired"
                ? t("consentExpired")
                : t("syncFailed"),
      );
    } catch (error) {
      setResult(message(error));
    }
  }

  return (
    <Card>
      <View style={{ gap: 2 }}>
        <Text variant="subheading">{t("syncTitle")}</Text>
        <Text variant="small" tone="muted">
          {result ?? t("syncDesc")}
        </Text>
      </View>
      <Button
        title={action.isPending ? t("syncing") : t("syncNow")}
        disabled={action.isPending}
        onPress={() => void sync()}
      />
    </Card>
  );
}
