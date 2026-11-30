import Link from "next/link";

/**
 * Pagine pubbliche di testo (privacy, termini): leggibili senza accesso,
 * anche da chi arriva dalla schermata di consenso della banca.
 */
export default function LegalLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-dvh px-4 py-10">
      <article className="mx-auto max-w-2xl space-y-5 text-[15px] leading-relaxed text-ink-secondary [&_h1]:text-2xl [&_h1]:font-bold [&_h1]:text-ink [&_h2]:pt-2 [&_h2]:text-lg [&_h2]:font-bold [&_h2]:text-ink [&_a]:font-semibold [&_a]:text-accent [&_a:hover]:underline [&_ul]:list-disc [&_ul]:space-y-1 [&_ul]:pl-5">
        <Link href="/" className="text-sm">
          Pocketly
        </Link>
        {children}
      </article>
    </div>
  );
}
