"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";

/**
 * "← Indietro" che torna davvero alla pagina di prima (il conto da cui si e
 * aperto "Vedi tutti", la lista filtrata da cui si e aperto un movimento).
 * Se la pagina e stata aperta direttamente, va alla pagina di riserva.
 */
export function BackLink({ fallback, label }: { fallback: string; label: string }) {
  const router = useRouter();
  return (
    <Link
      href={fallback}
      onClick={(event) => {
        const sameOrigin = document.referrer.startsWith(window.location.origin);
        if (sameOrigin && window.history.length > 1) {
          event.preventDefault();
          router.back();
        }
      }}
      className="text-sm font-semibold text-accent hover:underline"
    >
      ← {label}
    </Link>
  );
}
