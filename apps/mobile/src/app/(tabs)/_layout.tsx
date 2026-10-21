/**
 * Schede native, nell'ordine d'uso del sito: Home, Conti, Movimenti,
 * Ripartizione e "Altro" per obiettivi, modelli e impostazioni. Ogni scheda
 * ha il suo Stack, cosi i dettagli si aprono dentro la scheda.
 */
import { NativeTabs } from "expo-router/unstable-native-tabs";
import { useTranslations } from "use-intl";
import { useTodo } from "@/data/queries";
import { usePalette } from "@/lib/theme";

export default function TabsLayout() {
  const t = useTranslations("nav");
  const tMobile = useTranslations("mobile.tabs");
  const palette = usePalette();
  const todo = useTodo();
  const pending = todo.data?.length ?? 0;

  return (
    <NativeTabs tintColor={palette.accent} labelStyle={{ selected: { color: palette.accent } }}>
      <NativeTabs.Trigger name="(home)">
        <NativeTabs.Trigger.Label>{t("home")}</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf={{ default: "house", selected: "house.fill" }} md="home" />
        {pending > 0 ? <NativeTabs.Trigger.Badge>{String(pending)}</NativeTabs.Trigger.Badge> : null}
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="accounts">
        <NativeTabs.Trigger.Label>{t("accountsShort")}</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon
          sf={{ default: "creditcard", selected: "creditcard.fill" }}
          md="account_balance_wallet"
        />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="transactions">
        <NativeTabs.Trigger.Label>{t("transactions")}</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf="list.bullet.rectangle" md="receipt_long" />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="payday">
        <NativeTabs.Trigger.Label>{t("paydayShort")}</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon
          sf={{ default: "chart.pie", selected: "chart.pie.fill" }}
          md="pie_chart"
        />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="more">
        <NativeTabs.Trigger.Label>{tMobile("more")}</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf="ellipsis.circle" md="more_horiz" />
      </NativeTabs.Trigger>
    </NativeTabs>
  );
}
