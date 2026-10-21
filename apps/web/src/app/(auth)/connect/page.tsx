/**
 * "Consenti l'accesso all'app": la pagina che l'app mobile apre nel browser,
 * come fa Nextcloud. Chi non e ancora entrato passa dal login e torna qui;
 * poi conferma e il sito rimanda all'app un codice monouso.
 */
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { getSession } from "@/lib/session";
import { appRedirect, connectPath, parseConnectRequest } from "@/lib/app-connect";
import { Card } from "@/components/ui";
import { ApproveButton } from "./approve";

export const dynamic = "force-dynamic";
export const metadata = { title: "Collega l'app" };

export default async function ConnectPage({
  searchParams,
}: {
  searchParams: Promise<{ challenge?: string; redirect?: string; device?: string; failed?: string }>;
}) {
  const t = await getTranslations("connect");
  const params = await searchParams;
  const request = parseConnectRequest(params);
  if (!request) {
    return (
      <Card className="p-6">
        <h1 className="text-xl font-bold text-ink">{t("invalidTitle")}</h1>
        <p className="mt-2 text-sm text-ink-secondary">{t("invalidDesc")}</p>
      </Card>
    );
  }

  const session = await getSession();
  if (!session?.user) {
    redirect(connectPath(request).replace("/connect?", "/connect/login?"));
  }

  return (
    <Card className="p-6">
      <h1 className="text-xl font-bold text-ink">{t("title")}</h1>
      <p className="mt-2 text-sm text-ink-secondary">
        {t("description", { device: request.device, email: session.user.email })}
      </p>
      <ul className="mt-4 space-y-1.5 text-sm text-ink-secondary">
        <li>· {t("canRead")}</li>
        <li>· {t("canRevoke")}</li>
      </ul>
      <div className="mt-5 space-y-2">
        <ApproveButton
          challenge={request.challenge}
          redirect={request.redirect}
          device={request.device}
          failed={params.failed === "1"}
        />
        <a
          href={appRedirect(request.redirect, { error: "denied" })}
          className="block rounded-full border border-border-strong px-5 py-3 text-center font-semibold text-ink hover:bg-surface-2"
        >
          {t("deny")}
        </a>
      </div>
      <p className="mt-4 text-xs text-ink-muted">{t("notYou")}</p>
    </Card>
  );
}
