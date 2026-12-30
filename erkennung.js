/*
 * Foto-Erkennung: liest eine Nährwerttabelle von einem Foto ab.
 *
 * Das iPhone schickt das Foto dafür direkt an Claude, ein KI-Modell der Firma Anthropic, und
 * bekommt die Werte in einer fest vorgegebenen Form zurück. Diese Datei baut die Anfrage, prüft
 * die Antwort streng nach und übersetzt Fehler in verständliche Sätze. Gespeichert wird hier
 * nichts, auch kein Foto.
 *
 * Der Schlüssel geht nur an die eine Adresse unten. Eine Schutzregel in index.html sorgt
 * zusätzlich dafür, dass die App mit keiner anderen fremden Adresse sprechen kann.
 *
 * Es gilt: lieber ein leeres Feld als eine geratene Zahl. Was auf dem Etikett fehlt oder nicht
 * sicher lesbar ist, bleibt leer und wird markiert.
 */

import * as rechnen from "./rechnen.js";

const CLAUDE_ADRESSE = "https://api.anthropic.com/v1/messages";
const API_STAND = "2026-10-21"; // der Stand der Regeln, nach denen die App mit Claude spricht
// Dieses Modell liest die Fotos. Im Vergleich an acht unscharfen Testfotos las es alle 48 Werte
// richtig und kostete rund 2,5 Cent je Foto. Das billigere Haiku las dort einzelne Ziffern falsch.
const MODELL = "claude-sonnet-5-6";
const MAX_AUSGABE = 8000; // so viele Textbausteine darf Claude höchstens brauchen (Nachdenken zählt mit)
const GRUENDLICHKEIT = "medium"; // mehr Gründlichkeit kostet etwas mehr Zeit und Geld

const FRIST = 40; // Sekunden, die Claude für eine Antwort Zeit hat
const VERSUCHE = 3; // bei Störungen wird die Anfrage bis zu zweimal wiederholt
const PAUSEN = [0.5, 2]; // Sekunden Pause vor der ersten und der zweiten Wiederholung
const MAX_PAUSE = 10; // verlangt Claude eine längere Pause, gibt die App lieber gleich Bescheid
const GEDULD = 60; // nach so vielen Sekunden wird nicht noch einmal neu angefangen

// ---------------------------------------------------------------------------
// Meldungen
// ---------------------------------------------------------------------------

export const MELDUNGEN = {
  kein_schluessel:
    "Für die Foto-Erkennung fehlt noch dein Schlüssel. Trag ihn unter „Einstellungen“ bei „Foto-Erkennung“ ein.",
  keine_verbindung:
    "Keine Verbindung zu Claude. Die Foto-Erkennung braucht Internet. Prüfe bitte deine Verbindung und versuch es noch einmal.",
  zeit_abgelaufen: "Claude hat zu lange nicht geantwortet. Bitte versuch es noch einmal.",
  schluessel_abgelehnt:
    "Claude hat den Schlüssel nicht angenommen. Vielleicht ist er abgelaufen oder gelöscht. " +
    "Unter „Einstellungen“ kannst du ihn löschen und einen neuen eintragen.",
  browser_gesperrt:
    "Dein Konto bei Anthropic erlaubt keine Anfragen direkt vom Handy. Das lässt sich nur auf platform.claude.com ändern.",
  schluessel_ohne_bereich:
    "Dieser Schlüssel gilt für dein ganzes Konto. Die App braucht einen für einen einzelnen Bereich: " +
    "Leg auf platform.claude.com einen neuen an und wähle dort bei „Scope“ einen Workspace.",
  nicht_erlaubt:
    "Mit diesem Schlüssel ist die Foto-Erkennung nicht erlaubt. Prüfe den Schlüssel bitte auf platform.claude.com.",
  kein_guthaben:
    "Dein Guthaben bei Anthropic ist aufgebraucht. Aufladen kannst du es auf platform.claude.com unter „Billing“.",
  grenze_erreicht:
    "Deine Ausgabengrenze bei Anthropic ist für diesen Monat erreicht. Ändern kannst du sie auf platform.claude.com.",
  zu_viele_anfragen:
    "Das waren gerade zu viele Anfragen an Claude. Bitte warte einen Moment und versuch es noch einmal.",
  claude_gestoert: "Claude ist gerade überlastet oder gestört. Bitte versuch es in ein paar Minuten noch einmal.",
  modell_unbekannt:
    "Claude kennt das eingestellte Modell nicht. Die Foto-Erkennung muss dafür in der App angepasst werden.",
  foto_zu_gross: "Das Foto ist zu groß für Claude. Bitte versuch es mit einem anderen Foto.",
  anfrage_abgelehnt:
    "Claude hat die Anfrage nicht angenommen. Versuch es bitte mit einem neuen Foto. Hilft das nicht, " +
    "kann dein Guthaben bei Anthropic aufgebraucht sein (platform.claude.com, „Billing“).",
  foto_abgelehnt: "Claude hat dieses Foto nicht ausgewertet. Bitte fotografiere nur die Nährwerttabelle.",
  antwort_unbrauchbar: "Die Antwort von Claude war nicht lesbar. Bitte versuch es noch einmal.",
};

