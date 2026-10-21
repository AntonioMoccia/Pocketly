/**
 * Primitive di interfaccia dell'app, sullo stesso design del sito: schede
 * morbide, pulsanti a pillola, campi caldi, importi in cifre tabulari.
 */
import type { ReactNode } from "react";
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text as RNText,
  TextInput,
  View,
} from "react-native";
import type { StyleProp, TextInputProps, TextStyle, ViewStyle } from "react-native";
import { SymbolView } from "expo-symbols";
import type { SFSymbol } from "expo-symbols";
import { useTranslations } from "use-intl";
import { formatMoney } from "@pocketly/domain/money";
import { radius, space, usePalette, type Palette } from "@/lib/theme";
import { ApiError } from "@/lib/api";

// ---------------------------------------------------------------------------
// Testo
// ---------------------------------------------------------------------------

type TextVariant = "title" | "heading" | "subheading" | "body" | "small" | "caption" | "eyebrow";

const textVariants: Record<TextVariant, TextStyle> = {
  title: { fontSize: 30, fontWeight: "800", letterSpacing: -0.5 },
  heading: { fontSize: 20, fontWeight: "700" },
  subheading: { fontSize: 16, fontWeight: "700" },
  body: { fontSize: 16 },
  small: { fontSize: 14 },
  caption: { fontSize: 12 },
  eyebrow: { fontSize: 12, fontWeight: "700", letterSpacing: 0.8, textTransform: "uppercase" },
};

type Tone = "ink" | "secondary" | "muted" | "accent" | "good" | "warning" | "critical" | "onAccent";

function toneColor(palette: Palette, tone: Tone): string {
  switch (tone) {
    case "secondary":
      return palette.inkSecondary;
    case "muted":
      return palette.inkMuted;
    case "accent":
      return palette.accent;
    case "good":
      return palette.good;
    case "warning":
      return palette.warning;
    case "critical":
      return palette.critical;
    case "onAccent":
      return palette.onAccent;
    default:
      return palette.ink;
  }
}

export function Text({
  variant = "body",
  tone = "ink",
  numeric,
  style,
  children,
  numberOfLines,
}: {
  variant?: TextVariant;
  tone?: Tone;
  numeric?: boolean;
  style?: StyleProp<TextStyle>;
  children: ReactNode;
  numberOfLines?: number;
}) {
  const palette = usePalette();
  return (
    <RNText
      numberOfLines={numberOfLines}
      style={[
        textVariants[variant],
        { color: toneColor(palette, tone) },
        numeric && { fontVariant: ["tabular-nums"] },
        style,
      ]}
    >
      {children}
    </RNText>
  );
}

/** Importo in valuta, verde se positivo quando `signed`. */
export function Money({
  cents,
  currency,
  locale,
  signed,
  compact,
  variant = "body",
  tone,
  style,
}: {
  cents: number;
  currency: string;
  locale: string;
  signed?: boolean;
  compact?: boolean;
  variant?: TextVariant;
  tone?: Tone;
  style?: StyleProp<TextStyle>;
}) {
  const resolved: Tone = tone ?? (signed && cents > 0 ? "good" : "ink");
  return (
    <Text variant={variant} tone={resolved} numeric style={[{ fontWeight: "700" }, style]}>
      {formatMoney(cents, currency, locale, { showSign: signed, compact })}
    </Text>
  );
}

// ---------------------------------------------------------------------------
// Contenitori
// ---------------------------------------------------------------------------

/**
 * Schermata scorrevole con "tira per aggiornare". Lo ScrollView e il primo
 * figlio: cosi i titoli grandi dello Stack nativo si comprimono scorrendo.
 */
export function Screen({
  children,
  refreshing,
  onRefresh,
  contentStyle,
}: {
  children: ReactNode;
  refreshing?: boolean;
  onRefresh?: () => void;
  contentStyle?: StyleProp<ViewStyle>;
}) {
  const palette = usePalette();
  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: palette.surface }}
      contentInsetAdjustmentBehavior="automatic"
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={[styles.screen, contentStyle]}
      refreshControl={
        onRefresh ? (
          <RefreshControl
            refreshing={Boolean(refreshing)}
            onRefresh={onRefresh}
            tintColor={palette.accent}
          />
        ) : undefined
      }
    >
      {children}
    </ScrollView>
  );
}

