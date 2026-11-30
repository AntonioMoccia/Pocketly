import Link from "next/link";

export const metadata = { title: "Privacy" };

const CONTACT = "moccia.ant@gmail.com";

export default function PrivacyPage() {
  return (
    <>
      <h1>Informativa sulla privacy</h1>
      <p>Aggiornata al 1 dicembre 2026.</p>
      <p>
        Pocketly è un'app personale di budgeting gestita da Antonio Moccia, titolare del trattamento. Per qualunque
        domanda sui tuoi dati scrivi a <a href={`mailto:${CONTACT}`}>{CONTACT}</a>.
      </p>

      <h2>Quali dati trattiamo</h2>
      <ul>
        <li>Account: nome, email, password (salvata solo come hash), passkey e secondo fattore se li attivi.</li>
        <li>
          Dati che inserisci o importi: conti, saldi, movimenti, categorie, Pocket, ripartizioni delle entrate e
          obiettivi.
        </li>
        <li>
          Se colleghi una banca: elenco dei conti, saldi e movimenti, letti con il tuo consenso tramite Enable
          Banking.
        </li>
      </ul>

      <h2>Perché li trattiamo</h2>
      <p>
        Solo per mostrarti saldi, movimenti e budget e per ripartire le tue entrate, cioè per darti il servizio che
        chiedi usando l'app. Niente pubblicità, niente profilazione, nessuna vendita o cessione dei dati.
      </p>

      <h2>Collegamento bancario</h2>
      <p>
        Il collegamento passa da Enable Banking Oy (Finlandia), prestatore di servizi di informazione sui conti
        autorizzato dall'autorità finanziaria finlandese (FIN-FSA). Il consenso lo dai sul sito o nell'app della tua
        banca e dura il periodo che la banca concede. Pocketly riceve solo lettura di conti, saldi e movimenti: non
        può disporre pagamenti. Il trattamento di Enable Banking è descritto nella sua{" "}
        <a href="https://enablebanking.com/privacy" rel="noreferrer">informativa</a>.
      </p>

      <h2>Dove stanno i dati</h2>
      <p>
        L'app gira su Vercel e il database su Neon, entrambi su server a Francoforte. I codici che danno accesso ai
        conti bancari sono salvati cifrati (AES-256-GCM).
      </p>

      <h2>Per quanto tempo</h2>
      <p>
        Finché il tuo account esiste. Puoi scollegare una banca in ogni momento dalla pagina del conto («Scollega
        dalla banca») o revocare il consenso dalla banca stessa; esportare i tuoi dati dalle Impostazioni; chiedere la
        cancellazione dell'account scrivendo all'indirizzo sopra, e la eseguiamo entro 30 giorni.
      </p>

      <h2>I tuoi diritti</h2>
      <p>
        Puoi chiedere accesso, rettifica, cancellazione, limitazione e portabilità dei tuoi dati, e opporti al
        trattamento. Se pensi che i tuoi dati siano trattati male puoi presentare reclamo al{" "}
        <a href="https://www.garanteprivacy.it" rel="noreferrer">Garante per la protezione dei dati personali</a>.
      </p>

      <h2>Cookie</h2>
      <p>Solo cookie tecnici per tenerti collegato. Nessun cookie di analisi o di pubblicità.</p>

      <p>
        Vedi anche i <Link href="/termini">termini d'uso</Link>.
      </p>
    </>
  );
}