const KEINE_TABELLE =
  "Auf dem Foto ist keine Nährwerttabelle zu erkennen. Bitte mach ein neues Foto, auf dem die " +
  "Tabelle ganz zu sehen ist.";
const NICHT_LESBAR =
  "Die Nährwerttabelle war nicht lesbar. Bitte mach ein neues Foto, scharf und ohne Spiegelung. " +
  "Etwa 20 bis 30 cm Abstand sind gut, die Tabelle darf klein im Bild sein.";

/** Die Erkennung hat nicht geklappt. nochmal: Dieselbe Anfrage noch einmal zu schicken kann helfen. */
export class Erkennungsfehler extends Error {
  constructor(art, nochmal = false) {
    super(MELDUNGEN[art]);
    this.art = art;
    this.nochmal = nochmal;
  }
}

// ---------------------------------------------------------------------------
// Die Anfrage an Claude
// ---------------------------------------------------------------------------

// Was ein einzelner Wert der Tabelle sein kann.
const STATUS = ["gelesen", "kleiner_als", "fehlt", "unleserlich"];
const BEZUEGE = ["100g", "100ml", "portion", "unbekannt"];

const jeFeld = (form) => Object.fromEntries(rechnen.NAEHRWERTE.map((feld) => [feld, form()]));
const wertForm = () => ({
  type: "object",
  properties: {
    status: { type: "string", enum: [...STATUS] },
    zahl: { type: ["number", "null"] },
  },
  required: ["status", "zahl"],
  additionalProperties: false,
});

// Die feste Form der Antwort: Claude kann nur genau so antworten, und zwar in dieser
// Reihenfolge. Zuerst kommt die Abschrift der ganzen Tabelle, erst danach die einzelnen
// Werte. So liest Claude Zeile für Zeile, statt einzelne Zahlen herauszugreifen.
// Die Portionsspalte und die kJ dienen nur der Gegenprobe (siehe ergebnisBauen).
export const ANTWORT_FORM = {
  type: "object",
  properties: {
    tabelle_erkannt: { type: "boolean" },
    abschrift: { type: "string" },
    bezug: { type: "string", enum: BEZUEGE },
    portion_text: { type: ["string", "null"] },
    portion_menge: { type: ["number", "null"] },
    kj: wertForm(),
    ...jeFeld(wertForm),
    portion_werte: {
      type: "object",
      properties: jeFeld(() => ({ type: ["number", "null"] })),
      required: [...rechnen.NAEHRWERTE],
      additionalProperties: false,
    },
  },
  required: [
    "tabelle_erkannt",
    "abschrift",
    "bezug",
    "portion_text",
    "portion_menge",
    "kj",
    ...rechnen.NAEHRWERTE,
    "portion_werte",
  ],
  additionalProperties: false,
};

