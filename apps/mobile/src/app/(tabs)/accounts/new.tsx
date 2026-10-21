/**
 * Nuovo conto, nuovo Pocket (`?parent=`) o modifica (`?id=`): le stesse
 * regole del form del sito. Un Pocket prende la valuta del suo conto; un
 * conto resta conto e il Pocket Principale non cambia conto. Alla creazione
 * si sceglie se saldo e movimenti arrivano a mano o dalla banca.
 */
import { useState } from "react";
import { Alert, Switch, View } from "react-native";
import { router, Stack, useLocalSearchParams, type Href } from "expo-router";
import { useTranslations } from "use-intl";
import { ACCOUNT_CATEGORIES } from "@pocketly/domain/networth";
import { parseAmountToCents } from "@pocketly/domain/money";
import { useAccounts, useAction, useInstitutions, useMembers } from "@/data/queries";
import { api } from "@/lib/api";
import { useMe } from "@/lib/session";
import { usePalette } from "@/lib/theme";
import { Picker } from "@/components/picker";
import {
  Button,
  Card,
  Chip,
  ChipRow,
  ErrorView,
  Field,
  Loading,
  Screen,
  Text,
  useErrorMessage,
} from "@/components/ui";

const TYPES = ["checking", "savings", "pocket", "investment", "cash", "other"] as const;

type Form = {
  name: string;
  parentId: string | null;
  type: string;
  category: string;
  currency: string;
  institutionId: string | null;
  institutionName: string;
  ownerUserId: string | null;
  initialBalance: string;
  liquid: boolean;
  note: string;
  source: "manual" | "bank";
};

export default function AccountFormScreen() {
  const { id, parent } = useLocalSearchParams<{ id?: string; parent?: string }>();
  const me = useMe();
  const accounts = useAccounts({ includeArchived: true });
  const institutions = useInstitutions();
  const members = useMembers();

  if (accounts.error) return <ErrorView error={accounts.error} />;
  if (!accounts.data || !institutions.data) return <Loading />;

  const account = id ? accounts.data.find((row) => row.id === id) : undefined;
  if (id && !account) return <Loading />;

  return (
    <AccountForm
      key={id ?? "new"}
      account={account}
      defaultParentId={parent}
      // Come sul sito: alla creazione solo i conti attivi, in modifica anche gli archiviati.
      parents={accounts.data.filter((row) => !row.parentId && (Boolean(id) || !row.archived))}
      institutions={institutions.data}
      members={members.data ?? []}
      baseCurrency={me.currency}
    />
  );
}

