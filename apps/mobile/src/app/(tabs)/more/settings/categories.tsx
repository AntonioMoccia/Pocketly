/**
 * Albero delle categorie, come sul sito: raggruppate per tipo, le
 * sottocategorie sotto la madre. Una sottocategoria la cui madre manca o e
 * di un altro tipo si mostra al primo livello, cosi non sparisce dalla lista.
 * Un livello solo: la madre e una categoria di primo livello dello stesso
 * tipo, e una categoria con figlie non puo diventare figlia a sua volta.
 */
import { useState } from "react";
import { Alert, View } from "react-native";
import { Stack } from "expo-router";
import { useTranslations } from "use-intl";
import {
  useAction,
  useCategories,
  useEnvelopes,
  useRefreshAll,
  type CategoryRow,
  type EnvelopeRow,
} from "@/data/queries";
import { api } from "@/lib/api";
import { useMe } from "@/lib/session";
import { space } from "@/lib/theme";
import { Picker, type PickerOption } from "@/components/picker";
import {
  Button,
  Card,
  Chip,
  ChipRow,
  Divider,
  ErrorView,
  Field,
  Loading,
  Screen,
  Text,
  useErrorMessage,
} from "@/components/ui";

type Kind = CategoryRow["kind"];
const KINDS: Kind[] = ["expense", "income", "transfer"];

const collator = new Intl.Collator(undefined, { sensitivity: "base", numeric: true });

/**
 * Pocket raggruppati per conto principale, nell'ordine del selettore del
 * sito: conti in ordine alfabetico, prima la busta del conto e poi i suoi
 * Pocket.
 */
function envelopeOptions(envelopes: EnvelopeRow[]): PickerOption[] {
  return [...envelopes]
    .sort(
      (a, b) =>
        collator.compare(a.mainAccountName, b.mainAccountName) ||
        Number(b.name === b.mainAccountName) - Number(a.name === a.mainAccountName) ||
        collator.compare(a.name, b.name),
    )
    .map((envelope) => ({ value: envelope.id, label: envelope.name, group: envelope.mainAccountName }));
}

export default function CategoriesScreen() {
  const t = useTranslations("settings");
  const me = useMe();
  const refresh = useRefreshAll();
  const message = useErrorMessage();
  const categories = useCategories();
  const envelopes = useEnvelopes();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);

  const remove = useAction((categoryId: string) =>
    api.delete(`/categories/${encodeURIComponent(categoryId)}`),
  );

  if (categories.error && !categories.data) {
    return <ErrorView error={categories.error} onRetry={refresh} />;
  }
  if (!categories.data || !envelopes.data) return <Loading />;

  const list = categories.data;
  const readOnly = me.role === "viewer";
  const options = envelopeOptions(envelopes.data);
  const envelopeById = new Map(envelopes.data.map((envelope) => [envelope.id, envelope.name]));
  const byId = new Map(list.map((category) => [category.id, category]));
  const isRoot = (category: CategoryRow) => {
    const parent = category.parentId ? byId.get(category.parentId) : undefined;
    return !parent || parent.kind !== category.kind || parent.id === category.id;
  };

  function confirmDelete(category: CategoryRow) {
    Alert.alert(category.name, t("categoryDeleteQuestion"), [
      { text: t("categoryCancel"), style: "cancel" },
      {
        text: t("categoryDelete"),
        style: "destructive",
        onPress: () =>
          void remove
            .mutateAsync(category.id)
            .catch((error: unknown) => Alert.alert(t("categories"), message(error))),
      },
    ]);
  }

  return (
    <>
      <Stack.Screen options={{ title: t("categories"), headerLargeTitleEnabled: false }} />
      <Screen refreshing={categories.isRefetching} onRefresh={refresh}>
        <Text variant="small" tone="secondary">
          {t("categoriesDesc")}
        </Text>

        {list.length === 0 ? (
          <Text variant="small" tone="muted">
            {t("categoriesEmpty")}
          </Text>
        ) : null}

        {KINDS.map((kind) => {
          const roots = list.filter((category) => category.kind === kind && isRoot(category));
          if (roots.length === 0) return null;
          const ordered = roots.flatMap((root) => [
            root,
            ...list.filter((child) => child.parentId === root.id && !isRoot(child)),
          ]);
          return (
            <Card key={kind} style={{ gap: 0 }}>
              <Text variant="eyebrow" tone="muted">
                {t(`categoryKinds.${kind}`)}
              </Text>
              {ordered.map((category, index) => (
                <View key={category.id}>
                  {index > 0 ? <Divider /> : null}
                  {editingId === category.id ? (
                    <View style={{ paddingVertical: space.md }}>
                      <CategoryForm
                        category={category}
                        categories={list}
                        envelopes={options}
                        onDone={() => setEditingId(null)}
                      />
                    </View>
                  ) : (
                    <View
                      style={{
                        flexDirection: "row",
                        alignItems: "center",
                        gap: space.sm,
                        paddingVertical: space.md,
                        paddingLeft: isRoot(category) ? 0 : space.xl,
                      }}
                    >
                      <View style={{ flex: 1, gap: 2 }}>
                        <Text numberOfLines={1}>
                          {isRoot(category) ? null : <Text tone="muted">↳ </Text>}
                          {category.name}
                        </Text>
                        {category.defaultEnvelopeId ? (
                          <Text variant="caption" tone="muted" numberOfLines={1}>
                            {t("categoryEnvelopeOf", {
                              envelope: envelopeById.get(category.defaultEnvelopeId) ?? "—",
                            })}
                          </Text>
                        ) : null}
                      </View>
                      {readOnly ? null : (
                        <>
                          <Button
                            title={t("categoryEdit")}
                            variant="ghost"
                            size="sm"
                            onPress={() => {
                              setAdding(false);
                              setEditingId(category.id);
                            }}
                          />
                          <Button
                            title={t("categoryDelete")}
                            variant="ghost"
                            size="sm"
                            disabled={remove.isPending}
                            onPress={() => confirmDelete(category)}
                          />
                        </>
                      )}
                    </View>
                  )}
                </View>
              ))}
            </Card>
          );
        })}

        {readOnly ? null : adding ? (
          <Card>
            <CategoryForm categories={list} envelopes={options} onDone={() => setAdding(false)} />
          </Card>
        ) : (
          <Button
            title={t("categoryAdd")}
            variant="secondary"
            onPress={() => {
              setEditingId(null);
              setAdding(true);
            }}
          />
        )}
        {readOnly ? null : (
          <Text variant="caption" tone="muted">
            {t("categoriesHelp")}
          </Text>
        )}
      </Screen>
    </>
  );
}

