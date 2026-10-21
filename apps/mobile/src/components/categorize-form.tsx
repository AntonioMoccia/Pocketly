/**
 * Categorizzazione di un movimento, come il form del sito: la categoria dice
 * cosa hai comprato, il Pocket con quali soldi. Il Pocket predefinito della
 * categoria si applica da solo ma resta cambiabile; categoria e Pocket
 * dell'ultimo movimento simile vengono proposti; la regola proposta si crea
 * con la stessa richiesta.
 */
import { useMemo, useState } from "react";
import { Alert, Switch, View } from "react-native";
import { useTranslations } from "use-intl";
import { formatMoney } from "@pocketly/domain/money";
import { formatDate, startOfMonth } from "@pocketly/domain/date";
import {
  useAccounts,
  useAction,
  useCategories,
  useEnvelopes,
  useRuleSuggestion,
  useTransactions,
  type CategoryRow,
  type EnvelopeRow,
  type TransactionRow,
} from "@/data/queries";
import { api } from "@/lib/api";
import { useMe } from "@/lib/session";
import { space, usePalette } from "@/lib/theme";
import { Picker } from "./picker";
import {
  Badge,
  Button,
  Card,
  Chip,
  Divider,
  ErrorView,
  Loading,
  Money,
  Text,
  useErrorMessage,
} from "./ui";

const collator = new Intl.Collator(undefined, { sensitivity: "base", numeric: true });

/** Chiave di somiglianza: le prime due parole della controparte o della descrizione. */
const similarity = (row: { counterparty: string | null; description: string }) =>
  (row.counterparty ?? row.description).trim().toLowerCase().split(/\s+/).slice(0, 2).join(" ");

export function CategorizeForm({
  transaction,
  nextId = null,
  inQueue = false,
  onSaved,
  onSkip,
  onDeleted,
}: {
  transaction: TransactionRow;
  /** Il prossimo della coda guidata, se ce n'e uno. */
  nextId?: string | null;
  /** Fa parte della coda guidata: dopo il salvataggio si va avanti. */
  inQueue?: boolean;
  onSaved: () => void;
  onSkip?: () => void;
  onDeleted: () => void;
}) {
  const categories = useCategories();
  const envelopes = useEnvelopes(startOfMonth(transaction.date));
  const accounts = useAccounts({ includeArchived: true });
  const history = useTransactions({ limit: 1000 });

  const error = categories.error ?? envelopes.error ?? accounts.error ?? history.error;
  if (error && !(categories.data && envelopes.data && accounts.data && history.data)) {
    return <ErrorView error={error} />;
  }
  if (!categories.data || !envelopes.data || !accounts.data || !history.data) return <Loading />;

  // Il movimento si assegna solo ai Pocket del suo conto: una spesa su BPER
  // non puo finire in un Pocket di Revolut.
  const parentOf = new Map(accounts.data.map((account) => [account.id, account.parentId]));
  const home = (accountId: string) => parentOf.get(accountId) ?? accountId;
  const family = envelopes.data.filter(
    (envelope) => home(envelope.accountId) === home(transaction.accountId),
  );
  const inFamily = (envelopeId: string | null | undefined) =>
    Boolean(envelopeId && family.some((envelope) => envelope.id === envelopeId));

  // Categorie piu usate prima: le pillole rapide sono quelle che servono.
  const usage = new Map<string, number>();
  for (const row of history.data) {
    if (row.categoryId) usage.set(row.categoryId, (usage.get(row.categoryId) ?? 0) + 1);
  }
  const sorted = [...categories.data]
    .sort((a, b) => (usage.get(b.id) ?? 0) - (usage.get(a.id) ?? 0))
    .map((category) => ({
      ...category,
      // Il Pocket predefinito della categoria vale solo se e di questo conto.
      defaultEnvelopeId: inFamily(category.defaultEnvelopeId) ? category.defaultEnvelopeId : null,
    }));

  // Proposta: categoria e Pocket dell'ultimo movimento simile gia categorizzato.
  const twin =
    transaction.categoryId === null
      ? history.data.find(
          (row) => row.id !== transaction.id && row.categoryId && similarity(row) === similarity(transaction),
        )
      : undefined;
  const suggestedCategoryId = twin ? (sorted.find((row) => row.id === twin.categoryId)?.id ?? null) : null;
  const suggestedEnvelopeId = twin && inFamily(twin.envelopeId) ? twin.envelopeId : null;

  // La regola proposta si calcola una volta, sulla categoria che verra
  // proposta, come sul sito: valore e movimenti toccati non dipendono dalla
  // categoria scelta poi.
  const ruleCategory = sorted.find((row) => row.id === suggestedCategoryId) ?? sorted[0];
  const ruleCategoryId = transaction.categoryId === null ? (ruleCategory?.id ?? null) : null;
  const ruleEnvelopeId = suggestedEnvelopeId ?? ruleCategory?.defaultEnvelopeId ?? null;

  return (
    <Form
      key={transaction.id}
      transaction={transaction}
      categories={sorted}
      envelopes={family}
      suggestedCategoryId={suggestedCategoryId}
      suggestedEnvelopeId={suggestedEnvelopeId}
      ruleCategoryId={ruleCategoryId}
      ruleEnvelopeId={ruleEnvelopeId}
      nextId={nextId}
      inQueue={inQueue}
      onSaved={onSaved}
      onSkip={onSkip}
      onDeleted={onDeleted}
    />
  );
}

