/*
 * Backup: macht aus allen Daten eine Datei und prüft eine Datei, bevor sie geladen wird.
 *
 * In der Datei stehen Lebensmittel, Einträge, Mahlzeiten, Ziele und das Körpergewicht. Der Schlüssel für Claude
 * ist nie dabei: speicher.js gibt ihn für ein Backup gar nicht erst heraus.
 */

import * as rechnen from "./rechnen.js";
import { TABELLEN } from "./speicher.js";

const KENNUNG = "ernaehrungsplan-backup";
// Form der Datei. Seit Form 2 steht auch das Körpergewicht darin, und die Makros können nach Körpergewicht
// festgelegt sein. Ältere Dateien lassen sich weiter laden. Eine neuere als diese kann die App noch nicht lesen.
const FORMAT = 2;
const AELTERE_FORMEN = [1];
const MAX_LAENGE = 60_000_000; // Zeichen; ein echtes Backup ist viel kleiner
export const ERINNERN_NACH_TAGEN = 7;
const TAG = 24 * 60 * 60 * 1000; // Millisekunden

/** Die Datei lässt sich nicht laden. Die Meldung ist ein Satz für die Anzeige. */
export class BackupFehler extends Error {}

/** Der Inhalt der Backup-Datei. */
export function backupText(daten, zeitpunkt) {
  return JSON.stringify({ art: KENNUNG, format: FORMAT, erstellt: zeitpunkt.toISOString(), daten });
}

const zweistellig = (wert) => String(wert).padStart(2, "0");

/** Zum Beispiel "Ernaehrung-Backup-2026-12-30.json". Umlaute mag nicht jeder Speicherort. */
export function backupName(zeitpunkt) {
  const teile = [zeitpunkt.getFullYear(), zweistellig(zeitpunkt.getMonth() + 1), zweistellig(zeitpunkt.getDate())];
  return `Ernaehrung-Backup-${teile.join("-")}.json`;
}

// ---------------------------------------------------------------------------
// Eine Datei prüfen
// ---------------------------------------------------------------------------
//
// Jede Zeile wird einzeln geprüft und neu zusammengesetzt. So kommt nur in den Speicher, was die
// App kennt. Stimmt etwas nicht, wird gar nichts geladen.

const nein = () => new BackupFehler("Diese Backup-Datei ist beschädigt. Es wurde nichts geändert.");
const pruefen = (stimmt) => {
  if (!stimmt) throw nein();
};
const istNummer = (wert) => Number.isSafeInteger(wert) && wert > 0;
const istGanzeZahl = (wert, von, bis) => Number.isInteger(wert) && wert >= von && wert <= bis;
const istName = (wert, hoechstens) =>
  typeof wert === "string" &&
  wert !== "" &&
  rechnen.zeichenAnzahl(wert) <= hoechstens &&
  rechnen.woerter(wert).join(" ") === wert;

/** Eine Zahl als Text, genau so, wie die App sie speichert, zum Beispiel "58.7". */
function zahlAusText(wert) {
  pruefen(typeof wert === "string" && wert.length <= 13 && /^[0-9]+(?:\.[0-9]+)?$/.test(wert));
  const zahl = rechnen.zahlAusSpeicher(wert);
  pruefen(rechnen.zahlZumSpeichern(zahl) === wert);
  return zahl;
}

function werteAus(zeile) {
  pruefen(istName(zeile.name, rechnen.MAX_NAME) && rechnen.BASEN.includes(zeile.basis));
  const werte = { name: zeile.name, basis: zeile.basis };
  for (const feld of rechnen.NAEHRWERTE) {
    const fehlt = zeile[feld] === null && rechnen.DARF_FEHLEN.includes(feld);
    if (!fehlt) zahlAusText(zeile[feld]);
    werte[feld] = zeile[feld];
  }
  return werte;
}

const ZEILEN = {
  lebensmittel(zeile) {
    pruefen(istNummer(zeile.id));
    return { id: zeile.id, ...werteAus(zeile) };
  },
  eintraege(zeile) {
    pruefen(istNummer(zeile.id) && istNummer(zeile.mahlzeit) && rechnen.istDatum(zeile.datum));
    pruefen(zahlAusText(zeile.menge).ziffern > 0n);
    const { id, datum, mahlzeit, menge } = zeile;
    return { id, datum, mahlzeit, menge, ...werteAus(zeile) };
  },
  mahlzeiten(zeile) {
    pruefen(istNummer(zeile.id) && istName(zeile.name, rechnen.MAX_MAHLZEITNAME) && istNummer(zeile.platz));
    pruefen(zeile.entfernt_am === null || rechnen.istDatum(zeile.entfernt_am));
    const { id, name, platz, entfernt_am } = zeile;
    return { id, name, platz, entfernt_am };
  },
  ziele(zeile) {
    pruefen(rechnen.istDatum(zeile.ab) && istGanzeZahl(zeile.kcal, 1, rechnen.MAX_KALORIENZIEL));
    return { ab: zeile.ab, kcal: zeile.kcal };
  },
  makro_anteile(zeile) {
    pruefen(rechnen.istDatum(zeile.ab) && rechnen.MAKROS.every((makro) => istGanzeZahl(zeile[makro], 0, 100)));
    pruefen(rechnen.MAKROS.reduce((bisher, makro) => bisher + zeile[makro], 0) === 100);
    const { ab, kohlenhydrate, eiweiss, fett } = zeile;
    const neu = { ab, kohlenhydrate, eiweiss, fett };
    // Nach Körpergewicht: die beiden Faktoren und, wenn so gerechnet wird, die Ziele in Gramm.
    if ("faktor_fett" in zeile || "faktor_eiweiss" in zeile) {
      for (const feld of ["faktor_fett", "faktor_eiweiss"]) {
        pruefen(rechnen.istFaktor(zahlAusText(zeile[feld])));
        neu[feld] = zeile[feld];
      }
    }
    if ("modus" in zeile) {
      const gramm = [zeile.gramm_fett, zeile.gramm_eiweiss];
      pruefen(zeile.modus === "gewicht" && gramm.every((wert) => istGanzeZahl(wert, 0, rechnen.MAX_GRAMM_ZIEL)));
      Object.assign(neu, { modus: "gewicht", gramm_fett: zeile.gramm_fett, gramm_eiweiss: zeile.gramm_eiweiss });
    }
    return neu;
  },
  grenzen(zeile) {
    const { ab, zucker, ballaststoffe } = zeile;
    pruefen(rechnen.istDatum(ab) && [zucker, ballaststoffe].every((wert) => istGanzeZahl(wert, 1, rechnen.MAX_TAGESWERT)));
    return { ab, zucker, ballaststoffe };
  },
  gewichte(zeile) {
    pruefen(rechnen.istDatum(zeile.datum) && rechnen.istGewicht(zahlAusText(zeile.kg)));
    return { datum: zeile.datum, kg: zeile.kg };
  },
};

