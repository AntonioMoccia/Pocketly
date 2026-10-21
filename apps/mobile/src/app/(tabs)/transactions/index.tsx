/**
 * Movimenti: la lista dal piu recente, per mese e per giorno come un estratto
 * conto, con gli stessi filtri del sito (rapidi, conto, Pocket, categoria).
 * Le due gambe di un giroconto diventano una riga sola. In cima i giroconti
 * da fare, la quota categorizzata in automatico nel mese e i Pocket del mese,
 * come la colonna laterale del sito.
 */
import { FlatList, Pressable, RefreshControl, View } from "react-native";
import { router, Stack, useLocalSearchParams, type Href } from "expo-router";
import { useTranslations } from "use-intl";
import { formatMoney } from "@pocketly/domain/money";
import { startOfMonth, today } from "@pocketly/domain/date";
import {
  useAccounts,
  useCategories,
  useCategorizationRate,
  useEnvelopes,
  useRefreshAll,
  useTransactions,
  useTransferTodos,
  useUncategorizedCount,
  type EnvelopeRow,
  type TransactionRow,
} from "@/data/queries";
import { useMe } from "@/lib/session";
import { pocketTone, radius, space, usePalette } from "@/lib/theme";
import {
  Badge,
  Button,
  Card,
  Chip,
  ChipRow,
  Divider,
  Empty,
  ErrorView,
  Icon,
  Loading,
  Progress,
  Text,
} from "@/components/ui";
import { Picker } from "@/components/picker";
import { TransferTodos } from "@/components/transfer-todos";

const FILTERS = ["all", "uncategorized", "income", "expense", "transfer"] as const;
type Filter = (typeof FILTERS)[number];

/** Una riga della lista: un movimento, o le due gambe di un giroconto. */
type Item =
  | { type: "single"; row: TransactionRow }
  | { type: "transfer"; out: TransactionRow; in: TransactionRow | null };

/** Blocchi della lista: l'intestazione di un mese, o un giorno con le sue righe. */
type Block =
  | { type: "month"; key: string; label: string }
  | { type: "day"; key: string; label: string; items: Item[] };

type Params = { filter?: string; account?: string; envelope?: string; category?: string };