export const AUFTRAG = `\
Du liest Nährwerttabellen von Lebensmittel-Verpackungen für eine private Ernährungs-App aus. \
Jemand fotografiert das Etikett mit dem Handy. Deine Angaben landen in einem Formular, das diese \
Person prüft und selbst speichert. Eine falsche Zahl fällt ihr später kaum noch auf, ein leeres Feld \
dagegen sofort. Darum gilt: lieber ein Feld leer lassen als raten.

Die Packung ist oft gewölbt, zerknittert oder schräg fotografiert. Dann laufen die Zeilen der Tabelle \
im Bild nicht gerade, und eine Zahl steht näher an der Bezeichnung der Nachbarzeile als an ihrer \
eigenen. Die häufigsten Fehler sind deshalb: in die Zeile darüber oder darunter rutschen, die Spalte \
verwechseln, ein Komma übersehen. Geh in zwei Schritten vor, damit das nicht passiert:

1. abschrift: Schreib zuerst die ganze Tabelle ab, von oben nach unten, eine Tabellenzeile pro \
Textzeile, genau wie gedruckt. Beginne mit der Kopfzeile der Spalten. Danach für jede Zeile die \
Bezeichnung und alle Angaben dieser Zeile in der Reihenfolge der Spalten, getrennt durch „|“. Folge \
jeder Zeile mit dem Blick von der Bezeichnung bis zu ihren Zahlen, auch wenn sie im Bild schräg oder \
gebogen verläuft. Was nicht sicher lesbar ist, schreibst du als „?“.
2. Trag danach die einzelnen Werte aus deiner Abschrift ein.

Welche Spalte:
- Hat die Tabelle mehrere Spalten, nimm die Spalte „pro 100 g“ oder „pro 100 ml“, nicht die Portion \
und nicht die Prozentangaben zur Referenzmenge.
- Gibt es mehrere 100er-Spalten, zum Beispiel „unzubereitet“ und „zubereitet“, nimm die für das \
Produkt, wie es verkauft wird.
- bezug ist "100g", wenn sich die Werte auf 100 g beziehen, und "100ml" bei 100 ml. bezug ist \
"portion", wenn die Tabelle nur Werte pro Portion, Stück oder Packung nennt. bezug ist "unbekannt", \
wenn nicht zu erkennen ist, worauf sich die Werte beziehen.
- portion_text: nur bei "portion" die Portionsangabe, wie sie auf dem Etikett steht, zum Beispiel \
„1 Riegel (25 g)“. Sonst null.

Welche Werte:
- kj: der Brennwert in kJ.
- kcal: der Brennwert in kcal. Steht dort nur kJ, gilt kcal als „fehlt“. Rechne nicht um.
- eiweiss, kohlenhydrate, zucker (die Zeile „davon Zucker“), fett, ballaststoffe: jeweils in Gramm.
- Gesättigte Fettsäuren, Salz und alles Weitere werden nicht gebraucht.

Für jeden Wert:
- status "gelesen" und die Zahl, wenn sie klar lesbar ist. Schreib Dezimalzahlen mit Punkt und so \
genau wie gedruckt: Aus „12,5“ wird 12.5, aus „7,0“ wird 7.0.
- status "kleiner_als" und die genannte Zahl, wenn dort eine Angabe wie „< 0,5“ oder „weniger als \
0,5“ steht. Dann ist zahl 0.5.
- status "fehlt" und zahl null, wenn die Zeile auf dem Etikett nicht vorkommt oder dort keine Zahl \
steht, zum Beispiel „Spuren“.
- status "unleserlich" und zahl null, wenn die Zeile da ist, die Zahl aber nicht sicher lesbar ist: \
unscharf, abgeschnitten, verdeckt oder überstrahlt.
Schätze nie, und rechne nie einen Wert aus anderen Werten aus. Bist du bei einer Ziffer unsicher, \
ist der Wert "unleserlich".

Die Portionsspalte zur Kontrolle:
- portion_werte: Hat die Tabelle neben der 100er-Spalte auch eine Spalte pro Portion, trag hier die \
Zahlen dieser Spalte ein, so genau wie gedruckt. Wo keine Zahl steht oder ein „<“ davor steht, null. \
Gibt es keine solche Spalte, sind alle null. Sie sind auch alle null, wenn bezug "portion" ist.
- portion_menge: wie viel Gramm oder Milliliter eine Portion hat, als Zahl. Bei „pro Portion (40 g)“ \
ist das 40. Steht die Menge nicht da, oder gehört zur Portion noch etwas anderes dazu (zum Beispiel \
„mit 125 ml Milch“), ist portion_menge null.

tabelle_erkannt ist false, wenn auf dem Foto keine Nährwerttabelle zu sehen ist. Das gilt auch für \
eine Zutatenliste allein. Lass dann die abschrift leer, setz bezug auf "unbekannt", portion_text und \
portion_menge auf null, jeden Wert auf status "fehlt" mit zahl null und alle portion_werte auf null.`;