type CardTone = "plain" | "soft" | "accent" | "good" | "warning";

export function Card({
  children,
  tone = "plain",
  style,
  onPress,
}: {
  children: ReactNode;
  tone?: CardTone;
  style?: StyleProp<ViewStyle>;
  onPress?: () => void;
}) {
  const palette = usePalette();
  const background: Record<CardTone, string> = {
    plain: palette.surface1,
    soft: palette.surface2,
    accent: palette.surface3,
    good: palette.goodSoft,
    warning: palette.warningSoft,
  };
  const base: ViewStyle = {
    backgroundColor: background[tone],
    borderColor: tone === "plain" ? palette.border : "transparent",
    borderWidth: StyleSheet.hairlineWidth * 2,
    borderRadius: radius.card,
    padding: space.lg,
    gap: space.md,
  };
  if (!onPress) return <View style={[base, style]}>{children}</View>;
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [base, pressed && { opacity: 0.75 }, style]}>
      {children}
    </Pressable>
  );
}

export function Section({
  title,
  action,
  children,
}: {
  title: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <View style={{ gap: space.sm }}>
      <View style={styles.sectionHeader}>
        <Text variant="eyebrow" tone="muted">
          {title}
        </Text>
        {action}
      </View>
      {children}
    </View>
  );
}

/** Riga di una lista, toccabile, con freccia se porta altrove. */
export function ListRow({
  title,
  subtitle,
  right,
  left,
  onPress,
  chevron = Boolean(onPress),
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  right?: ReactNode;
  left?: ReactNode;
  onPress?: () => void;
  chevron?: boolean;
}) {
  const palette = usePalette();
  const content = (
    <>
      {left}
      <View style={{ flex: 1, gap: 2 }}>
        {typeof title === "string" ? (
          <Text variant="body" numberOfLines={1} style={{ fontWeight: "600" }}>
            {title}
          </Text>
        ) : (
          title
        )}
        {typeof subtitle === "string" ? (
          <Text variant="small" tone="muted" numberOfLines={1}>
            {subtitle}
          </Text>
        ) : (
          subtitle
        )}
      </View>
      {right}
      {chevron ? <Icon name="chevron.right" size={14} color={palette.inkMuted} fallback="›" /> : null}
    </>
  );
  if (!onPress) return <View style={styles.row}>{content}</View>;
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.row, pressed && { opacity: 0.6 }]}>
      {content}
    </Pressable>
  );
}

export function Divider() {
  const palette = usePalette();
  return <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: palette.border }} />;
}

/** Icona SF Symbols su iOS, con un ripiego testuale altrove. */
export function Icon({
  name,
  size = 18,
  color,
  fallback = "•",
}: {
  name: SFSymbol;
  size?: number;
  color?: string;
  fallback?: string;
}) {
  const palette = usePalette();
  return (
    <SymbolView
      name={name}
      size={size}
      tintColor={color ?? palette.ink}
      fallback={<RNText style={{ color: color ?? palette.ink, fontSize: size }}>{fallback}</RNText>}
    />
  );
}

// ---------------------------------------------------------------------------
// Azioni e campi
// ---------------------------------------------------------------------------

type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";

export function Button({
  title,
  onPress,
  variant = "primary",
  disabled,
  loading,
  size = "md",
  style,
}: {
  title: string;
  onPress: () => void;
  variant?: ButtonVariant;
  disabled?: boolean;
  loading?: boolean;
  size?: "sm" | "md";
  style?: StyleProp<ViewStyle>;
}) {
  const palette = usePalette();
  const colors: Record<ButtonVariant, { bg: string; fg: string; border: string }> = {
    primary: { bg: palette.accent, fg: palette.onAccent, border: palette.accent },
    secondary: { bg: palette.surface1, fg: palette.ink, border: palette.border },
    ghost: { bg: "transparent", fg: palette.accent, border: "transparent" },
    danger: { bg: palette.critical, fg: palette.onAccent, border: palette.critical },
  };
  const tone = colors[variant];
  const inactive = disabled || loading;
  return (
    <Pressable
      accessibilityRole="button"
      disabled={inactive}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        size === "sm" && styles.buttonSm,
        { backgroundColor: tone.bg, borderColor: tone.border },
        inactive && { opacity: 0.55 },
        pressed && { opacity: 0.8 },
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={tone.fg} />
      ) : (
        <RNText style={[styles.buttonText, size === "sm" && { fontSize: 14 }, { color: tone.fg }]}>
          {title}
        </RNText>
      )}
    </Pressable>
  );
}

