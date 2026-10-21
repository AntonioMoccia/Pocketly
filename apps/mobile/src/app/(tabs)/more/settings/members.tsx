/**
 * Membri e inviti, come la scheda del sito: chi accede con quale ruolo,
 * rimozione e inviti (solo per l'owner). Il link di invito si mostra una
 * volta sola: nel database resta solo l'hash del token.
 */
import { useState } from "react";
import { Alert, Platform, Text as RNText, View } from "react-native";
import * as Clipboard from "expo-clipboard";
import { Stack } from "expo-router";
import { useTranslations } from "use-intl";
import { formatDate } from "@pocketly/domain/date";
import { useAction, useInvites, useMembers, useRefreshAll, type MemberRow } from "@/data/queries";
import { api, ApiError } from "@/lib/api";
import { useMe } from "@/lib/session";
import { webUrl } from "@/lib/web";
import { radius, space, usePalette } from "@/lib/theme";
import {
  Badge,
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

type Role = MemberRow["role"];
const INVITE_ROLES: Role[] = ["member", "viewer", "owner"];

export default function MembersScreen() {
  const t = useTranslations("settings");
  const tCommon = useTranslations("common");
  const me = useMe();
  const refresh = useRefreshAll();
  const message = useErrorMessage();
  const members = useMembers();
  const invites = useInvites(me.isOwner);

  const remove = useAction((memberId: string) =>
    api.delete(`/household/members/${encodeURIComponent(memberId)}`),
  );
  const revoke = useAction((inviteId: string) =>
    api.delete(`/household/invites/${encodeURIComponent(inviteId)}`),
  );

  if (members.error && !members.data) return <ErrorView error={members.error} onRetry={refresh} />;
  if (!members.data) return <Loading />;

  /** Chiede conferma prima di un'azione che non si annulla, come il sito. */
  function askConfirm(title: string, question: string, label: string, run: () => void) {
    Alert.alert(title, question, [
      { text: tCommon("cancel"), style: "cancel" },
      { text: label, style: "destructive", onPress: run },
    ]);
  }

  function fail(error: unknown) {
    Alert.alert(
      t("members"),
      error instanceof ApiError && error.code === "lastOwner" ? t("lastOwner") : message(error),
    );
  }

  return (
    <>
      <Stack.Screen options={{ title: t("members"), headerLargeTitleEnabled: false }} />
      <Screen refreshing={members.isRefetching} onRefresh={refresh}>
        <Text variant="small" tone="secondary">
          {t("membersDesc")}
        </Text>
        <Card style={{ gap: 0 }}>
          {members.data.map((member, index) => (
            <View key={member.id}>
              {index > 0 ? <Divider /> : null}
              <ListRow
                title={member.name}
                subtitle={member.email}
                right={
                  <View style={{ flexDirection: "row", alignItems: "center", gap: space.sm }}>
                    <Badge
                      label={t(`roles.${member.role}`)}
                      tone={member.role === "owner" ? "warning" : "soft"}
                    />
                    {me.isOwner && member.userId !== me.user.id ? (
                      <Button
                        title={t("removeMember")}
                        variant="ghost"
                        size="sm"
                        disabled={remove.isPending}
                        onPress={() =>
                          askConfirm(member.name, t("removeMemberQuestion"), t("removeMember"), () =>
                            void remove.mutateAsync(member.id).catch(fail),
                          )
                        }
                      />
                    ) : null}
                  </View>
                }
              />
            </View>
          ))}
        </Card>

        {me.isOwner ? (
          <>
            <InviteForm />
            {invites.data && invites.data.length > 0 ? (
              <Card style={{ gap: 0 }}>
                <Text variant="subheading">{t("invitePending")}</Text>
                {invites.data.map((invite, index) => (
                  <View key={invite.id}>
                    {index > 0 ? <Divider /> : null}
                    <ListRow
                      title={invite.email ?? t(`roles.${invite.role}`)}
                      subtitle={t("expiresOn", {
                        date: formatDate(invite.expiresAt.slice(0, 10), me.locale),
                      })}
                      right={
                        <Button
                          title={t("inviteRevoke")}
                          variant="ghost"
                          size="sm"
                          disabled={revoke.isPending}
                          onPress={() =>
                            askConfirm(
                              invite.email ?? t(`roles.${invite.role}`),
                              t("inviteRevokeQuestion"),
                              t("inviteRevoke"),
                              () => void revoke.mutateAsync(invite.id).catch(fail),
                            )
                          }
                        />
                      }
                    />
                  </View>
                ))}
              </Card>
            ) : null}
          </>
        ) : null}
      </Screen>
    </>
  );
}

function InviteForm() {
  const t = useTranslations("settings");
  const tCommon = useTranslations("common");
  const palette = usePalette();
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<Role>("member");
  const [link, setLink] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [copied, setCopied] = useState(false);

  const create = useAction((input: { role: Role; email: string | null }) =>
    api.post<{ token: string; expiresAt: string }>("/household/invites", input),
  );

  async function submit() {
    setFailed(false);
    try {
      const invite = await create.mutateAsync({ role, email: email.trim() || null });
      setLink(webUrl(`/signup?invite=${invite.token}`));
      setCopied(false);
    } catch {
      setFailed(true);
    }
  }

  return (
    <Card tone="soft">
      <Text variant="subheading">{t("invite")}</Text>
      <Field
        label={t("email")}
        placeholder={t("emailOptional")}
        value={email}
        onChangeText={setEmail}
        keyboardType="email-address"
        autoCapitalize="none"
        autoCorrect={false}
      />
      <View style={{ gap: 6 }}>
        <Text variant="small" tone="secondary" style={{ fontWeight: "600" }}>
          {t("role")}
        </Text>
        <ChipRow>
          {INVITE_ROLES.map((value) => (
            <Chip
              key={value}
              label={t(`roles.${value}`)}
              selected={role === value}
              onPress={() => setRole(value)}
            />
          ))}
        </ChipRow>
      </View>
      <Button
        title={create.isPending ? tCommon("saving") : t("createInvite")}
        loading={create.isPending}
        onPress={() => void submit()}
      />

      {link ? (
        <View
          style={{
            backgroundColor: palette.surface1,
            borderRadius: radius.field,
            padding: space.md,
            gap: space.sm,
          }}
        >
          <Text variant="caption" tone="secondary" style={{ fontWeight: "700" }}>
            {t("inviteLink")}
          </Text>
          <RNText selectable style={{ color: palette.ink, fontFamily: Platform.OS === "ios" ? "Courier" : "monospace", fontSize: 13 }}>
            {link}
          </RNText>
          <Button
            title={copied ? t("inviteCopied") : t("inviteCopy")}
            variant="secondary"
            size="sm"
            onPress={() =>
              void Clipboard.setStringAsync(link)
                .then(() => setCopied(true))
                // Senza appunti resta la selezione manuale del testo, come sul sito.
                .catch(() => undefined)
            }
          />
          <Text variant="caption" tone="muted">
            {t("inviteLinkHelp")}
          </Text>
        </View>
      ) : null}

      {failed ? <Text tone="critical">{tCommon("error")}</Text> : null}
    </Card>
  );
}