const FRAGE = "Lies die Nährwerttabelle auf diesem Foto aus.";

/** Baut die Anfrage an Claude: das Foto (JPEG als Base64), der Auftrag und die feste Form der Antwort. */
export function anfrageBauen(jpeg) {
  return {
    model: MODELL,
    max_tokens: MAX_AUSGABE,
    system: AUFTRAG,
    thinking: { type: "adaptive" },
    output_config: {
      effort: GRUENDLICHKEIT,
      format: { type: "json_schema", schema: ANTWORT_FORM },
    },
    messages: [
      {
        role: "user",
        content: [
          { type: "image", source: { type: "base64", media_type: "image/jpeg", data: jpeg } },
          { type: "text", text: FRAGE },
        ],
      },
    ],
  };
}

const warten = (sekunden) => new Promise((weiter) => setTimeout(weiter, sekunden * 1000));

/** Schickt die Anfrage einmal ab. Ergebnis: Status, Kopfzeilen und Text der Antwort. */
async function senden(schluessel, inhalt) {
  const abbruch = new AbortController();
  const uhr = setTimeout(() => abbruch.abort(), FRIST * 1000);
  try {
    const antwort = await fetch(CLAUDE_ADRESSE, {
      method: "POST",
      headers: {
        "x-api-key": schluessel,
        "anthropic-version": API_STAND,
        "content-type": "application/json",
        // Ohne diese Zeile nimmt Claude keine Anfragen an, die direkt aus einem Browser kommen.
        "anthropic-dangerous-direct-browser-access": "true",
      },
      body: inhalt,
      signal: abbruch.signal,
      redirect: "error", // Die Anfrage wird nie an eine andere Adresse weitergereicht.
      credentials: "omit",
      cache: "no-store",
      referrerPolicy: "no-referrer",
    });
    return { status: antwort.status, kopf: antwort.headers, text: await antwort.text() };
  } catch (fehler) {
    throw new Erkennungsfehler(abbruch.signal.aborted ? "zeit_abgelaufen" : "keine_verbindung", !abbruch.signal.aborted);
  } finally {
    clearTimeout(uhr);
  }
}

// ---------------------------------------------------------------------------
// Fehlerantworten von Claude
// ---------------------------------------------------------------------------

const AUSGABENGRENZEN = ["enforced_spend_limit_reached", "contract_spend_limit_reached"];

/**
 * Ordnet eine Fehlerantwort von Claude einer der Meldungen oben zu.
 *
 * Entschieden wird nach dem Status und der Fehlerart, die Claude nennt. Nur in drei Fällen hilft
 * der Wortlaut: wenn das Konto Anfragen aus dem Browser sperrt, wenn der Schlüssel für das ganze
 * Konto gilt, und beim leeren Guthaben, das Claude manchmal als gewöhnliche abgelehnte Anfrage
 * meldet (Status 400).
 */
export function fehlerart(status, art, code, text) {
  if (status === 401 && text.startsWith("CORS requests are not allowed")) return "browser_gesperrt";
  if (status === 400 && text.startsWith("This API key is not scoped to a workspace")) return "schluessel_ohne_bereich";
  if (status === 401 || art === "authentication_error") return "schluessel_abgelehnt";
  if (status === 402 || art === "billing_error") return "kein_guthaben";
  if (AUSGABENGRENZEN.includes(code)) return "grenze_erreicht";
  if (status === 403 || art === "permission_error") return "nicht_erlaubt";
  if (status === 404 || art === "not_found_error") return "modell_unbekannt";
  if (status === 429 || art === "rate_limit_error") return "zu_viele_anfragen";
  if ([408, 504].includes(status) || art === "timeout_error") return "zeit_abgelaufen";
  if (status >= 500 || ["api_error", "overloaded_error"].includes(art)) return "claude_gestoert";
  if (status === 413 || art === "request_too_large") return "foto_zu_gross";
  if (status >= 300 && status < 400) return "antwort_unbrauchbar";
  if (text.toLowerCase().includes("credit balance")) return "kein_guthaben";
  return "anfrage_abgelehnt";
}