const istAngabe = (wert) => typeof wert === "object" && wert !== null && !Array.isArray(wert);

/**
 * Prüft den Inhalt einer Datei. Ergebnis: { erstellt, daten }. Sonst ein BackupFehler.
 */
export function backupLesen(text) {
  const keinBackup = new BackupFehler("Diese Datei ist kein Backup dieser App. Es wurde nichts geändert.");
  if (typeof text !== "string" || text.length > MAX_LAENGE) throw keinBackup;
  let inhalt;
  try {
    inhalt = JSON.parse(text.replace(/^\uFEFF/, ""));
  } catch (fehler) {
    // Beginnt die Datei wie ein Backup, ist aber nicht lesbar, wurde sie unterwegs abgeschnitten.
    throw text.slice(0, 200).includes(KENNUNG) ? nein() : keinBackup;
  }
  if (!istAngabe(inhalt) || inhalt.art !== KENNUNG) throw keinBackup;
  if (Number.isInteger(inhalt.format) && inhalt.format > FORMAT) {
    throw new BackupFehler(
      "Dieses Backup stammt aus einer neueren Version der App. Öffne die App einmal mit Internet, " +
        "damit sie sich aktualisiert, und versuch es dann noch einmal. Es wurde nichts geändert."
    );
  }
  const erstellt = new Date(inhalt.erstellt);
  const aelter = AELTERE_FORMEN.includes(inhalt.format);
  pruefen((inhalt.format === FORMAT || aelter) && istAngabe(inhalt.daten) && !Number.isNaN(erstellt.getTime()));

  const daten = {};
  for (const tabelle of TABELLEN) {
    // Ein älteres Backup kennt das Körpergewicht noch nicht. Dann gibt es dazu eben keine Einträge.
    const zeilen = aelter && tabelle === "gewichte" && !(tabelle in inhalt.daten) ? [] : inhalt.daten[tabelle];
    pruefen(Array.isArray(zeilen) && zeilen.every(istAngabe));
    daten[tabelle] = zeilen.map(ZEILEN[tabelle]);
    const schluessel = daten[tabelle].map((zeile) => zeile.id ?? zeile.ab ?? zeile.datum);
    pruefen(new Set(schluessel).size === schluessel.length); // nichts doppelt
  }
  // Jeder Eintrag gehört zu einer Mahlzeit, und mindestens eine gibt es noch, ohne doppelte Namen.
  const nummern = new Set(daten.mahlzeiten.map((mahlzeit) => mahlzeit.id));
  pruefen(daten.eintraege.every((eintrag) => nummern.has(eintrag.mahlzeit)));
  const namen = daten.mahlzeiten.filter((eine) => eine.entfernt_am === null).map((eine) => rechnen.gefaltet(eine.name));
  pruefen(namen.length > 0 && new Set(namen).size === namen.length);
  return { erstellt: erstellt.toISOString(), daten };
}

// ---------------------------------------------------------------------------
// Erinnerung
// ---------------------------------------------------------------------------

/**
 * Ist es Zeit für ein neues Backup? `letztes` und `eingerichtet` sind Zeitpunkte als Text oder null.
 * Wer noch nie eines gespeichert hat, wird 7 Tage nach dem Einrichten erinnert.
 * Ergebnis: { faellig, tage }. "tage" zählt wie im Kalender: Das Backup von gestern ist 1 Tag alt.
 * null heißt: Es gibt noch keines.
 */
export function backupFaellig(letztes, eingerichtet, jetzt) {
  if (!letztes && !eingerichtet) return { faellig: false, tage: null };
  const seit = new Date(letztes || eingerichtet);
  const kalendertag = (zeit) => Date.UTC(zeit.getFullYear(), zeit.getMonth(), zeit.getDate()) / TAG;
  return {
    faellig: jetzt.getTime() - seit.getTime() > ERINNERN_NACH_TAGEN * TAG,
    tage: letztes ? Math.max(0, kalendertag(jetzt) - kalendertag(seit)) : null,
  };
}
