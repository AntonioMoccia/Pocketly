"use client";

import { useActionState, useState } from "react";
import { useTranslations } from "next-intl";
import { saveEnvelopeAction } from "@/app/actions/envelopes";
import { idleState } from "@/lib/action-state";
import { Button, Card, Select } from "@/components/ui";

type Envelope = {
  id: string;
  name: string;
  kind: "real" | "virtual";
  accountId: string;
  color: number;
  leftoverPolicy: "accumulate" | "sweep";
  sweepToEnvelopeId: string | null;
};

/**
 * Cosa succede agli avanzi a fine mese: restano nel Pocket o passano a un
 * altro. Si cambia qui, dove si guarda il Pocket.
 */
export function LeftoverForm({
  envelope,
  options,
  canWrite,
}: {
  envelope: Envelope;
  options: { id: string; name: string; mainAccountName: string }[];
  canWrite: boolean;
}) {
  const t = useTranslations("envelopes");
  const tCommon = useTranslations("common");
  const [state, action, pending] = useActionState(saveEnvelopeAction, idleState);
  const [policy, setPolicy] = useState(envelope.leftoverPolicy);
  const targets = options.filter((option) => option.id !== envelope.id);

  return (
    <Card className="p-5">
      <h2 className="text-lg font-bold text-ink">{t("leftoverTitle")}</h2>
      <p className="mt-1 text-sm text-ink-secondary">{t("leftoverDesc")}</p>
      <form action={action} className="mt-3 space-y-3">
        <input type="hidden" name="envelopeId" value={envelope.id} />
        <input type="hidden" name="name" value={envelope.name} />
        <input type="hidden" name="kind" value={envelope.kind} />
        <input type="hidden" name="accountId" value={envelope.accountId} />
        <input type="hidden" name="color" value={envelope.color} />
        <fieldset disabled={!canWrite} className="space-y-3">
          <legend className="sr-only">{t("leftoverTitle")}</legend>
          <Select
            name="leftoverPolicy"
            value={policy}
            onChange={(event) => setPolicy(event.target.value === "sweep" ? "sweep" : "accumulate")}
            aria-label={t("leftoverTitle")}
          >
            <option value="accumulate">{t("leftoverAccumulate")}</option>
            <option value="sweep">{t("leftoverSweep")}</option>
          </Select>
          {policy === "sweep" ? (
            <Select
              name="sweepToEnvelopeId"
              defaultValue={envelope.sweepToEnvelopeId ?? ""}
              required
              aria-label={t("leftoverSweepTo")}
            >
              <option value="" disabled>
                {t("leftoverSweepTo")}
              </option>
              {targets.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.mainAccountName === option.name ? option.name : `${option.name} · ${option.mainAccountName}`}
                </option>
              ))}
            </Select>
          ) : (
            <input type="hidden" name="sweepToEnvelopeId" value="" />
          )}
          {canWrite ? (
            <Button type="submit" variant="secondary" disabled={pending}>
              {pending ? tCommon("saving") : tCommon("save")}
            </Button>
          ) : null}
        </fieldset>
        {state.status === "success" ? (
          <p className="text-sm font-medium text-good" role="status">
            {t("leftoverSaved")}
          </p>
        ) : state.status === "error" ? (
          <p className="text-sm font-medium text-critical" role="alert">
            {tCommon("error")}
          </p>
        ) : null}
      </form>
    </Card>
  );
}