function Form({
  transaction,
  categories,
  envelopes,
  suggestedCategoryId,
  suggestedEnvelopeId,
  ruleCategoryId,
  ruleEnvelopeId,
  nextId,
  inQueue,
  onSaved,
  onSkip,
  onDeleted,
}: {
  transaction: TransactionRow;
  categories: CategoryRow[];
  envelopes: EnvelopeRow[];
  suggestedCategoryId: string | null;
  suggestedEnvelopeId: string | null;
  /** Categoria e Pocket su cui si calcola la regola proposta; null se gia categorizzato. */
  ruleCategoryId: string | null;
  ruleEnvelopeId: string | null;
  nextId: string | null;
  inQueue: boolean;
  onSaved: () => void;
  onSkip?: () => void;
  onDeleted: () => void;
}) {
  const t = useTranslations("transactions");
  const tCommon = useTranslations("common");
  const me = useMe();
  const { locale } = me;
  const palette = usePalette();
  const message = useErrorMessage();

  const [categoryId, setCategoryId] = useState<string | null>(
    transaction.categoryId ?? suggestedCategoryId,
  );
  const [envelopeId, setEnvelopeId] = useState<string | null>(
    transaction.envelopeId ?? suggestedEnvelopeId,
  );
  const [touchedEnvelope, setTouchedEnvelope] = useState(false);
  const [createRule, setCreateRule] = useState(true);

  const relevant = categories.filter((category) =>
    transaction.amount > 0 ? category.kind !== "expense" : category.kind !== "income",
  );
  // Le prime quattro come pillole, il resto nel selettore.
  const quick = relevant.slice(0, 4);

  const selected = categories.find((category) => category.id === categoryId);
  const effectiveEnvelopeId =
    touchedEnvelope || envelopeId ? envelopeId : (selected?.defaultEnvelopeId ?? null);
  const envelope = envelopes.find((row) => row.id === effectiveEnvelopeId);

  const suggestion = useRuleSuggestion(transaction.id, ruleCategoryId, ruleEnvelopeId);
  const rule = categoryId ? (suggestion.data?.suggestion ?? null) : null;

  // Conti in ordine alfabetico; in ogni conto prima il suo Pocket, poi gli altri.
  const envelopeOptions = useMemo(
    () =>
      [...envelopes]
        .sort(
          (a, b) =>
            collator.compare(a.mainAccountName, b.mainAccountName) ||
            Number(b.name === b.mainAccountName) - Number(a.name === a.mainAccountName) ||
            collator.compare(a.name, b.name),
        )
        .map((row) => ({
          value: row.id,
          label: row.name,
          group: row.mainAccountName,
          detail: formatMoney(row.availableCents, row.accountCurrency, locale),
        })),
    [envelopes, locale],
  );

  function choose(id: string | null) {
    setCategoryId(id);
    if (!touchedEnvelope) {
      setEnvelopeId(categories.find((row) => row.id === id)?.defaultEnvelopeId ?? null);
    }
  }

  const save = useAction(() =>
    api.post(`/transactions/${encodeURIComponent(transaction.id)}/categorize`, {
      categoryId,
      envelopeId: effectiveEnvelopeId,
      createRule: Boolean(rule) && createRule,
    }),
  );
  const ignore = useAction((ignored: boolean) =>
    api.post(`/transactions/${encodeURIComponent(transaction.id)}/ignore`, { ignored }),
  );
  const remove = useAction(() => api.delete(`/transactions/${encodeURIComponent(transaction.id)}`));

  async function submit() {
    try {
      await save.mutateAsync(undefined);
      onSaved();
    } catch (error) {
      Alert.alert(message(error));
    }
  }

  function confirmDelete() {
    Alert.alert(t("deleteQuestion"), transaction.description, [
      { text: tCommon("cancel"), style: "cancel" },
      {
        text: t("deleteConfirm"),
        style: "destructive",
        onPress: async () => {
          try {
            await remove.mutateAsync(undefined);
            onDeleted();
          } catch (error) {
            Alert.alert(message(error));
          }
        },
      },
    ]);
  }

  return (
    <Card>
      <View style={{ alignItems: "center", gap: 4 }}>
        <Money
          cents={transaction.amount}
          currency={transaction.currency}
          locale={locale}
          variant="title"
          tone={transaction.amount > 0 ? "good" : "ink"}
        />
        <Text variant="subheading" style={{ textAlign: "center" }}>
          {transaction.description}
        </Text>
        <Text variant="small" tone="muted" style={{ textAlign: "center" }}>
          {formatDate(transaction.date, locale, "long")} · {transaction.accountName}
        </Text>
        {transaction.transferGroupId ? <Badge label={t("transferExcluded")} /> : null}
      </View>

      <View style={{ gap: space.sm }}>
        <Text variant="small" tone="secondary" style={{ fontWeight: "600" }}>
          {t("category")}
        </Text>
        {quick.length > 0 && me.canWrite ? (
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>
            {quick.map((category) => (
              <Chip
                key={category.id}
                label={category.name}
                selected={categoryId === category.id}
                onPress={() => choose(category.id)}
              />
            ))}
          </View>
        ) : null}
        <Picker
          value={categoryId}
          allowNone
          noneLabel={t("noCategory")}
          placeholder={t("category")}
          options={relevant.map((category) => ({ value: category.id, label: category.name }))}
          onChange={choose}
          disabled={!me.canWrite}
        />
      </View>

      <View style={{ gap: 6 }}>
        <Picker
          label={t("envelope")}
          value={effectiveEnvelopeId}
          allowNone
          noneLabel={t("noEnvelope")}
          options={envelopeOptions}
          onChange={(id) => {
            setTouchedEnvelope(true);
            setEnvelopeId(id);
          }}
          disabled={!me.canWrite}
        />
        {envelope ? (
          <Text variant="caption" tone="muted">
            {selected?.defaultEnvelopeId === envelope.id && !touchedEnvelope
              ? `${t("envelopeDefaultOf", { category: selected?.name ?? "" })} `
              : ""}
            {t("availableAfter", {
              amount: formatMoney(
                envelope.availableCents + (transaction.amount < 0 ? transaction.amount : 0),
                transaction.currency,
                locale,
              ),
            })}
          </Text>
        ) : null}
      </View>

      {rule && me.canWrite ? (
        <Card tone="good" style={{ flexDirection: "row", alignItems: "center", gap: space.md }}>
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={{ fontWeight: "600" }}>{t("createRule")}</Text>
            <Text variant="caption" tone="secondary">
              {t("createRuleDesc", { value: rule.rule.value, count: rule.wouldMatch })}
            </Text>
          </View>
          <Switch value={createRule} onValueChange={setCreateRule} trackColor={{ true: palette.accent }} />
        </Card>
      ) : null}

      {me.canWrite ? (
        <>
          <View style={{ flexDirection: "row", gap: space.sm }}>
            <Button
              style={{ flex: 1 }}
              title={save.isPending ? tCommon("saving") : nextId ? t("saveAndNext") : tCommon("save")}
              loading={save.isPending}
              onPress={() => void submit()}
            />
            {inQueue && nextId && onSkip ? (
              <Button title={t("skip")} variant="secondary" onPress={onSkip} />
            ) : null}
          </View>

          <Divider />
          <View style={{ flexDirection: "row", justifyContent: "space-between", flexWrap: "wrap", gap: space.sm }}>
            <Button
              title={transaction.ignored ? t("unignore") : t("ignore")}
              variant="ghost"
              size="sm"
              loading={ignore.isPending}
              onPress={() =>
                ignore.mutate(!transaction.ignored, { onError: (error) => Alert.alert(message(error)) })
              }
            />
            <Button
              title={t("delete")}
              variant="ghost"
              size="sm"
              loading={remove.isPending}
              onPress={confirmDelete}
            />
          </View>
        </>
      ) : null}
    </Card>
  );
}