function CategoryForm({
  category,
  categories,
  envelopes,
  onDone,
}: {
  category?: CategoryRow;
  categories: CategoryRow[];
  envelopes: PickerOption[];
  onDone: () => void;
}) {
  const t = useTranslations("settings");
  const tCommon = useTranslations("common");
  const [name, setName] = useState(category?.name ?? "");
  const [kind, setKind] = useState<Kind>(category?.kind ?? "expense");
  const [envelopeId, setEnvelopeId] = useState<string | null>(category?.defaultEnvelopeId ?? null);
  const [failed, setFailed] = useState(false);

  const parentsOf = (value: Kind) =>
    categories.filter(
      (candidate) =>
        candidate.kind === value && candidate.parentId === null && candidate.id !== category?.id,
    );
  const initialParent = (value: Kind) =>
    category?.parentId && parentsOf(value).some((parent) => parent.id === category.parentId)
      ? category.parentId
      : null;
  const [parentId, setParentId] = useState<string | null>(initialParent(kind));

  const hasChildren = category
    ? categories.some((candidate) => candidate.parentId === category.id)
    : false;
  const parents = parentsOf(kind);

  const save = useAction(
    (input: { name: string; kind: Kind; parentId: string | null; defaultEnvelopeId: string | null }) =>
      category
        ? api.put<{ id: string }>(`/categories/${encodeURIComponent(category.id)}`, input)
        : api.post<{ id: string }>("/categories", input),
  );

  async function submit() {
    setFailed(false);
    try {
      await save.mutateAsync({
        name: name.trim(),
        kind,
        parentId: hasChildren ? null : parentId,
        defaultEnvelopeId: envelopeId,
      });
      onDone();
    } catch {
      setFailed(true);
    }
  }

  return (
    <View style={{ gap: space.md }}>
      <Field
        label={tCommon("name")}
        value={name}
        onChangeText={setName}
        maxLength={60}
        autoFocus
      />
      <View style={{ gap: 6 }}>
        <Text variant="small" tone="secondary" style={{ fontWeight: "600" }}>
          {t("categoryKind")}
        </Text>
        <ChipRow>
          {KINDS.map((value) => (
            <Chip
              key={value}
              label={t(`categoryKinds.${value}`)}
              selected={kind === value}
              onPress={() => {
                setKind(value);
                setParentId(initialParent(value));
              }}
            />
          ))}
        </ChipRow>
      </View>
      <Picker
        label={t("categoryParent")}
        value={hasChildren ? null : parentId}
        options={parents.map((parent) => ({ value: parent.id, label: parent.name }))}
        onChange={setParentId}
        allowNone
        noneLabel={t("categoryNoParent")}
        placeholder={t("categoryNoParent")}
        disabled={hasChildren}
      />
      <View style={{ gap: 6 }}>
        <Picker
          label={t("categoryEnvelope")}
          value={envelopeId}
          options={envelopes}
          onChange={setEnvelopeId}
          allowNone
          noneLabel={tCommon("none")}
          placeholder={tCommon("none")}
        />
        <Text variant="caption" tone="muted">
          {t("categoryEnvelopeHelp")}
        </Text>
      </View>

      {failed ? <Text tone="critical">{tCommon("error")}</Text> : null}

      <View style={{ flexDirection: "row", gap: space.sm }}>
        <Button
          title={save.isPending ? tCommon("saving") : category ? tCommon("save") : tCommon("create")}
          size="sm"
          loading={save.isPending}
          disabled={name.trim().length === 0}
          onPress={() => void submit()}
        />
        <Button title={tCommon("cancel")} variant="ghost" size="sm" onPress={onDone} />
      </View>
    </View>
  );
}
