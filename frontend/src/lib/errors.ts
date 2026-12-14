import { ApiError, isApiError } from "../api/client";
import type { ErrorCategory } from "../api/types";

export interface ErrorPresentation {
  title: string;
  message: string;
  category: ErrorCategory;
  /** Codice dell'envelope: serve al supporto per distinguere i 409. */
  code?: string;
  requestId?: string;
  retryAfterS?: number;
  /** `true` quando l'utente può riprovare la stessa richiesta. */
  retryable: boolean;
}

/**
 * Cause di conflitto che non sono "riprova tra poco": il testo dice cosa
 * manca o cosa cambiare, perché con lo stesso 409 il server segnala anche
 * snapshot assenti, credenziali mancanti e tipi media incompatibili.
 */
const KNOWN_PRESENTATIONS: Record<
  string,
  { title: string; message: string; retryable?: boolean }
> = {
  SNAPSHOT_INVALID: {
    title: "Nessuno snapshot valido",
    message:
      "La collezione non ha uno snapshot valido da usare: acquisiscila dalla sua pagina e riprova. Uno snapshot con elementi non risolti, duplicati o incompleti non è valido.",
    retryable: false,
  },
  CREDENTIAL_MISSING: {
    title: "Credenziale mancante",
    message:
      "Manca la credenziale della fonte remota (MDBList o TMDb): inseriscila in Impostazioni → Credenziali, poi riprova.",
    retryable: false,
  },
  MEDIA_TYPE_MISMATCH: {
    title: "Tipo di contenuto diverso",
    message:
      "La lista MDBList e la collezione non sono dello stesso tipo (film o serie): scegli una lista dello stesso tipo.",
    retryable: false,
  },
  ACQUISITION_ALREADY_RUNNING: {
    title: "Acquisizione in corso",
    message:
      "Un'acquisizione è già in corso per questa collezione: attendi che finisca, poi riprova.",
    retryable: true,
  },
  RUN_IN_PROGRESS: {
    title: "Run già in preparazione",
    message:
      "Un altro run è già in preparazione per questa lista: attendi qualche secondo e riprova.",
    retryable: true,
  },
  TARGET_LOCKED: {
    title: "Lista già in uso",
    message:
      "Un altro binding attivo scrive già su questa lista: disabilitalo oppure scegli un'altra lista.",
    retryable: false,
  },
  BINDING_EXISTS: {
    title: "Binding già esistente",
    message:
      "Esiste già un binding per questa collezione e questa lista: aprilo e modificalo invece di crearne un altro.",
    retryable: false,
  },
  BINDING_DISABLED: {
    title: "Binding disabilitato",
    message:
      "Il binding è disabilitato: abilitalo (serve un dry-run riuscito) prima di eseguire un run reale.",
    retryable: false,
  },
  POLICY_NOT_ACCEPTED: {
    title: "Policy non accettata",
    message: "Accetta la policy del binding prima di abilitarlo o di eseguire un run reale.",
    retryable: false,
  },
};

function readNumber(
  details: Record<string, unknown> | undefined,
  key: string,
): number | null {
  const value = details?.[key];
  return typeof value === "number" ? value : null;
}