function AccountForm({
  account,
  defaultParentId,
  parents,
  institutions,
  members,
  baseCurrency,
}: {
  account?: NonNullable<ReturnType<typeof useAccounts>["data"]>[number];
  defaultParentId?: string;
  parents: { id: string; name: string; currency: string }[];
  institutions: { id: string; name: string }[];
  members: { userId: string; name: string }[];
  baseCurrency: string;
}) {
  const t = useTranslations("accounts");
  const tCommon = useTranslations("common");
  const tBalances = useTranslations("balances");
  const tErrors = useTranslations("errors");
  const palette = usePalette();
  const message = useErrorMessage();

  const editing = Boolean(account);
  const isContainer = editing && !account?.parentId;
  const parentLocked = isContainer || Boolean(account?.isDefault);
  const startParent = account?.parentId ?? defaultParentId ?? null;

  const [form, setForm] = useState<Form>({
    name: account?.name ?? "",
    parentId: startParent,
    type: account?.type ?? (startParent ? "pocket" : "checking"),
    category: account?.category ?? (startParent ? "pocket" : "operational"),
    currency: account?.currency ?? baseCurrency,
    institutionId: account?.institutionId ?? null,
    institutionName: "",
    ownerUserId: account?.ownerUserId ?? null,
    initialBalance: "",
    liquid: account?.liquid ?? true,
    note: account?.note ?? "",
    source: "manual",
  });
  const set = <K extends keyof Form>(key: K, value: Form[K]) => setForm((prev) => ({ ...prev, [key]: value }));

  // Un Pocket condivide la valuta del conto che lo contiene.
  const parentRow = parents.find((row) => row.id === form.parentId);
  const currency = (parentRow?.currency ?? form.currency).trim().toUpperCase();

  const save = useAction(async () => {
    const input = {
      name: form.name.trim(),
      type: form.type,
      category: form.category,
      currency,
      liquid: form.liquid,
      parentId: form.parentId,
      institutionId: form.institutionId,
      institutionName: form.institutionName.trim() || undefined,
      ownerUserId: form.ownerUserId,
      note: form.note.trim() || null,
      defaultPocketName: t("defaultPocketName"),
    };
    if (account) {
      await api.put(`/accounts/${encodeURIComponent(account.id)}`, input);
      return { id: account.id };
    }
    const text = form.initialBalance.trim();
    const amount = text === "" ? null : parseAmountToCents(text, currency);
    if (text !== "" && amount === null) throw new Error(tBalances("invalidAmount"));
    return api.post<{ id: string }>("/accounts", { ...input, initialBalance: amount });
  });

  async function submit() {
    if (!form.name.trim() || !/^[A-Z]{3}$/.test(currency)) {
      Alert.alert(tErrors("validation"));
      return;
    }
    try {
      const { id: savedId } = await save.mutateAsync(undefined);
      // Chi ha scelto "Collego la banca" arriva sul conto, alla sezione bancaria;
      // altrimenti si torna ai conti, come sul sito.
      if (!account && form.source === "bank") {
        router.replace(`/accounts/${savedId}?connect=1` as Href);
      } else {
        router.dismissTo("/accounts" as Href);
      }
    } catch (error) {
      Alert.alert(error instanceof Error && !("status" in error) ? error.message : message(error));
    }
  }

  const title = account ? tCommon("edit") : form.parentId ? t("newPocket").replace(/^\+\s*/, "") : t("new").replace(/^\+\s*/, "");

  return (
    <>
      <Stack.Screen options={{ title, headerLargeTitleEnabled: false }} />
      <Screen>
        {account ? null : (
          <Text variant="small" tone="secondary">
            {t("newDesc")}
          </Text>
        )}
        <Card>
          <Field
            label={t("name")}
            value={form.name}
            onChangeText={(value) => set("name", value)}
            placeholder={t("namePlaceholder")}
            maxLength={80}
            autoFocus={!account}
          />

          {parentLocked ? null : (
            <Picker
              label={t("parent")}
              value={form.parentId}
              allowNone={!editing}
              noneLabel={t("parentNone")}
              options={parents
                .filter((row) => row.id !== account?.id)
                .map((row) => ({ value: row.id, label: row.name }))}
              onChange={(value) => set("parentId", value || null)}
            />
          )}

          <Picker
            label={t("type")}
            value={form.type}
            options={TYPES.map((type) => ({ value: type, label: t(`types.${type}`) }))}
            onChange={(value) => value && set("type", value)}
          />
          <Picker
            label={t("category")}
            value={form.category}
            options={ACCOUNT_CATEGORIES.map((category) => ({
              value: category,
              label: t(`categories.${category}`),
            }))}
            onChange={(value) => value && set("category", value)}
          />

          <Field
            label={tCommon("currency")}
            value={currency}
            editable={!parentRow}
            onChangeText={(value) => set("currency", value.toUpperCase())}
            autoCapitalize="characters"
            maxLength={3}
            hint={parentRow ? t("currencyLockedToParent") : undefined}
          />
        </Card>

        <Card>
          <Picker
            label={t("institution")}
            value={form.institutionId}
            allowNone
            noneLabel={t("institutionNone")}
            options={institutions.map((row) => ({ value: row.id, label: row.name }))}
            onChange={(value) => set("institutionId", value || null)}
          />
          <Field
            label={t("institutionNew")}
            value={form.institutionName}
            onChangeText={(value) => set("institutionName", value)}
            placeholder={t("institutionNewPlaceholder")}
            maxLength={60}
          />
          {members.length > 1 ? (
            <Picker
              label={t("owner")}
              value={form.ownerUserId}
              allowNone
              noneLabel={t("ownerShared")}
              options={members.map((member) => ({ value: member.userId, label: member.name }))}
              onChange={(value) => set("ownerUserId", value || null)}
            />
          ) : null}
        </Card>

        {account ? null : (
          <Card>
            <Field
              label={t("initialBalance")}
              value={form.initialBalance}
              onChangeText={(value) => set("initialBalance", value)}
              placeholder="0,00"
              keyboardType="decimal-pad"
              hint={form.parentId ? t("initialBalanceHelp") : t("initialBalanceDefaultPocketHelp")}
            />
            <Text variant="small" tone="secondary" style={{ fontWeight: "600" }}>
              {t("sourceQuestion")}
            </Text>
            <ChipRow>
              <Chip label={t("sourceManual")} selected={form.source === "manual"} onPress={() => set("source", "manual")} />
              <Chip label={t("sourceBank")} selected={form.source === "bank"} onPress={() => set("source", "bank")} />
            </ChipRow>
            <Text variant="caption" tone="muted">
              {form.source === "bank" ? t("sourceBankHelp") : t("sourceManualHelp")}
            </Text>
          </Card>
        )}

        <Card>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={{ fontWeight: "600" }}>{t("liquid")}</Text>
              <Text variant="caption" tone="muted">
                {t("liquidHelp")}
              </Text>
            </View>
            <Switch
              value={form.liquid}
              onValueChange={(value) => set("liquid", value)}
              trackColor={{ true: palette.accent }}
            />
          </View>
          <Field
            label={tCommon("note")}
            value={form.note}
            onChangeText={(value) => set("note", value)}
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
        <Button title={tCommon("cancel")} variant="ghost" onPress={() => router.back()} />
      </Screen>
    </>
  );
}
