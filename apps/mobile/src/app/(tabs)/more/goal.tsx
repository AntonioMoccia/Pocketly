/**
 * Nuovo obiettivo o modifica (`?id=`), con le stesse regole del dialogo del
 * sito: nome, target (vuoto = da impostare), scadenza facoltativa, stato,
 * conti collegati e nota. In modifica si puo anche eliminare.
 */
import { useState } from "react";
import { Alert, Switch, View } from "react-native";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { useTranslations } from "use-intl";
import { parseAmountToCents, toMajor } from "@pocketly/domain/money";
import { addMonths, today } from "@pocketly/domain/date";
import { useAccounts, useAction, useGoals, type GoalWithProgress } from "@/data/queries";
import { api } from "@/lib/api";
import { useMe } from "@/lib/session";
import { space, usePalette } from "@/lib/theme";
import {
  Button,
  Card,
  Chip,
  ChipRow,
  Divider,
  ErrorView,
  Field,
  ListRow,
  Loading,
  Screen,
  Text,
  useErrorMessage,
} from "@/components/ui";
import { DateField } from "@/components/date-field";

const STATUSES = ["active", "reached", "paused", "archived"] as const;
type Status = (typeof STATUSES)[number];

export default function GoalFormScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const goals = useGoals(true);
  const accounts = useAccounts();

  if (goals.error) return <ErrorView error={goals.error} />;
  if (!goals.data || !accounts.data) return <Loading />;

  const goal = id ? goals.data.find((row) => row.id === id) : undefined;
  if (id && !goal) return <Loading />;

  // Ogni conto ha un Pocket "Principale": il nome del conto li distingue.
  const names = new Map(accounts.data.map((account) => [account.id, account.name]));
  const options = accounts.data.map((account) => ({
    id: account.id,
    name: account.parentId ? `${names.get(account.parentId) ?? ""} · ${account.name}` : account.name,
  }));

  return <GoalForm key={id ?? "new"} goal={goal} accounts={options} />;
}

function GoalForm({
  goal,
  accounts,
}: {
  goal?: GoalWithProgress;
  accounts: { id: string; name: string }[];
}) {
  const t = useTranslations("goals");
  const tCommon = useTranslations("common");
  const me = useMe();
  const palette = usePalette();
  const message = useErrorMessage();
  const currency = goal?.currency ?? me.currency;
  const now = today(me.household.timezone);

  const [name, setName] = useState(goal?.name ?? "");
  const [target, setTarget] = useState(
    goal && goal.targetCents > 0 ? toMajor(goal.targetCents, currency).toFixed(2).replace(".", ",") : "",
  );
  const [targetError, setTargetError] = useState(false);
  const [hasDeadline, setHasDeadline] = useState(Boolean(goal?.deadline));
  const [deadline, setDeadline] = useState(goal?.deadline ?? addMonths(now, 12));
  const [status, setStatus] = useState<Status>(goal?.status ?? "active");
  const [accountIds, setAccountIds] = useState<Set<string>>(new Set(goal?.accountIds ?? []));
  const [note, setNote] = useState(goal?.note ?? "");

  const save = useAction((targetCents: number) => {
    const input = {
      name: name.trim(),
      targetCents,
      currency,
      deadline: hasDeadline ? deadline : null,
      status,
      note: note.trim() || null,
      accountIds: [...accountIds],
    };
    return goal
      ? api.put<{ id: string }>(`/goals/${encodeURIComponent(goal.id)}`, input)
      : api.post<{ id: string }>("/goals", input);
  });
  const remove = useAction((goalId: string) => api.delete(`/goals/${encodeURIComponent(goalId)}`));

  async function submit() {
    if (!name.trim()) {
      Alert.alert(tCommon("name"));
      return;
    }
    // Target vuoto: l'obiettivo resta "da impostare", come dice il suggerimento.
    const cents = target.trim() === "" ? 0 : parseAmountToCents(target, currency);
    if (cents === null || cents < 0) {
      setTargetError(true);
      return;
    }
    setTargetError(false);
    try {
      await save.mutateAsync(cents);
      router.back();
    } catch (error) {
      Alert.alert(message(error));
    }
  }

  function confirmDelete() {
    if (!goal) return;
    Alert.alert(goal.name, tCommon("deleteQuestion"), [
      { text: tCommon("cancel"), style: "cancel" },
      {
        text: tCommon("delete"),
        style: "destructive",
        onPress: async () => {
          try {
            await remove.mutateAsync(goal.id);
            router.back();
          } catch (error) {
            Alert.alert(message(error));
          }
        },
      },
    ]);
  }

  function toggle(accountId: string, on: boolean) {
    setAccountIds((prev) => {
      const next = new Set(prev);
      if (on) next.add(accountId);
      else next.delete(accountId);
      return next;
    });
  }

  return (
    <>
      <Stack.Screen options={{ title: goal ? t("edit") : t("new"), headerLargeTitleEnabled: false }} />
      <Screen>
        <Card>
          <Field
            label={tCommon("name")}
            value={name}
            onChangeText={setName}
            maxLength={80}
            autoFocus={!goal}
          />
          <Field
            label={`${t("target")} (${currency})`}
            value={target}
            onChangeText={setTarget}
            placeholder="0,00"
            keyboardType="decimal-pad"
            hint={t("targetHint")}
            error={targetError ? tCommon("error") : null}
          />
          <View style={{ flexDirection: "row", alignItems: "center", gap: space.md }}>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={{ fontWeight: "600" }}>{t("deadline")}</Text>
              <Text variant="caption" tone="muted">
                {t("deadlineHint")}
              </Text>
            </View>
            <Switch
              value={hasDeadline}
              onValueChange={setHasDeadline}
              trackColor={{ true: palette.accent }}
            />
          </View>
          {hasDeadline ? <DateField label={t("deadline")} value={deadline} onChange={setDeadline} /> : null}
        </Card>

        <Card>
          <Text variant="small" tone="secondary" style={{ fontWeight: "600" }}>
            {tCommon("status")}
          </Text>
          <ChipRow>
            {STATUSES.map((value) => (
              <Chip
                key={value}
                label={t(`status.${value}`)}
                selected={status === value}
                onPress={() => setStatus(value)}
              />
            ))}
          </ChipRow>
        </Card>

        <Card style={{ gap: 0 }}>
          <Text variant="heading">{t("linkedAccounts")}</Text>
          <Text variant="caption" tone="muted" style={{ paddingBottom: space.sm }}>
            {t("linkedAccountsHelp")}
          </Text>
          {accounts.map((account, index) => (
            <View key={account.id}>
              {index > 0 ? <Divider /> : null}
              <ListRow
                title={account.name}
                right={
                  <Switch
                    value={accountIds.has(account.id)}
                    onValueChange={(on) => toggle(account.id, on)}
                    trackColor={{ true: palette.accent }}
                  />
                }
              />
            </View>
          ))}
        </Card>

        <Card>
          <Field
            label={tCommon("note")}
            value={note}
            onChangeText={setNote}
            multiline
            maxLength={500}
            style={{ minHeight: 80, textAlignVertical: "top" }}
          />
        </Card>

        <Button
          title={save.isPending ? tCommon("saving") : tCommon("save")}
          loading={save.isPending}
          onPress={() => void submit()}
        />
        {goal ? (
          <Button
            title={tCommon("delete")}
            variant="ghost"
            loading={remove.isPending}
            onPress={confirmDelete}
          />
        ) : null}
      </Screen>
    </>
  );
}