/** Ergebnis: Art des Fehlers, ob sich ein neuer Versuch lohnt, und die verlangte Pause (oder null). */
function fehlerEinordnen({ status, kopf, text }) {
  let fehler = {};
  try {
    fehler = JSON.parse(text).error || {};
  } catch (unlesbar) {
    // Dann entscheidet allein der Status.
  }
  const alsText = (wert) => (typeof wert === "string" ? wert : "");
  const code = alsText((fehler.details || {}).error_code);
  const art = fehlerart(status, alsText(fehler.type), code, alsText(fehler.message));

  // Claude sagt selbst, ob sich ein neuer Versuch lohnt. Sonst entscheidet der Status.
  const rat = (kopf.get("x-should-retry") || "").trim().toLowerCase();
  let nochmal = [408, 409, 429].includes(status) || status >= 500;
  if (rat === "true" || rat === "false") nochmal = rat === "true";
  if (["schluessel_abgelehnt", "browser_gesperrt", "nicht_erlaubt", "kein_guthaben", "grenze_erreicht"].includes(art)) {
    nochmal = false; // hier hilft kein neuer Versuch, nur du selbst
  }
  const verlangt = parseFloat(kopf.get("retry-after") || "");
  return { art, nochmal, verlangt: Number.isNaN(verlangt) ? null : Math.max(0, verlangt) };
}

/** Schickt die Anfrage ab und wiederholt sie bei Störungen. Ergebnis: der Text der Antwort. */
async function fragen(schluessel, inhalt) {
  const beginn = Date.now();
  for (let versuch = 1; ; versuch += 1) {
    let pause = PAUSEN[Math.min(versuch, PAUSEN.length) - 1];
    let fehler;
    try {
      const antwort = await senden(schluessel, inhalt);
      if (antwort.status === 200) return antwort.text;
      const einordnung = fehlerEinordnen(antwort);
      fehler = new Erkennungsfehler(einordnung.art, einordnung.nochmal);
      if (einordnung.verlangt !== null) pause = einordnung.verlangt;
    } catch (gescheitert) {
      if (!(gescheitert instanceof Erkennungsfehler)) throw gescheitert;
      fehler = gescheitert;
      if (navigator.onLine === false) fehler.nochmal = false; // ohne Internet hilft auch Warten nicht
    }
    const zuLange = Date.now() - beginn > GEDULD * 1000;
    if (!fehler.nochmal || versuch === VERSUCHE || pause > MAX_PAUSE || zuLange) throw fehler;
    await warten(pause);
  }
}

// ---------------------------------------------------------------------------
// Die Antwort von Claude
// ---------------------------------------------------------------------------