/**
 * Testi UI derivati dalla categoria: il messaggio grezzo del server non viene
 * mai mostrato (specifica fase 1 §6).
 */export function describeApiError(error: unknown): ErrorPresentation {
  if (!isApiError(error)) {
    return {
      title: "Errore imprevisto",
      message: "Si è verificato un errore non gestito. Riprova.",
      category: "INTERNAL",
      code: undefined,
      retryable: true,
    };
  }

  const base = {
    category: error.category,
    code: error.code,
    requestId: error.requestId,
    retryAfterS: error.retryAfterS,
    retryable: error.retryable,
  };

  if (error.code === "ORDER_NOT_ENFORCED") {
    return {
      ...base,
      title: "Ordine non applicato",
      message:
        "Gli elementi sono corretti, ma MDBList non ha confermato l'ordine. Nessuna lista è stata ricreata.",
      retryable: false,
    };
  }

  if (error.code === "DRY_RUN_REQUIRED") {
    return {
      ...base,
      title: "Dry-run richiesto",
      message:
        "Serve un dry-run completato con successo prima di eseguire un run reale su questa lista.",
      retryable: false,
    };
  }

  if (error.code === "JUSTWATCH_POLICY_NOT_ACCEPTED") {
    return {
      ...base,
      title: "Policy JustWatch richiesta",
      message:
        "Accetta esplicitamente la policy JustWatch prima di creare il binding.",
      retryable: false,
    };
  }

  if (error.code === "PROVIDER_RUN_ACTIVE" || error.code === "COLLECTION_RUN_ACTIVE") {
    return {
      ...base,
      title: "Sincronizzazione in corso",
      message:
        error.code === "COLLECTION_RUN_ACTIVE"
          ? "Una sync è in corso per questa collezione. Attendi che finisca, poi riprova."
          : "Una sync è in corso per una collezione di questo provider. Attendi che finisca, poi riprova.",
      retryable: true,
    };
  }

  if (error.code === "PROVIDER_ALREADY_EXISTS") {
    return {
      ...base,
      title: "Provider già esistente",
      message:
        "Esiste già un provider con questo slug. Apri la card del provider esistente o scegli uno slug diverso.",
      retryable: false,
    };
  }

  if (error.code === "MAPPING_ALREADY_EXISTS") {
    return {
      ...base,
      title: "ID già associato",
      message:
        "Questo ID esterno (TMDb o JustWatch) è già associato a un altro provider. Controlla l'ID digitato.",
      retryable: false,
    };
  }

  if (error.code === "SOURCE_NOT_AVAILABLE") {
    return {
      ...base,
      title: "Fonte non disponibile",
      message: error.message || "La fonte non è configurata: eseguire il seed.",
      retryable: false,
    };
  }

  /**
   * `429 AUTH_RATE_LIMITED` è un rate limit di autenticazione, non una sessione
   * scaduta: senza questo ramo la UI mostrerebbe "Sessione scaduta"
   * (specifica fase 1 §6: "429 mostra un countdown").
   */
  if (
    error.category === "AUTH" &&
    (error.status === 429 || error.code === "AUTH_RATE_LIMITED")
  ) {
    return {
      ...base,
      title: "Troppi tentativi",
      message:
        error.retryAfterS != null
          ? `Troppi tentativi di accesso. Riprova tra ${error.retryAfterS} secondi.`
          : "Troppi tentativi di accesso. Riprova più tardi.",
    };
  }

  // Un 409 non è per forza una corsa in corso: snapshot assente, credenziale
  // mancante e tipo media diverso arrivano con lo stesso status. Il testo segue
  // il codice, così l'utente sa cosa fare invece di leggere "attendi e riprova".
  const known = KNOWN_PRESENTATIONS[error.code];
  if (known) {
    return { ...base, ...known, retryable: known.retryable ?? error.retryable };
  }

  switch (error.category) {
    case "AUTH":
      return {
        ...base,
        title: "Sessione scaduta",
        message: "Accedi di nuovo per continuare.",
      };
    case "VALIDATION":
      return {
        ...base,
        title: "Dati non validi",
        message: "Controlla i campi evidenziati.",
      };
    case "SOURCE":
      return {
        ...base,
        title: "Errore della fonte",
        message:
          "La fonte non ha risposto correttamente. Lo snapshot non è stato considerato valido.",
      };
    case "TARGET":
      return {
        ...base,
        title: "Errore MDBList",
        message:
          error.retryAfterS != null
            ? `MDBList ha rifiutato la richiesta. Riprova tra ${error.retryAfterS} s.`
            : "MDBList ha rifiutato la richiesta. Riprova più tardi.",
      };
    case "POLICY": {
      const observed = readNumber(error.details, "observed");
      const threshold = readNumber(error.details, "threshold");
      const detail =
        observed != null && threshold != null
          ? `La rimozione prevista (${observed}) supera la soglia (${threshold}).`
          : "L'operazione supera le soglie configurate.";
      return {
        ...base,
        title: "Operazione bloccata dalle soglie",
        message: `${detail} Serve una revisione manuale.`,
        retryable: false,
      };
    }
    case "CONFLICT":
      return {
        ...base,
        title: "Operazione già in corso",
        message:
          "Un'altra operazione è in corso su questa risorsa. Attendi e riprova.",
      };
    case "NETWORK":
      return {
        ...base,
        title: "Connessione assente",
        message: "Impossibile raggiungere il server. Verifica la rete.",
      };
    case "INTERNAL":
    default:
      return {
        ...base,
        title: "Errore interno",
        message: error.requestId
          ? `Errore imprevisto. Codice richiesta: ${error.requestId}.`
          : "Errore imprevisto. Riprova tra poco.",
      };
  }
}

/** Errori di campo da `details.fields` (422). */
export function fieldErrors(error: unknown): Record<string, string> {
  if (!isApiError(error)) return {};
  const fields = error.details?.fields;
  if (typeof fields !== "object" || fields === null) return {};
  const result: Record<string, string> = {};
  for (const [field, value] of Object.entries(fields)) {
    if (typeof value === "string") result[field] = value;
  }
  return result;
}

export function isUnauthorized(error: unknown): boolean {
  return error instanceof ApiError && error.isUnauthorized;
}

