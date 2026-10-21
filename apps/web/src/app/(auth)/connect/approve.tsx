"use client";

/**
 * "Consenti": un form vero verso `/connect/approve`, che risponde con un
 * redirect all'app. Niente rimando da JavaScript: vedi la route.
 */
import { useState } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui";

export function ApproveButton(props: {
  challenge: string;
  redirect: string;
  device: string;
  failed?: boolean;
}) {
  const t = useTranslations("connect");
  const [pending, setPending] = useState(false);

  return (
    <form method="post" action="/connect/approve" onSubmit={() => setPending(true)}>
      <input type="hidden" name="challenge" value={props.challenge} />
      <input type="hidden" name="redirect" value={props.redirect} />
      <input type="hidden" name="device" value={props.device} />
      <Button type="submit" size="lg" className="w-full" disabled={pending}>
        {pending ? t("approving") : t("approve")}
      </Button>
      {props.failed && !pending ? (
        <p className="mt-2 text-sm font-medium text-critical" role="alert">
          {t("failed")}
        </p>
      ) : null}
    </form>
  );
}
