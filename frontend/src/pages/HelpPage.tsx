import { Link } from "react-router-dom";
import { JustWatchConnectorCard } from "../components/justwatch/connector-card";
import { Card, PageHeader, SectionLabel } from "../components/ui/primitives";
import { useSources } from "../hooks/queries";

function Step({
  number,
  title,
  children,
}: {
  number: number;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex gap-3">
      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-accent-soft text-sm font-semibold text-accent-on-soft">
        {number}
      </span>
      <div className="min-w-0">
        <h3 className="font-semibold text-ink">{title}</h3>
        <div className="mt-1 space-y-2 text-sm text-ink-muted">{children}</div>
      </div>
    </div>
  );
}

export default function HelpPage() {
  const sources = useSources();
  const justwatch = (sources.data ?? []).find((source) => source.key === "justwatch");

  return (
    <>
      <PageHeader
        eyebrow="Supporto"
        title="Guida"
        description="Come configurare MdbUP da zero: sorgenti e connettore JustWatch, provider per paese, collezioni, snapshot, preview e liste MDBList."
        testId="help-header"
      />

      <div className="space-y-6" data-testid="help-page">
        <Card>
          <SectionLabel>In questo documento</SectionLabel>
          <nav aria-label="Indice della guida" className="mt-2 flex flex-wrap gap-2 text-xs">
            {[
              ["#inizia", "Inizia qui"],
              ["#provider-mapping", "Provider e mapping"],
              ["#collezioni", "Collezioni e snapshot"],
              ["#justwatch", "Regole JustWatch"],
              ["#connettore", "Connettore JustWatch"],
              ["#binding", "Binding e sync"],
              ["#problemi", "Problemi comuni"],
            ].map(([href, label]) => (
              <a
                key={href}
                href={href}
                className="inline-flex min-h-8 items-center rounded-full border border-line bg-surface-inset px-3 font-medium text-ink-muted hover:border-line-strong hover:text-ink"
              >
                {label}
              </a>
            ))}
          </nav>
        </Card>
        <Card>
          <h2 id="inizia" className="text-lg font-semibold text-ink">Inizia qui</h2>
          <p className="mt-1 text-sm text-ink-muted">
            MdbUP non crea automaticamente provider, collezioni o liste: la configurazione
            iniziale è volutamente vuota. Le fonti (TMDb, JustWatch pubblico, ecc.) sono già
            registrate dal backend: all'avvio del container gira <code>seed-sources</code>, che
            inserisce solo le fonti e nessun provider. Provider e collezioni sono dati tuoi.
            Il comando <code>seed-providers</code> è un demo opzionale: non viene eseguito
            automaticamente e non va usato se vuoi partire da una configurazione pulita.
          </p>
          <div className="mt-4 grid gap-4 lg:grid-cols-2">
            <Step number={1} title="Crea il primo admin">
              <p>
                Apri <Link className="text-accent underline" to="/bootstrap">/bootstrap</Link>,
                incolla il token di bootstrap e scegli una password di almeno 12 caratteri.
              </p>
            </Step>
            <Step number={2} title="Inserisci le credenziali">
              <p>
                Vai in <Link className="text-accent underline" to="/app/settings">Impostazioni → Credenziali</Link>.
                TMDb serve per i cataloghi TMDb; MDBList per le liste e le preview con confronto remoto.
              </p>
            </Step>
            <Step number={3} title="Crea un provider">
              <p>
                Apri <Link className="text-accent underline" to="/app/providers">Provider</Link> e
                scegli prima il <strong>paese</strong> dal menu ISO in alto: catalogo, card, matrice e
                messaggi seguono quel paese, e la matrice confronta i provider di quel paese.
                Poi usa <strong>Aggiungi provider</strong> e percorri le scelte del
                catalogo: <strong>fonte</strong> (TMDb per gli ID per media, JustWatch per i
                package con le offerte), <strong>contenuto</strong> (Film o Serie TV),
                <strong>tipo di abbonamento</strong> (solo JustWatch: abbonamento, gratis, con
                pubblicità, noleggio, acquisto) e <strong>provider</strong>: gli
                identificativi si compilano da soli. I filtri di JustWatch arrivano dalle
                offerte osservate nei titoli popolari del paese, e i package non ancora
                misurati restano visibili invece di sparire. Il campo
                <strong> Cerca provider</strong> filtra la pagina e apre l’elenco dei provider
                presenti: se per il paese scelto non ce ne sono, l’elenco non compare.
                TVDB non espone un elenco streaming: cerca l’azienda per nome nel campo dedicato (il numero si compila da solo) oppure inserisci il Company ID. TVDB fornisce
                company ID e metadati, non la disponibilità nel paese selezionato; gli ID sono
                configurazione manuale: verificali sulla fonte prima di usarli.
                Le card dei provider hanno il pulsante <strong>Elimina</strong>: elimina il provider
                e le eventuali collezioni locali collegate con la loro cronologia. Le liste MDBList
                remote non vengono toccate. Se una sync è in corso, attendi che finisca.
              </p>
            </Step>
            <Step number={4} title="Crea una collezione">
              <p>
                Da <Link className="text-accent underline" to="/app/collections">Collezioni</Link> scegli
                provider, paese, tipo media, fonte e tipo di collezione: la collezione eredita il
                paese dal provider. Per JustWatch serve il package
                configurato sul provider; per TMDb servono gli ID del provider. La policy JustWatch
                si accetta quando crei il binding, non qui. Ogni collezione si elimina dalla
                card del provider, dalla sua riga/card in Collezioni o dal dettaglio: vengono
                rimossi snapshot e binding locali, mentre la lista MDBList remota non viene toccata.
              </p>
            </Step>
          </div>
        </Card>

        <Card>
          <h2 id="provider-mapping" className="text-lg font-semibold text-ink">Provider e mapping</h2>
          <div className="mt-2 space-y-3 text-sm text-ink-muted">
            <p>
              Un <strong>provider</strong> è il servizio che vuoi monitorare (Netflix, Prime Video,
              un servizio locale, ecc.). MdbUP non ne installa nessuno: li crei tu.
            </p>
            <p>
              Un <strong>mapping</strong> collega il provider agli identificativi esterni:
              <span className="font-mono text-xs"> tmdb_movie_id</span>,
              <span className="font-mono text-xs"> tmdb_tv_id</span>,
              <span className="font-mono text-xs"> justwatch_short_name</span> e
              <span className="font-mono text-xs"> justwatch_technical_name</span>.
              Senza mapping la collezione viene rifiutata con <code>PROVIDER_NOT_VERIFIED</code>.
            </p>
            <p>
              Card e “Stato per provider” mostrano solo i mapping che il provider ha davvero:
              un provider creato da JustWatch per le serie TV presenta “JustWatch · Serie TV”
              e lascia TMDb su “Non mappato”. Il contenuto (Film o Serie TV) è quello scelto
              alla creazione e il riconoscimento è automatico.
            </p>
            <p>
              Il <strong>paese</strong> non è un filtro cosmetico: provider, mapping e collezioni
              hanno un <code>country_code</code>, e l’elenco in alto determina quale insieme
              stai guardando. Cambiando paese la pagina ricarica provider e catalogo per quel
              paese; se non ci sono provider configurati la tabella resta vuota (non mostra
              quelli di altri paesi).
            </p>
            <p>
              Questa versione non ha un editor di mapping: gli identificativi sono quelli del
              provider scelto a catalogo (più l’eventuale Company ID TVDB) e non c’è un percorso
              per aggiungerli o riallinearli dal pannello. Per questo la creazione richiede una
              scelta dal catalogo: un provider senza identificativi non potrebbe avere collezioni.
              Verifica gli ID sulla fonte prima di usarlo.
            </p>
          </div>
        </Card>

        <Card>
          <h2 id="collezioni" className="text-lg font-semibold text-ink">Collezioni, snapshot e preview</h2>
          <ol className="mt-2 list-decimal space-y-2 pl-5 text-sm text-ink-muted">
            <li>
              Crea una <strong>collezione</strong> dalla pagina Collezioni: catalogo, novità,
              in arrivo, classifica o filtro locale.
            </li>
            <li>
              Apri la collezione e premi <strong>Acquisisci ora</strong>: viene creato uno
              <strong> snapshot</strong> con i titoli e gli ID esterni.
            </li>
            <li>
              Usa <strong>Preview</strong> per calcolare il piano senza scrivere su MDBList.
            </li>
            <li>
              Solo dopo la preview crea un <strong>binding</strong> verso una lista MDBList.
            </li>
            <li>
              La modifica di una collezione apre il <strong>workspace a due colonne</strong>:
              a sinistra la regola e la valutazione live, a destra il target MDBList con
              l&apos;anteprima dry-run del diff. “Applica &amp; Sincronizza” compare solo quando
              esiste un binding.
            </li>
          </ol>
          <p className="mt-3 text-sm text-ink-muted">
            Una preview non modifica mai la lista. Un dry-run reale richiede la credenziale
            MDBList e non scrive nulla.
          </p>
        </Card>

        <Card>
          <h2 id="justwatch" className="text-lg font-semibold text-ink">JustWatch: regole speciali</h2>
          <div className="mt-2 space-y-2 text-sm text-ink-muted">
            <p>
              JustWatch è un <strong>aggregatore</strong>: non dichiara la data di aggiunta al
              provider. Per questo le collezioni JustWatch hanno <code>date_basis=UNKNOWN</code>.
            </p>
            <p>
              Come ogni binding, anche quello JustWatch nasce <strong>disabilitato</strong>.
              Snapshot e preview sono sempre disponibili; una sync MDBList reale richiede un
              <strong>dry-run completato con successo</strong> ed è sempre manuale. Lo scheduler
              non avvia sync MDBList automatiche per JustWatch.
            </p>
            <p>
              Classifiche e “In arrivo” sono etichette dell’aggregatore, non una Top 10 ufficiale
              del provider.
            </p>
          </div>
        </Card>

        {justwatch ? (
          <>
            <Card>
              <h2 id="connettore" className="text-lg font-semibold text-ink">Connettore JustWatch</h2>
              <p className="mt-1 text-sm text-ink-muted">
                JustWatch non richiede credenziali: il connettore è pubblico e l’unica regola è il
                throttle locale (una richiesta al secondo) con cache dei risultati. Questa card
                mostra lo stato reale della fonte, i limiti in uso, il consumo di richieste e i
                mapping dei provider verificati per il paese.
              </p>
              <ul className="mt-3 space-y-1 text-sm text-ink-muted">
                <li>
                  <strong>Throttle e cache</strong>: derivano dalla configurazione del servizio; se
                  la fonte risponde 429 o va in timeout, lo snapshot risulta incompleto e non
                  diventa mai valido per un MIRROR.
                </li>
                <li>
                  <strong>Richieste ora/oggi</strong>: conteggio in memoria del processo; si azzera
                  al riavvio del container.
                </li>
                <li>
                  <strong>Mapping</strong>: elenco dei provider con mapping JustWatch verificato,
                  usato dal builder delle collezioni e dalla matrice.
                </li>
              </ul>
            </Card>
            <JustWatchConnectorCard source={justwatch} testId="help-justwatch-connector" />
          </>
        ) : null}

        <Card>
          <h2 id="binding" className="text-lg font-semibold text-ink">Binding e sincronizzazione</h2>
          <div className="mt-2 space-y-2 text-sm text-ink-muted">
            <p>
              Un binding collega una collezione a una lista MDBList. La modalità
              <code> MIRROR</code> può rimuovere elementi; <code>APPEND_ONLY</code> non rimuove.
              Le soglie bloccano piani troppo distruttivi.
            </p>
            <p>
              Ogni binding nasce disabilitato: usa <strong>Dry-run</strong> per vedere quante
              aggiunte/rimozioni sarebbero necessarie e ottieni un dry-run riuscito prima di
              abilitarlo. Il primo run reale senza dry-run viene rifiutato con
              <code> DRY_RUN_REQUIRED</code>. Un run reale può inoltre richiedere approvazione,
              a seconda delle soglie e della policy del binding.
            </p>
            <p>
              La pagina <Link className="text-accent underline" to="/app/runs">Run</Link> mostra
              stato, operazioni, errori e riconciliazioni. Le liste MDBList non vengono mai
              cancellate o ricreate da MdbUP.
            </p>
          </div>
        </Card>

        <Card>
          <h2 id="problemi" className="text-lg font-semibold text-ink">Problemi comuni</h2>
          <dl className="mt-2 space-y-3 text-sm">
            <div>
              <dt className="font-semibold text-ink">“Provider non verificato”</dt>
              <dd className="text-ink-muted">
                Il provider non ha un mapping per quel tipo media o per la fonte scelta. Inserisci
                gli ID alla creazione del provider: questa versione non permette di modificarli
                dopo.
              </dd>
            </div>
            <div>
              <dt className="font-semibold text-ink">“Dry-run richiesto”</dt>
              <dd className="text-ink-muted">
                Il binding non ha ancora un dry-run riuscito. Esegui il dry-run dalla pagina
                Binding, poi abilitalo. Per JustWatch la sync automatica resta sempre disattivata.
              </dd>
            </div>
            <div>
              <dt className="font-semibold text-ink">“Nessuna lista” o “Target non trovato”</dt>
              <dd className="text-ink-muted">
                Verifica la credenziale MDBList e che il target sia stato creato o importato.
              </dd>
            </div>
            <div>
              <dt className="font-semibold text-ink">Errore con codice richiesta</dt>
              <dd className="text-ink-muted">
                Apri i log del container <code>api</code> e cerca il codice nella riga
                <code> http_request</code>: contiene percorso e stato HTTP.
              </dd>
            </div>
          </dl>
        </Card>
      </div>
    </>
  );
}
