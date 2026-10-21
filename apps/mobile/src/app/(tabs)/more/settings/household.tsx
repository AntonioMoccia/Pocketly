/**
 * Household: nome, valuta base e fuso orario, come la scheda del sito. Dopo
 * il salvataggio si rilegge `/me`, che porta valuta e fuso a tutta l'app.
 */
import { useState } from "react";
import { Stack } from "expo-router";
import { useTranslations } from "use-intl";
import { useAction } from "@/data/queries";
import { api, ApiError } from "@/lib/api";
import { useMe, useSession } from "@/lib/session";
import { Button, Card, Field, Screen, Text } from "@/components/ui";

export default function HouseholdScreen() {
  const t = useTranslations("settings");
  const tCommon = useTranslations("common");
  const tErrors = useTranslations("errors");
  const me = useMe();
  const session = useSession();
  const [name, setName] = useState(me.household.name);
  const [baseCurrency, setBaseCurrency] = useState(me.household.baseCurrency);
  const [timezone, setTimezone] = useState(me.household.timezone);
  const [status, setStatus] = useState<"idle" | "saved" | "error" | "invalidCurrency">("idle");

  const save = useAction((input: { name: string; baseCurrency: string; timezone: string }) =>
    api.put("/household", input),
  );

  const valid =
    name.trim().length > 0 && /^[A-Za-z]{3}$/.test(baseCurrency.trim()) && timezone.trim().length > 0;

  async function submit() {
    setStatus("idle");
    try {
      await save.mutateAsync({
        name: name.trim(),
        baseCurrency: baseCurrency.trim().toUpperCase(),
        timezone: timezone.trim(),
      });
      await session.refreshMe();
      setStatus("saved");
    } catch (error) {
      setStatus(error instanceof ApiError && error.code === "invalidCurrency" ? "invalidCurrency" : "error");
    }
  }

  return (
    <>
      <Stack.Screen options={{ title: t("household"), headerLargeTitleEnabled: false }} />
      <Screen>
        <Text variant="small" tone="secondary">
          {t("householdDesc")}
        </Text>
        <Card>
          <Field
            label={tCommon("name")}
            value={name}
            onChangeText={setName}
            maxLength={80}
            editable={me.canWrite}
          />
          <Field
            label={t("baseCurrency")}
            hint={t("baseCurrencyHelp")}
            value={baseCurrency}
            onChangeText={(value) => setBaseCurrency(value.toUpperCase())}
            autoCapitalize="characters"
            autoCorrect={false}
            maxLength={3}
            editable={me.canWrite}
          />
          <Field
            label={t("timezone")}
            value={timezone}
            onChangeText={setTimezone}
            autoCapitalize="none"
            autoCorrect={false}
            editable={me.canWrite}
          />

          {status === "error" ? <Text tone="critical">{tCommon("error")}</Text> : null}
          {status === "invalidCurrency" ? <Text tone="critical">{tErrors("invalidCurrency")}</Text> : null}
          {status === "saved" ? <Text tone="good">{tCommon("saved")}</Text> : null}

          {me.canWrite ? (
            <Button
              title={save.isPending ? tCommon("saving") : tCommon("save")}
              loading={save.isPending}
              disabled={!valid}
              onPress={() => void submit()}
            />
          ) : null}
        </Card>
      </Screen>
    </>
  );
}