export default function TransactionsScreen() {
  const params = useLocalSearchParams<Params>();
  const t = useTranslations("transactions");
  const me = useMe();
  const { locale } = me;
  const palette = usePalette();
  const refresh = useRefreshAll();

  const filter: Filter = FILTERS.includes(params.filter as Filter) ? (params.filter as Filter) : "all";
  const month = startOfMonth(today(me.household.timezone));

  const rows = useTransactions({
    limit: 1000,
    accountId: params.account,
    envelopeId: params.envelope,
    categoryId: params.category,
    uncategorized: filter === "uncategorized" ? true : undefined,
    kind: filter === "income" || filter === "expense" || filter === "transfer" ? filter : undefined,
  });
  const accounts = useAccounts();
  const envelopes = useEnvelopes(month);
  const categories = useCategories();
  const todos = useTransferTodos();
  const pendingCount = useUncategorizedCount();
  const rate = useCategorizationRate(month);

  const openImport = () => router.push("/transactions/import" as Href);
  const title = (
    <Stack.Screen
      options={{
        title: t("title"),
        headerRight: me.canWrite
          ? () => (
              <Pressable accessibilityRole="button" accessibilityLabel={t("import")} onPress={openImport} hitSlop={8}>
                <Icon name="square.and.arrow.down" size={20} color={palette.accent} fallback="⇩" />
              </Pressable>
            )
          : undefined,
      }}
    />
  );

  if (rows.error && !rows.data) {
    return (
      <>
        {title}
        <ErrorView error={rows.error} onRetry={refresh} />
      </>
    );
  }
  if (!rows.data || !accounts.data) {
    return (
      <>
        {title}
        <Loading />
      </>
    );
  }

  const accountById = new Map(accounts.data.map((account) => [account.id, account]));
  /** "Revolut · Sfizi" per un Pocket, il nome per un conto. */
  const accountLabel = (accountId: string, fallback: string) => {
    const account = accountById.get(accountId);
    if (!account) return fallback;
    const parent = account.parentId ? accountById.get(account.parentId) : undefined;
    return parent ? `${parent.name} · ${account.name}` : account.name;
  };

  // Le due gambe di un giroconto diventano una riga sola, sul giorno dell'uscita.
  const legs = new Map<string, TransactionRow[]>();
  for (const row of rows.data) {
    if (row.transferGroupId) legs.set(row.transferGroupId, [...(legs.get(row.transferGroupId) ?? []), row]);
  }
  const items: { date: string; item: Item }[] = [];
  const seenGroups = new Set<string>();
  for (const row of rows.data) {
    if (!row.transferGroupId) {
      items.push({ date: row.date, item: { type: "single", row } });
      continue;
    }
    if (seenGroups.has(row.transferGroupId)) continue;
    seenGroups.add(row.transferGroupId);
    const pair = legs.get(row.transferGroupId) ?? [row];
    const out = pair.find((leg) => leg.amount < 0) ?? pair[0]!;
    const incoming = pair.find((leg) => leg !== out) ?? null;
    items.push({ date: out.date, item: { type: "transfer", out, in: incoming } });
  }

  // Per mese, poi per giorno, come un estratto conto.
  const monthFormat = new Intl.DateTimeFormat(locale, { month: "long", year: "numeric", timeZone: "UTC" });
  const dayFormat = new Intl.DateTimeFormat(locale, {
    weekday: "long",
    day: "numeric",
    month: "long",
    timeZone: "UTC",
  });
  const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
  const byMonth = new Map<string, Map<string, Item[]>>();
  for (const { date, item } of items) {
    const key = startOfMonth(date);
    const days = byMonth.get(key) ?? new Map<string, Item[]>();
    days.set(date, [...(days.get(date) ?? []), item]);
    byMonth.set(key, days);
  }
  const blocks: Block[] = [...byMonth.entries()].flatMap(([monthKey, days]) => [
    {
      type: "month" as const,
      key: monthKey,
      label: capitalize(monthFormat.format(new Date(`${monthKey}T00:00:00Z`))),
    },
    ...[...days.entries()].map(([date, dayItems]) => ({
      type: "day" as const,
      key: date,
      label: capitalize(dayFormat.format(new Date(`${date}T00:00:00Z`))),
      items: dayItems,
    })),
  ]);

  // Filtri: cambiano un parametro e lasciano gli altri, come sul sito.
  const setParam = (key: keyof Params, value: string | null) =>
    router.setParams({ [key]: value ?? undefined });
  const pending = pendingCount.data?.count ?? 0;
  const filtered = params.account ? accountById.get(params.account) : undefined;

  const accountOptions = accounts.data
    .filter((account) => !account.parentId || account.id === params.account)
    .map((account) => ({
      value: account.id,
      label: `${t("filterAccount")}: ${accountLabel(account.id, account.name)}`,
    }));

  const header = (
    <View style={{ gap: space.lg, paddingBottom: space.sm }}>
      {filtered ? (
        <View style={{ flexDirection: "row" }}>
          <Chip
            selected
            label={`${t("filteredBy", { name: filtered.name })} ×`}
            onPress={() => setParam("account", null)}
          />
        </View>
      ) : null}
      <Text variant="small" tone="muted">
        {t("eyebrow", { count: rows.data.length })}
      </Text>

      <ChipRow>
        {FILTERS.map((value) => (
          <Chip
            key={value}
            label={
              value === "uncategorized" && pending > 0
                ? `${t(`filters.${value}`)} · ${pending}`
                : t(`filters.${value}`)
            }
            selected={filter === value}
            onPress={() => setParam("filter", value === "all" ? null : value)}
          />
        ))}
      </ChipRow>

      <View style={{ gap: space.sm }}>
        <Picker
          value={params.account ?? null}
          allowNone
          noneLabel={`${t("filterAccount")}: ${t("filterAll")}`}
          options={accountOptions}
          onChange={(value) => setParam("account", value)}
        />
        <Picker
          value={params.envelope ?? null}
          allowNone
          noneLabel={`${t("filterPocket")}: ${t("filterAll")}`}
          options={(envelopes.data ?? []).map((envelope) => ({
            value: envelope.id,
            label: `${t("filterPocket")}: ${envelope.name}`,
            group: envelope.mainAccountName,
          }))}
          onChange={(value) => setParam("envelope", value)}
        />
        <Picker
          value={params.category ?? null}
          allowNone
          noneLabel={`${t("filterCategory")}: ${t("filterAllFem")}`}
          options={(categories.data ?? []).map((category) => ({
            value: category.id,
            label: `${t("filterCategory")}: ${category.name}`,
          }))}
          onChange={(value) => setParam("category", value)}
        />
      </View>

      {todos.data && todos.data.length > 0 ? (
        <TransferTodos todos={todos.data} locale={locale} canWrite={me.canWrite} />
      ) : null}

      <EnvelopesCard envelopes={envelopes.data} month={month} locale={locale} currency={me.currency} />

      {rate.data && rate.data.total > 0 ? (
        <Card style={{ flexDirection: "row", alignItems: "center", gap: space.md }}>
          <View style={{ flex: 1, gap: 4 }}>
            <Text variant="small" tone="secondary">
              {t("categorizationRate")}
            </Text>
            <Badge
              label={rate.data.ratio >= 0.8 ? t("rateGood") : t("rateLow")}
              tone={rate.data.ratio >= 0.8 ? "good" : "warning"}
            />
          </View>
          <Text variant="heading" numeric style={{ fontWeight: "800" }}>
            {new Intl.NumberFormat(locale, { style: "percent" }).format(rate.data.ratio)}
          </Text>
        </Card>
      ) : null}
    </View>
  );

  return (
    <>
      {title}
      <FlatList
        style={{ flex: 1, backgroundColor: palette.surface }}
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={{ padding: space.lg, gap: space.md, paddingBottom: 120 }}
        data={blocks}
        keyExtractor={(block) => `${block.type}-${block.key}`}
        ListHeaderComponent={header}
        ListEmptyComponent={
          <Empty
            title={t("empty")}
            description={t("emptyDesc")}
            action={me.canWrite ? <Button title={t("import")} onPress={openImport} /> : undefined}
          />
        }
        initialNumToRender={8}
        windowSize={7}
        refreshControl={
          <RefreshControl refreshing={rows.isRefetching} onRefresh={refresh} tintColor={palette.accent} />
        }
        renderItem={({ item: block }) =>
          block.type === "month" ? (
            <Text variant="heading" style={{ paddingTop: space.sm }}>
              {block.label}
            </Text>
          ) : (
            <View style={{ gap: space.xs }}>
              <Text variant="small" tone="muted" style={{ fontWeight: "600", paddingHorizontal: 4 }}>
                {block.label}
              </Text>
              <Card style={{ gap: 0, paddingVertical: 0 }}>
                {block.items.map((item, index) => (
                  <View key={item.type === "single" ? item.row.id : item.out.id}>
                    {index > 0 ? <Divider /> : null}
                    {item.type === "single" ? (
                      <TransactionLine
                        row={item.row}
                        accountLabel={accountLabel(item.row.accountId, item.row.accountName)}
                        locale={locale}
                      />
                    ) : (
                      <TransferLine
                        item={item}
                        from={accountLabel(item.out.accountId, item.out.accountName)}
                        to={item.in ? accountLabel(item.in.accountId, item.in.accountName) : "?"}
                        locale={locale}
                      />
                    )}
                  </View>
                ))}
              </Card>
            </View>
          )
        }
      />
    </>
  );
}

