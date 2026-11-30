import Link from "next/link";

export const metadata = { title: "Termini d'uso" };

const CONTACT = "moccia.ant@gmail.com";

export default function TermsPage() {
  return (
    <>
      <h1>Termini d'uso</h1>
      <p>Aggiornati al 1 dicembre 2026.</p>
      <p>
        Pocketly è un'app personale di budgeting gestita da Antonio Moccia. Usandola accetti questi termini; per
        domande scrivi a <a href={`mailto:${CONTACT}`}>{CONTACT}</a>.
      </p>

      <h2>Cosa fa Pocketly</h2>
      <p>
        Ti aiuta a tenere il budget: raccoglie conti, saldi e movimenti, li divide in Pocket e ripartisce le entrate.
        Con il tuo consenso può leggere i conti dalla banca tramite Enable Banking. Non esegue pagamenti né
        spostamenti di denaro: quelli li fai tu dalla tua banca.
      </p>

      <h2>Accesso</h2>
      <p>
        L'accesso è su invito. Tieni riservate le tue credenziali e attiva il secondo fattore: sei responsabile di
        quello che succede con il tuo account.
      </p>

      <h2>Nessuna consulenza</h2>
      <p>
        Numeri, suggerimenti e ripartizioni servono a organizzarti. Non sono consulenza finanziaria, fiscale o di
        investimento, e le decisioni restano tue.
      </p>

      <h2>Dati e disponibilità</h2>
      <p>
        I dati letti dalla banca possono arrivare in ritardo o essere incompleti, e il servizio può interrompersi per
        manutenzione o problemi dei fornitori. In caso di dubbio fa fede l'estratto conto della banca. Esporta i tuoi
        dati dalle Impostazioni quando vuoi una copia.
      </p>

      <h2>Fine del servizio</h2>
      <p>
        Puoi smettere di usare Pocketly e chiedere la cancellazione dell'account in ogni momento. Se il servizio
        dovesse chiudere, avrai almeno 30 giorni di preavviso per esportare i dati.
      </p>

      <h2>Modifiche</h2>
      <p>Se questi termini cambiano, la data in alto si aggiorna.</p>

      <p>
        Il trattamento dei dati è descritto nell'<Link href="/privacy">informativa sulla privacy</Link>.
      </p>
    </>
  );
}