export function Field({
  label,
  hint,
  error,
  style,
  ...props
}: TextInputProps & { label?: string; hint?: string; error?: string | null }) {
  const palette = usePalette();
  return (
    <View style={{ gap: 6 }}>
      {label ? (
        <Text variant="small" tone="secondary" style={{ fontWeight: "600" }}>
          {label}
        </Text>
      ) : null}
      <TextInput
        placeholderTextColor={palette.inkMuted}
        style={[
          styles.field,
          {
            backgroundColor: palette.surface1,
            borderColor: error ? palette.critical : palette.borderStrong,
            color: palette.ink,
          },
          style,
        ]}
        {...props}
      />
      {error ? (
        <Text variant="caption" tone="critical">
          {error}
        </Text>
      ) : hint ? (
        <Text variant="caption" tone="muted">
          {hint}
        </Text>
      ) : null}
    </View>
  );
}

/** Pillola selezionabile, per filtri e scelte brevi. */
export function Chip({
  label,
  selected,
  onPress,
}: {
  label: string;
  selected?: boolean;
  onPress: () => void;
}) {
  const palette = usePalette();
  return (
    <Pressable
      onPress={onPress}
      style={[
        styles.chip,
        {
          backgroundColor: selected ? palette.ink : palette.surface1,
          borderColor: selected ? palette.ink : palette.border,
        },
      ]}
    >
      <RNText style={{ color: selected ? palette.surface : palette.inkSecondary, fontWeight: "600" }}>
        {label}
      </RNText>
    </Pressable>
  );
}

export function ChipRow({ children }: { children: ReactNode }) {
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={{ gap: space.sm }}
    >
      {children}
    </ScrollView>
  );
}

export function Badge({
  label,
  tone = "soft",
}: {
  label: string;
  tone?: "soft" | "good" | "warning" | "critical";
}) {
  const palette = usePalette();
  const map = {
    soft: { bg: palette.surface2, fg: palette.inkSecondary },
    good: { bg: palette.goodSoft, fg: palette.good },
    warning: { bg: palette.warningSoft, fg: palette.warning },
    critical: { bg: palette.criticalSoft, fg: palette.critical },
  } as const;
  return (
    <View style={[styles.badge, { backgroundColor: map[tone].bg }]}>
      <RNText style={{ color: map[tone].fg, fontSize: 12, fontWeight: "700" }}>{label}</RNText>
    </View>
  );
}

export function Progress({
  ratio,
  tone = "accent",
}: {
  ratio: number;
  tone?: "accent" | "good" | "warning" | "critical";
}) {
  const palette = usePalette();
  const color =
    tone === "good"
      ? palette.good
      : tone === "warning"
        ? palette.warning
        : tone === "critical"
          ? palette.critical
          : palette.accent;
  const width = `${Math.max(0, Math.min(1, ratio)) * 100}%` as const;
  return (
    <View style={[styles.progress, { backgroundColor: palette.surface2 }]}>
      <View style={{ width, backgroundColor: color, height: "100%", borderRadius: radius.pill }} />
    </View>
  );
}

// ---------------------------------------------------------------------------
// Stati
// ---------------------------------------------------------------------------

export function Notice({
  tone = "soft",
  title,
  children,
  action,
}: {
  tone?: "soft" | "good" | "warning" | "critical";
  title?: string;
  children?: ReactNode;
  action?: ReactNode;
}) {
  const palette = usePalette();
  const bg = {
    soft: palette.surface2,
    good: palette.goodSoft,
    warning: palette.warningSoft,
    critical: palette.criticalSoft,
  }[tone];
  return (
    <View style={[styles.notice, { backgroundColor: bg }]}>
      {title ? <Text variant="subheading">{title}</Text> : null}
      {typeof children === "string" ? (
        <Text variant="small" tone="secondary">
          {children}
        </Text>
      ) : (
        children
      )}
      {action}
    </View>
  );
}

export function Loading() {
  const palette = usePalette();
  return (
    <View style={[styles.center, { backgroundColor: palette.surface }]}>
      <ActivityIndicator color={palette.accent} />
    </View>
  );
}