/** Le due gambe di un giroconto in una riga sola, esclusa da spese ed entrate. */
function TransferLine({
  item,
  from,
  to,
  locale,
}: {
  item: Extract<Item, { type: "transfer" }>;
  from: string;
  to: string;
  locale: string;
}) {
  const t = useTranslations("transactions");
  const palette = usePalette();
  return (
    <Pressable
      onPress={() => router.push(`/transactions/${item.out.id}` as Href)}
      style={({ pressed }) => [
        { flexDirection: "row", alignItems: "center", gap: space.md, paddingVertical: space.md },
        pressed && { opacity: 0.6 },
      ]}
    >
      <View
        style={{
          width: 32,
          height: 32,
          borderRadius: 10,
          backgroundColor: palette.surface2,
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <Text tone="muted" style={{ fontWeight: "700" }}>
          ⇄
        </Text>
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <Text numberOfLines={1} style={{ fontWeight: "600" }}>
          {t("transferTitle", { from, to })}
        </Text>
        <Text variant="caption" tone="muted" numberOfLines={1}>
          {t("transferMatched", { count: item.in ? 2 : 1 })}
        </Text>
      </View>
      <Text numeric tone="muted" style={{ fontWeight: "700" }}>
        {formatMoney(Math.abs(item.out.amount), item.out.currency, locale)}
      </Text>
    </Pressable>
  );
}

/**
 * Riga di un movimento, come sul sito: conto, categoria (o "da
 * categorizzare") e Pocket; per un'entrata, se e gia stata ripartita.
 */
function TransactionLine({
  row,
  accountLabel,
  locale,
}: {
  row: TransactionRow;
  accountLabel: string;
  locale: string;
}) {
  const t = useTranslations("transactions");
  const palette = usePalette();
  const income = row.amount > 0;
  const uncategorized = !row.categoryId && !row.ignored;
  const detail = [
    accountLabel,
    income ? (row.categoryName ?? t("incomeChip")) : (row.categoryName ?? t("toCategorize")),
    row.envelopeName,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <Pressable
      onPress={() => router.push(`/transactions/${row.id}` as Href)}
      style={({ pressed }) => [
        {
          flexDirection: "row",
          alignItems: "center",
          gap: space.md,
          paddingVertical: space.md,
          paddingHorizontal: space.sm,
          marginHorizontal: -space.sm,
          borderRadius: radius.field,
          backgroundColor: income ? palette.goodSoft : uncategorized ? palette.surface3 : "transparent",
        },
        pressed && { opacity: 0.6 },
      ]}
    >
      <View
        style={{
          width: 32,
          height: 32,
          borderRadius: 10,
          backgroundColor: income ? palette.goodSoft : palette.surface2,
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <Text tone={income ? "good" : "secondary"} style={{ fontWeight: "700" }}>
          {income ? "€" : row.description.slice(0, 1).toUpperCase()}
        </Text>
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <Text numberOfLines={1} style={{ fontWeight: "600" }}>
          {row.description}
        </Text>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
          {row.envelopeId ? (
            <View
              style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: pocketTone(row.envelopeId).ink }}
            />
          ) : null}
          <Text
            variant="caption"
            tone={!income && uncategorized ? "accent" : "muted"}
            numberOfLines={1}
            style={{ flex: 1 }}
          >
            {detail}
          </Text>
        </View>
        {income ? (
          <Text variant="caption" tone={row.incomeEventId ? "good" : "accent"} style={{ fontWeight: "600" }}>
            {row.incomeEventId ? t("splitDoneShort") : t("toSplitShort")}
          </Text>
        ) : null}
      </View>
      <Text numeric tone={income ? "good" : "ink"} style={{ fontWeight: "700" }}>
        {formatMoney(row.amount, row.currency, locale, { showSign: income })}
      </Text>
    </Pressable>
  );
}

/**
 * Pocket del mese, come la scheda laterale del sito: prima quelli sforati
 * (da coprire), poi i primi cinque; gli altri solo per nome.
 */
function EnvelopesCard({
  envelopes,
  month,
  locale,
  currency,
}: {
  envelopes: EnvelopeRow[] | undefined;
  month: string;
  locale: string;
  currency: string;
}) {
  const t = useTranslations("transactions");
  const palette = usePalette();
  if (!envelopes) return null;

  const monthLabel = new Intl.DateTimeFormat(locale, { month: "long", year: "numeric", timeZone: "UTC" }).format(
    new Date(`${month}T00:00:00Z`),
  );
  const overspent = envelopes.filter((envelope) => envelope.overspent);
  const others = envelopes.filter((envelope) => !envelope.overspent);
  const money = (cents: number) => formatMoney(cents, currency, locale, { compact: true });
  const open = (envelopeId: string) => router.push(`/accounts/envelope/${envelopeId}` as Href);

  return (
    <Card>
      <Text variant="subheading">{t("envelopesTitle", { month: monthLabel })}</Text>
      {envelopes.length === 0 ? (
        <Text variant="small" tone="muted">
          {t("noEnvelopes")}
        </Text>
      ) : (
        <View style={{ gap: space.md }}>
          {overspent.map((envelope) => (
            <Card
              key={envelope.id}
              onPress={() => open(envelope.id)}
              style={{ gap: 6, backgroundColor: palette.criticalSoft, borderColor: "transparent" }}
            >
              <View style={{ flexDirection: "row", alignItems: "baseline", gap: space.md }}>
                <Text numberOfLines={1} style={{ flex: 1, fontWeight: "700" }}>
                  {`${envelope.name} · ${t("overspentLabel")}`}
                </Text>
                <Text numeric tone="critical" style={{ fontWeight: "700" }}>
                  {formatMoney(envelope.availableCents, currency, locale)}
                </Text>
              </View>
              <EnvelopeBar spent={envelope.spentCents} assigned={envelope.budgetedCents} />
              <View style={{ flexDirection: "row", justifyContent: "space-between", gap: space.sm }}>
                <Text variant="caption" tone="secondary" style={{ flex: 1 }}>
                  {t("spentOf", { spent: money(envelope.spentCents), assigned: money(envelope.budgetedCents) })}
                </Text>
                <Text variant="caption" tone="critical" style={{ fontWeight: "700" }}>
                  {t("coverNow")}
                </Text>
              </View>
            </Card>
          ))}
          {others.slice(0, 5).map((envelope) => (
            <Pressable
              key={envelope.id}
              onPress={() => open(envelope.id)}
              style={({ pressed }) => [{ gap: 6 }, pressed && { opacity: 0.6 }]}
            >
              <View style={{ flexDirection: "row", alignItems: "baseline", gap: space.md }}>
                <Text numberOfLines={1} style={{ flex: 1, fontWeight: "600" }}>
                  {envelope.name}
                  {envelope.kind === "virtual" ? (
                    <Text variant="caption" tone="muted">{`  ${t("inApp")}`}</Text>
                  ) : null}
                </Text>
                <Text numeric style={{ fontWeight: "700" }}>
                  {formatMoney(envelope.availableCents, currency, locale)}
                </Text>
              </View>
              <EnvelopeBar spent={envelope.spentCents} assigned={envelope.budgetedCents} />
              <Text variant="caption" tone="muted">
                {t("spentOf", { spent: money(envelope.spentCents), assigned: money(envelope.budgetedCents) })}
              </Text>
            </Pressable>
          ))}
        </View>
      )}
      {others.length > 5 ? (
        <Text variant="caption" tone="muted">
          {t("moreEnvelopes", {
            names: others
              .slice(5)
              .map((envelope) => envelope.name)
              .join(", "),
          })}
        </Text>
      ) : null}
    </Card>
  );
}

/** Speso sul budget del mese: rossa e piena quando si sfora, come sul sito. */
function EnvelopeBar({ spent, assigned }: { spent: number; assigned: number }) {
  const over = assigned > 0 ? spent > assigned : spent > 0;
  const ratio = assigned > 0 ? Math.min(1, spent / assigned) : over ? 1 : 0;
  return <Progress ratio={over ? 1 : ratio} tone={over ? "critical" : "accent"} />;
}
