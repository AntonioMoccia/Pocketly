/**
 * Un Pocket come busta del mese. Pocket e busta sono la stessa cosa: la busta
 * di un Pocket reale vive nella sua schermata del conto, come sul sito. Qui
 * restano solo le buste virtuali, che non hanno un conto proprio.
 */
import { View } from "react-native";
import { Redirect, router, Stack, useLocalSearchParams, type Href } from "expo-router";
import { useTranslations } from "use-intl";
import { formatMoney } from "@pocketly/domain/money";
import { formatDate, isIsoDate, startOfMonth, today } from "@pocketly/domain/date";
import {
  useCoverage,
  useEnvelope,
  useEnvelopeTransactions,
  useRefreshAll,
} from "@/data/queries";
import { isNotFound } from "@/lib/api";
import { useMe } from "@/lib/session";
import { space } from "@/lib/theme";
import {
  Badge,
  Card,
  Divider,
  Empty,
  ErrorView,
  ListRow,
  Loading,
  Progress,
  Screen,
  Text,
} from "@/components/ui";
import { CoverPanel } from "@/components/cover-panel";

export default function EnvelopeScreen() {
  const { id, month: monthParam } = useLocalSearchParams<{ id: string; month?: string }>();
  const t = useTranslations("envelopes");
  const tCommon = useTranslations("common");
  const me = useMe();
  const { locale } = me;
  const refresh = useRefreshAll();
  const month = startOfMonth(
    monthParam && isIsoDate(monthParam) ? monthParam : today(me.household.timezone),
  );

  const envelope = useEnvelope(id, month);
  const virtual = envelope.data?.kind === "virtual";
  const spending = useEnvelopeTransactions(id, month);
  const coverage = useCoverage(id, Boolean(virtual && envelope.data?.overspent), month);

  if (envelope.error && !envelope.data) {
    return isNotFound(envelope.error) ? (
      <Empty title={tCommon("empty")} />
    ) : (
      <ErrorView error={envelope.error} onRetry={refresh} />
    );
  }
  if (!envelope.data) return <Loading />;

  const row = envelope.data;
  if (row.kind === "real") return <Redirect href={`/accounts/${row.accountId}` as Href} />;

  const currency = row.accountCurrency;
  const monthName = new Intl.DateTimeFormat(locale, { month: "long", timeZone: "UTC" }).format(
    new Date(`${month}T00:00:00Z`),
  );
  const rows = spending.data ?? [];

  return (
    <>
      <Stack.Screen options={{ title: row.name, headerLargeTitleEnabled: false }} />
      <Screen refreshing={envelope.isRefetching} onRefresh={refresh}>
        <View style={{ gap: space.sm }}>
          <Text variant="title">{row.name}</Text>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>
            <Badge label={`${t(`kinds.${row.kind}`)} · ${row.accountName}`} />
            <Badge label={row.leftoverPolicy === "sweep" ? t("policySweep") : t("policyAccumulate")} />
          </View>
        </View>

        <Card>
          <View style={{ flexDirection: "row", gap: space.md }}>
            <Figure
              label={t("assignedIn", { month: monthName })}
              value={formatMoney(row.budgetedCents, currency, locale)}
            />
            <Figure label={t("spent")} value={formatMoney(row.spentCents, currency, locale)} />
            <Figure
              label={t("available")}
              value={formatMoney(row.availableCents, currency, locale)}
              critical={row.overspent}
            />
          </View>
          <Progress
            ratio={
              row.budgetedCents > 0 ? row.spentCents / row.budgetedCents : row.spentCents > 0 ? 1 : 0
            }
            tone={row.overspent ? "critical" : "accent"}
          />
          {row.overspent ? (
            <Text variant="small" tone="critical" style={{ fontWeight: "600" }}>
              {t("overspentBy", { amount: formatMoney(row.overspentByCents, currency, locale) })}
            </Text>
          ) : null}
          {row.carryOverCents !== 0 ? (
            <Text variant="caption" tone="muted">
              {t("carryOver", { amount: formatMoney(row.carryOverCents, currency, locale) })}
            </Text>
          ) : null}
        </Card>

        {row.overspent ? (
          coverage.data && me.canWrite ? (
            <CoverPanel
              envelope={row}
              coverage={coverage.data}
              locale={locale}
              timeZone={me.household.timezone}
            />
          ) : null
        ) : (
          <Card tone="soft">
            <Text variant="subheading">{t("healthyTitle")}</Text>
            <Text variant="small" tone="secondary">
              {t("healthyDesc")}
            </Text>
          </Card>
        )}

        <Card style={{ gap: 0 }}>
          <Text variant="heading">{t("spendingTitle")}</Text>
          {rows.length === 0 ? (
            <Empty title={t("noSpending")} description={t("noSpendingDesc")} />
          ) : (
            rows.map((movement, index) => (
              <View key={movement.id}>
                {index > 0 ? <Divider /> : null}
                <ListRow
                  title={movement.description}
                  subtitle={`${formatDate(movement.date, locale)} · ${movement.accountName}`}
                  right={
                    <Text numeric style={{ fontWeight: "700" }}>
                      {formatMoney(movement.amount, movement.currency.trim(), locale)}
                    </Text>
                  }
                  onPress={() => router.push(`/transactions/${movement.id}` as Href)}
                />
              </View>
            ))
          )}
        </Card>
      </Screen>
    </>
  );
}

function Figure({ label, value, critical }: { label: string; value: string; critical?: boolean }) {
  return (
    <View style={{ flex: 1, gap: 2 }}>
      <Text variant="caption" tone="secondary">
        {label}
      </Text>
      <Text numeric tone={critical ? "critical" : "ink"} style={{ fontWeight: "800" }}>
        {value}
      </Text>
    </View>
  );
}