export function Empty({
  title,
  description,
  action,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <View style={{ alignItems: "center", gap: space.sm, paddingVertical: space.xl }}>
      <Text variant="subheading" style={{ textAlign: "center" }}>
        {title}
      </Text>
      {description ? (
        <Text variant="small" tone="muted" style={{ textAlign: "center" }}>
          {description}
        </Text>
      ) : null}
      {action}
    </View>
  );
}

/** Messaggio d'errore leggibile per un errore dell'API. */
export function useErrorMessage() {
  const t = useTranslations();
  return (error: unknown): string => {
    if (error instanceof ApiError) {
      if (error.code === "network") return t("mobile.errors.network");
      if (error.code === "invalidCredentials") return t("mobile.errors.invalidCredentials");
      if (error.code === "tooManyAttempts") return t("mobile.errors.tooManyAttempts");
      if (error.code === "invalidTwoFactorCode") return t("mobile.errors.invalidCode");
      // Errori di dominio: le stesse frasi del sito (`domainKey` in apps/web/src/lib/actions.ts).
      const key = DOMAIN_KEYS[error.code];
      if (key && t.has(key)) return t(key);
      if (error.status === 403) return t("mobile.errors.forbidden");
      if (error.status === 404) return t("errors.notFound");
    }
    return t("mobile.errors.generic");
  };
}

/** Codice d'errore dell'API -> chiave del messaggio, come sul sito. */
const DOMAIN_KEYS: Record<string, string> = {
  invalidCurrency: "errors.invalidCurrency",
  accountNotFound: "errors.accountNotFound",
  cycleNotAllowed: "errors.cycleNotAllowed",
  pocketOfPocketCurrency: "errors.pocketOfPocketCurrency",
  futureDate: "balances.futureDate",
  nestedPocket: "errors.nestedPocket",
  defaultPocketLocked: "errors.defaultPocketLocked",
  accountHasPockets: "errors.accountHasPockets",
  pocketNeedsAccount: "errors.pocketNeedsAccount",
  lastOwner: "settings.lastOwner",
  alreadySplit: "payday.alreadySplit",
  bankNotConfigured: "bank.notConfigured",
  bankNotFound: "bank.notFound",
  bankStateInvalid: "bank.stateInvalid",
  bankNoAccounts: "bank.callbackErrors.bankNoAccounts",
  bankLinkPocket: "bank.linkPocket",
  bankLinkCurrency: "bank.linkCurrency",
  bankLinkTaken: "bank.linkTaken",
  bank_rate_limited: "bank.rateLimited",
  bank_consent_expired: "bank.consentExpired",
  bank_unauthorized: "bank.providerUnauthorized",
  bank_upstream: "bank.providerDown",
  validation: "errors.validation",
  importColumns: "import.columnsMissing",
  multiple_remainder: "templates.issues.multiple_remainder",
  missing_envelope: "templates.issues.missing_envelope",
  negative_value: "templates.issues.negative_value",
  no_lines: "templates.issues.no_lines",
};

export function ErrorView({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const t = useTranslations("mobile");
  const message = useErrorMessage();
  const palette = usePalette();
  return (
    <View
      style={[styles.center, { backgroundColor: palette.surface, padding: space.xl, gap: space.md }]}
    >
      <Text variant="subheading" style={{ textAlign: "center" }}>
        {message(error)}
      </Text>
      {onRetry ? <Button title={t("retry")} variant="secondary" onPress={onRetry} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { padding: space.lg, gap: space.lg, paddingBottom: 120 },
  sectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 4,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    paddingVertical: space.md,
    minHeight: 48,
  },
  button: {
    minHeight: 48,
    borderRadius: radius.pill,
    paddingHorizontal: 22,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
  },
  buttonSm: { minHeight: 36, paddingHorizontal: 14 },
  buttonText: { fontSize: 16, fontWeight: "700" },
  field: {
    borderWidth: 1,
    borderRadius: radius.field,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 16,
  },
  chip: { borderWidth: 1, borderRadius: radius.pill, paddingHorizontal: 14, paddingVertical: 8 },
  badge: {
    borderRadius: radius.pill,
    paddingHorizontal: 10,
    paddingVertical: 3,
    alignSelf: "flex-start",
  },
  progress: { height: 8, borderRadius: radius.pill, overflow: "hidden" },
  notice: { borderRadius: radius.card, padding: space.lg, gap: space.sm },
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
});