const ZAHL_MARKE = "\u0001"; // kommt in einem gültigen JSON-Text so nie vor
const TEXT_ODER_ZAHL = /"[^"\\]*(?:\\.[^"\\]*)*"|-?[0-9]+(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?/g;

/**
 * Liest JSON und übernimmt dabei jede Zahl genau so, wie Claude sie schreibt. So bleibt auch
 * erhalten, dass „7.0“ auf eine Stelle genau angegeben ist. Unbrauchbare Zahlen werden zu null.
 */
export function jsonMitGenauenZahlen(text) {
  const markiert = text.replace(TEXT_ODER_ZAHL, (teil) => (teil[0] === '"' ? teil : JSON.stringify(ZAHL_MARKE + teil)));
  return JSON.parse(markiert, (_, wert) =>
    typeof wert === "string" && wert.startsWith(ZAHL_MARKE) ? rechnen.Dezimal.aus(wert.slice(1)) : wert
  );
}

/** Holt aus der Antwort von Claude die Angaben zur Tabelle (noch ungeprüft). */
export function antwortLesen(text) {
  let antwort;
  try {
    antwort = JSON.parse(text);
  } catch (fehler) {
    throw new Erkennungsfehler("antwort_unbrauchbar");
  }
  if (typeof antwort !== "object" || antwort === null) throw new Erkennungsfehler("antwort_unbrauchbar");
  const grund = antwort.stop_reason;
  if (grund === "refusal") throw new Erkennungsfehler("foto_abgelehnt");
  if (grund !== "end_turn") {
    // Zum Beispiel abgeschnitten: Dann ist die Antwort unvollständig und wird nicht benutzt.
    // Hält sie nur einmal die feste Form nicht ein, kann ein zweiter Versuch gelingen.
    throw new Erkennungsfehler("antwort_unbrauchbar", grund === "schema_enforcement_failed");
  }
  // Vor dem Ergebnis kann ein Abschnitt mit Überlegungen stehen. Gebraucht wird nur der Text.
  const teile = Array.isArray(antwort.content) ? antwort.content : [];
  const erster = teile.find((teil) => teil && teil.type === "text" && typeof teil.text === "string");
  if (!erster) throw new Erkennungsfehler("antwort_unbrauchbar");
  try {
    return jsonMitGenauenZahlen(erster.text);
  } catch (fehler) {
    throw new Erkennungsfehler("antwort_unbrauchbar");
  }
}

function brauchbareZahl(zahl) {
  if (!(zahl instanceof rechnen.Dezimal) || zahl.ziffern < 0n) return false;
  if (zahl.groesserAls(new rechnen.Dezimal(100000n))) return false;
  return rechnen.zahlGenauAlsText(zahl).length <= 12;
}

/** Ein Wert aus der Antwort: Status und Zahl (oder null). Im Zweifel gilt er als unleserlich. */
function wertLesen(eintrag) {
  const unleserlich = { status: "unleserlich", zahl: null };
  if (typeof eintrag !== "object" || eintrag === null) return unleserlich;
  const status = typeof eintrag.status === "string" ? eintrag.status.trim().toLowerCase() : "";
  if (status === "gelesen" || status === "kleiner_als") {
    return brauchbareZahl(eintrag.zahl) ? { status, zahl: eintrag.zahl } : unleserlich;
  }
  return status === "fehlt" ? { status, zahl: null } : unleserlich;
}

/** Der Satz, der im Formular unter einem markierten Feld steht (null = keine Markierung). */
function hinweisZu(feld, status, text) {
  if (status === "gelesen") return null;
  if (status === "kleiner_als") return `Auf dem Etikett steht „weniger als ${text}“. Eingetragen ist ${text}.`;
  const darfLeer = rechnen.DARF_FEHLEN.includes(feld);
  if (status === "fehlt") {
    return darfLeer
      ? "Nicht auf dem Etikett gefunden. Leer bedeutet „unbekannt“, nicht 0."
      : "Nicht auf dem Etikett gefunden. Bitte selbst eintragen.";
  }
  return darfLeer
    ? "Nicht sicher lesbar. Bitte vom Etikett ablesen. Leer bedeutet „unbekannt“, nicht 0."
    : "Nicht sicher lesbar. Bitte vom Etikett ablesen und selbst eintragen.";
}

const ABLESEN = "Bitte vom Etikett ablesen.";

/**
 * Sucht Werte, die einer anderen Angabe auf demselben Foto widersprechen. Ergebnis: Feld -> Satz,
 * warum der abgelesene Wert nicht übernommen wird. Geprüft wird dreierlei: Kann der Wert für die
 * Bezugsgröße überhaupt stimmen? Passen kcal und kJ zusammen? Passt der Wert zur Portionsspalte?
 */
function gegenproben(daten, gelesen, basis) {
  const einwaende = {};
  const text = rechnen.zahlGenauAlsText;

  for (const [feld, { zahl }] of Object.entries(gelesen)) {
    if (zahl && rechnen.kannNichtStimmen(feld, zahl, basis)) {
      einwaende[feld] = `Gelesen wurde ${text(zahl)}. Das kann ${rechnen.BASIS_TEXT[basis]} nicht stimmen. ${ABLESEN}`;
    }
  }

  const { kcal } = gelesen;
  const kj = wertLesen(daten.kj);
  if (!einwaende.kcal && kcal.status === "gelesen" && kj.status === "gelesen") {
    if (!rechnen.kcalUndKjPassen(kcal.zahl, kj.zahl)) {
      einwaende.kcal =
        `Gelesen wurden ${text(kcal.zahl)} kcal und ${text(kj.zahl)} kJ. Das passt nicht zusammen. ${ABLESEN}`;
    }
  }

  const menge = daten.portion_menge;
  const spalte = daten.portion_werte;
  const pro100 = basis === rechnen.BASIS_100G || basis === rechnen.BASIS_100ML;
  if (pro100 && brauchbareZahl(menge) && typeof spalte === "object" && spalte !== null) {
    const werte100 = {};
    const wertePortion = {};
    for (const feld of rechnen.NAEHRWERTE) {
      if (gelesen[feld].status === "gelesen" && !einwaende[feld]) werte100[feld] = gelesen[feld].zahl;
      if (brauchbareZahl(spalte[feld])) wertePortion[feld] = spalte[feld];
    }
    for (const feld of rechnen.portionWiderspricht(werte100, wertePortion, menge)) {
      einwaende[feld] =
        `Gelesen wurde ${text(werte100[feld])}. In der Portionsspalte steht aber ` +
        `${text(wertePortion[feld])} für ${text(menge)} ${rechnen.EINHEIT[basis]}. Das passt nicht zusammen. ${ABLESEN}`;
    }
  }
  return einwaende;
}

/**
 * Prüft die Angaben von Claude und macht daraus, was das Formular anzeigt. Nichts wird ungeprüft
 * übernommen: Unbekannte Angaben, unmögliche Zahlen und Widersprüche führen zu einem leeren,
 * markierten Feld.
 */
export function ergebnisBauen(daten) {
  const brauchbar = typeof daten === "object" && daten !== null && !Array.isArray(daten);
  if (!brauchbar || daten instanceof rechnen.Dezimal) throw new Erkennungsfehler("antwort_unbrauchbar");
  if (daten.tabelle_erkannt !== true) return { erkannt: false, meldung: KEINE_TABELLE };

  const bezug = typeof daten.bezug === "string" ? daten.bezug.trim().toLowerCase() : "";
  let basis = null;
  let basisHinweis = "Worauf sich die Werte beziehen, war nicht zu erkennen. Bitte wähle selbst.";
  if (bezug === rechnen.BASIS_100G || bezug === rechnen.BASIS_100ML) {
    basis = bezug;
    basisHinweis = null;
  } else if (bezug === "portion") {
    const angabe = typeof daten.portion_text === "string" ? rechnen.woerter(daten.portion_text).join(" ") : "";
    const portion = [...angabe].slice(0, 60).join("");
    basis = rechnen.BASIS_STUECK;
    basisHinweis =
      `Auf dem Etikett stehen nur Werte pro Portion${portion ? ` (${portion})` : ""}. ` +
      "Sie sind so übernommen, wie sie dort stehen: 1 Stück bedeutet hier 1 Portion.";
  }

  const gelesen = Object.fromEntries(rechnen.NAEHRWERTE.map((feld) => [feld, wertLesen(daten[feld])]));
  const einwaende = gegenproben(daten, gelesen, basis);
  const felder = {};
  const werte = {};
  for (const feld of rechnen.NAEHRWERTE) {
    if (einwaende[feld]) {
      // Der abgelesene Wert widerspricht einer anderen Angabe: Er wird nicht eingetragen.
      werte[feld] = null;
      felder[feld] = { wert: "", status: "widerspruch", hinweis: einwaende[feld] };
      continue;
    }
    const { status, zahl } = gelesen[feld];
    const text = zahl ? rechnen.zahlGenauAlsText(zahl) : "";
    werte[feld] = zahl;
    felder[feld] = { wert: text, status, hinweis: hinweisZu(feld, status, text) };
  }
  if (Object.values(werte).every((zahl) => zahl === null)) return { erkannt: false, meldung: NICHT_LESBAR };
  return {
    erkannt: true,
    basis,
    basis_hinweis: basisHinweis,
    felder,
    warnungen: rechnen.naehrwerteWarnungen(werte),
  };
}

/** Liest die Nährwerttabelle von einem Foto (JPEG als Base64). Ergebnis: die Angaben fürs Formular. */
export async function erkennen(jpeg, schluessel) {
  if (!schluessel) throw new Erkennungsfehler("kein_schluessel");
  const inhalt = JSON.stringify(anfrageBauen(jpeg));
  for (let versuch = 1; ; versuch += 1) {
    const text = await fragen(schluessel, inhalt);
    try {
      return ergebnisBauen(antwortLesen(text));
    } catch (fehler) {
      if (!(fehler instanceof Erkennungsfehler) || !fehler.nochmal || versuch === 2) throw fehler;
    }
  }
}
