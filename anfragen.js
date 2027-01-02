/*
 * Anfragen: das Bindeglied zwischen der Oberfläche (app.js) und dem Rest.
 *
 * Die Oberfläche fragt zum Beispiel "GET /api/tag/2026-12-30" und bekommt fertige Texte für die
 * Anzeige zurück. Das sieht aus wie ein Gespräch mit einem Server im Internet, läuft aber
 * vollständig auf diesem Gerät. Eingaben kommen als Text (z. B. "12,5"). Geprüft und gerechnet
 * wird in rechnen.js, gespeichert in speicher.js.
 */

import * as rechnen from "./rechnen.js";
import * as speicher from "./speicher.js";
import { backupFaellig, BackupFehler, backupLesen, backupName, backupText } from "./backup.js";
import { erkennen, Erkennungsfehler } from "./erkennung.js";

const { Eingabefehler } = rechnen;
const NAME_VERGEBEN = "Eine Mahlzeit mit diesem Namen gibt es schon.";

/** Das heutige Datum nach der Uhr dieses Geräts, in der Form JJJJ-MM-TT. */
function heute() {
  const jetzt = new Date();
  const zweistellig = (zahl) => String(zahl).padStart(2, "0");
  return `${jetzt.getFullYear()}-${zweistellig(jetzt.getMonth() + 1)}-${zweistellig(jetzt.getDate())}`;
}

/** Eine Anfrage, die mit einem Status und einer Meldung beantwortet wird, ohne dass etwas kaputt ist. */
class Absage extends Error {
  constructor(status, inhalt) {
    super(inhalt.fehler);
    this.status = status;
    this.inhalt = inhalt;
  }
}

// ---------------------------------------------------------------------------
// Die einzelnen Anfragen
// ---------------------------------------------------------------------------

/** Ein Tag: Mahlzeiten, Einträge, Summen, Ziele und die Tabelle für den Bereich "Nährwerte". */
async function tagZeigen(datum) {
  rechnen.datumPruefen(datum);
  const { eintraege, mahlzeiten, kalorienziel, anteile, grenzen, koerper } = await speicher.tagHolen(datum);
  const ansicht = rechnen.tagesansicht(eintraege, mahlzeiten, kalorienziel, anteile, grenzen, koerper.gramm);
  const jetzt = heute();
  const { kalorienziel: aktuell } = await speicher.zieleFuer(jetzt);
  Object.assign(ansicht.kalorienziel, {
    heute: jetzt,
    tag_ist_vergangen: datum < jetzt,
    aktuelles_ziel: aktuell === null ? null : String(aktuell),
  });
  return { datum, ...ansicht };
}

async function eintragen(datum, daten) {
  rechnen.datumPruefen(datum);
  const mahlzeit = rechnen.mahlzeitPruefen(daten.mahlzeit);
  if (!Number.isSafeInteger(daten.lebensmittel_id)) {
    throw new Eingabefehler({ lebensmittel: "Bitte ein Lebensmittel auswählen." });
  }
  const menge = rechnen.mengePruefen(daten.menge);
  return { id: await speicher.eintragHinzufuegen(datum, mahlzeit, daten.lebensmittel_id, menge) };
}

async function kopieren(quelle, daten) {
  rechnen.datumPruefen(quelle);
  const ziel = rechnen.datumPruefen(daten.ziel, "ziel");
  if (quelle === ziel) throw new Eingabefehler({ ziel: "Bitte einen anderen Tag als Ziel wählen." });
  // Für Einträge aus entfernten Mahlzeiten: in welche Mahlzeit sie beim Kopieren kommen.
  const wohin = Object.fromEntries(Object.entries(daten.wohin || {}).filter(([, neue]) => Number.isSafeInteger(neue)));
  try {
    return { kopiert: await speicher.tagKopieren(quelle, ziel, daten.ersetzen === true, wohin) };
  } catch (fehler) {
    if (fehler.art === "quelle_leer") {
      throw new Eingabefehler({ ziel: "An diesem Tag ist nichts eingetragen. Es gibt nichts zu kopieren." });
    }
    if (fehler.art === "entfernte_mahlzeiten") {
      throw new Absage(409, {
        fehler: "Bitte wähle, wohin die Einträge aus entfernten Mahlzeiten sollen.",
        entfernte_mahlzeiten: fehler.mahlzeiten,
      });
    }
    if (fehler.art === "ziel_nicht_leer") {
      throw new Absage(409, { fehler: "Am Zieltag ist schon etwas eingetragen.", ziel_hat_eintraege: fehler.anzahl });
    }
    throw fehler;
  }
}

/** Beim Anlegen und Umbenennen: Ein Name, den es schon gibt, wird am Feld "name" gemeldet. */
async function mitFreiemNamen(aufgabe) {
  try {
    return await aufgabe();
  } catch (fehler) {
    if (fehler.art === "name_vergeben") throw new Eingabefehler({ name: NAME_VERGEBEN });
    throw fehler;
  }
}

async function mahlzeitEntfernen(nummer, daten) {
  const wasTun = daten.eintraege ?? null;
  let ziel = null;
  if (wasTun === "verschieben") {
    ziel = rechnen.mahlzeitPruefen(daten.ziel, "ziel");
    if (ziel === nummer) throw new Eingabefehler({ ziel: "Bitte eine andere Mahlzeit wählen." });
  } else if (wasTun !== null && wasTun !== "loeschen") {
    throw new Eingabefehler({ eintraege: "Bitte wählen: verschieben oder löschen." });
  }
  try {
    return { ok: true, ...(await speicher.mahlzeitEntfernen(nummer, heute(), wasTun, ziel)) };
  } catch (fehler) {
    if (fehler.art === "letzte_mahlzeit") throw new Absage(409, { fehler: "Mindestens eine Mahlzeit muss bleiben." });
    if (fehler.art === "eintraege_vorhanden") {
      throw new Absage(409, {
        fehler: "In dieser Mahlzeit ist ab heute noch etwas eingetragen.",
        eintraege_ab_heute: fehler.anzahl,
        tage_ab_heute: fehler.tage,
      });
    }
    throw fehler;
  }
}

/** Führt mehrere Prüfungen aus und meldet alle Fehler zusammen. Ergebnis: was jede Prüfung geliefert hat. */
function zusammenPruefen(...pruefungen) {
  const fehler = {};
  const ergebnisse = pruefungen.map((pruefung) => {
    try {
      return pruefung();
    } catch (einzelfehler) {
      if (!(einzelfehler instanceof Eingabefehler)) throw einzelfehler;
      Object.assign(fehler, einzelfehler.felder);
      return null;
    }
  });
  if (Object.keys(fehler).length > 0) throw new Eingabefehler(fehler);
  return ergebnisse;
}

/** Ersteinrichtung: Kalorienziel und Verteilung zusammen. */
async function einrichten(daten) {
  if (daten.spaeter === true) {
    await speicher.einrichten(null, null, heute(), new Date().toISOString());
    return { ok: true };
  }
  const [kcal, anteile] = zusammenPruefen(
    () => rechnen.kalorienzielPruefen(daten.kcal),
    () => rechnen.anteilePruefen(daten)
  );
  await speicher.einrichten(kcal, anteile, heute(), new Date().toISOString());
  return { ok: true };
}

/**
 * Die Seite "Tagesziele": Kalorienziel, Verteilung und die beiden Tageswerte. Stimmt etwas nicht, bleibt alles, wie es war.
 *
 * Die Makros gelten entweder nach Prozent oder nach Körpergewicht (modus "gewicht"). Dann stehen Fett und Eiweiß
 * in Gramm fest, so wie sie zuvor aus der Empfehlung übernommen wurden, und die Kohlenhydrate bekommen den Rest.
 */
async function tageszieleSpeichern(daten) {
  const ab = heute();
  const bisher = await speicher.zieleFuer(ab);
  // Gibt es noch gar kein Kalorienziel, darf das Feld leer bleiben. So lassen sich die anderen Werte trotzdem ändern.
  const ohneZiel = daten.kcal === "" && bisher.kalorienziel === null;
  const nachGewicht = daten.modus === "gewicht";
  const mitFaktoren = "faktor_fett" in daten || "faktor_eiweiss" in daten;
  const [kcal, anteile, grenzen, faktoren, gramm] = zusammenPruefen(
    () => (ohneZiel ? null : rechnen.kalorienzielPruefen(daten.kcal)),
    () => rechnen.anteilePruefen(daten),
    () => rechnen.grenzenPruefen(daten),
    () => (nachGewicht || mitFaktoren ? rechnen.faktorenPruefen(daten) : null),
    () => (nachGewicht ? rechnen.grammZielePruefen(daten) : null)
  );
  if (nachGewicht && kcal === null) {
    throw new Eingabefehler({ makros: "Für Ziele nach Körpergewicht braucht es ein Kalorienziel." });
  }
  if (nachGewicht && rechnen.kohlenhydrateAus(kcal, gramm) === null) {
    throw new Eingabefehler({ makros: ZU_WENIG_KCAL });
  }
  // Wer dazu nichts mitschickt, lässt es, wie es ist.
  let koerper = null;
  if ("modus" in daten || mitFaktoren) {
    koerper = {
      modus: nachGewicht ? "gewicht" : "prozent",
      gramm,
      faktoren: faktoren
        ? { fett: rechnen.zahlZumSpeichern(faktoren.fett), eiweiss: rechnen.zahlZumSpeichern(faktoren.eiweiss) }
        : bisher.koerper.faktoren,
    };
  }
  await speicher.tageszieleSetzen(kcal, anteile, grenzen, ab, koerper);
  return { ok: true };
}

// ----- Körpergewicht -----

const ZU_WENIG_KCAL = "Dein Kalorienziel reicht für so viel Fett und Eiweiß nicht aus.";
const kgText = (kg) => rechnen.zahlAlsText(kg, 1);

/** Kurz, was die anderen Ansichten wissen müssen: der letzte Eintrag und ob für heute schon einer da ist. */
async function gewichtStand() {
  const jetzt = heute();
  const eintraege = (await speicher.gewichteHolen()).filter((eintrag) => eintrag.datum <= jetzt);
  const letzter = eintraege[eintraege.length - 1] || null;
  return {
    heute: jetzt,
    anzahl: eintraege.length,
    letzter: letzter && { datum: letzter.datum, kg: kgText(letzter.kg) },
    heute_eingetragen: letzter !== null && letzter.datum === jetzt,
  };
}

/** Die Seite "Gewicht" für einen Zeitraum, dazu alle Einträge, der neueste zuerst. */
async function gewichtVerlauf(zeitraum) {
  if (!rechnen.ZEITRAEUME.includes(zeitraum)) throw new Absage(404, { fehler: "Diesen Zeitraum gibt es nicht." });
  const jetzt = heute();
  const eintraege = await speicher.gewichteHolen();
  return {
    heute: jetzt,
    ...rechnen.gewichtsVerlauf(eintraege, zeitraum, jetzt),
    eintraege: eintraege.map(({ datum, kg }) => ({ datum, kg: kgText(kg) })).reverse(),
  };
}

/** Ein Eintrag je Tag: Gibt es für den Tag schon einen, wird er geändert. `bisher`: von diesem Tag zieht er um. */
async function gewichtEintragen(datum, daten) {
  const jetzt = heute();
  const [tag, kg, bisher] = zusammenPruefen(
    () => rechnen.gewichtsdatumPruefen(datum, jetzt),
    () => rechnen.gewichtPruefen(daten.kg),
    () => (daten.bisher === null || daten.bisher === undefined ? null : rechnen.datumPruefen(daten.bisher, "bisher"))
  );
  await speicher.gewichtSetzen(tag, kg, bisher);
  return { ok: true, datum: tag, kg: kgText(kg) };
}

/**
 * Die Empfehlung nach Körpergewicht, so wie sie auf der Seite "Tagesziele" steht. Gespeichert wird hier nichts.
 * daten: was gerade in den Feldern steht (kcal und die beiden Faktoren) und die schon übernommenen Ziele in Gramm.
 * Ergebnis: die Grundlage (welches Gewicht), die Empfehlung, die übernommenen Ziele und ob beide sich unterscheiden.
 */
async function empfehlungZeigen(daten) {
  const grundlage = rechnen.gewichtsGrundlage(await speicher.gewichteHolen(), heute());
  const lesbar = (pruefung) => {
    try {
      return pruefung();
    } catch (fehler) {
      if (!(fehler instanceof Eingabefehler)) throw fehler;
      return null;
    }
  };
  const kcal = lesbar(() => rechnen.kalorienzielPruefen(daten.kcal));
  const faktoren = lesbar(() => rechnen.faktorenPruefen(daten));
  const ziel = lesbar(() => rechnen.grammZielePruefen(daten));
  // Fett und Eiweiß in Gramm, dazu die Kohlenhydrate aus dem, was vom Kalorienziel bleibt.
  const zeigen = (gramm) => {
    const kohlenhydrate = kcal === null ? null : rechnen.kohlenhydrateAus(kcal, gramm);
    return {
      fett: String(gramm.fett),
      eiweiss: String(gramm.eiweiss),
      kohlenhydrate: kohlenhydrate === null ? null : String(kohlenhydrate),
      anteile: kohlenhydrate === null ? null : rechnen.anteileAusGramm({ ...gramm, kohlenhydrate }),
      reicht: kohlenhydrate !== null,
    };
  };
  const empfohlen = grundlage && faktoren ? rechnen.makroEmpfehlung(grundlage.kg, faktoren) : null;
  return {
    grundlage: grundlage && { art: grundlage.art, kg: kgText(grundlage.kg), datum: grundlage.datum, anzahl: grundlage.anzahl },
    kcal: kcal === null ? null : String(kcal),
    faktoren_lesbar: faktoren !== null,
    empfehlung: empfohlen && zeigen(empfohlen),
    ziel: ziel && zeigen(ziel),
    neu: Boolean(empfohlen && ziel) && (empfohlen.fett !== ziel.fett || empfohlen.eiweiss !== ziel.eiweiss),
    hinweis: kcal !== null && empfohlen && rechnen.kohlenhydrateAus(kcal, empfohlen) === null ? ZU_WENIG_KCAL : null,
  };
}

// ----- Schlüssel für Claude -----

/** Zeigt nur, ob es einen Schlüssel gibt, und seine letzten vier Zeichen. Der ganze kommt nie zurück. */
async function schluesselZeigen() {
  const schluessel = await speicher.geraetLesen("schluessel");
  return { vorhanden: schluessel !== null, ende: schluessel === null ? null : schluessel.slice(-4) };
}

async function schluesselSpeichern(daten) {
  const schluessel = typeof daten.schluessel === "string" ? daten.schluessel.replace(/\s+/g, "") : "";
  const nein = (text) => new Eingabefehler({ schluessel: text });
  if (!schluessel) throw nein("Bitte den Schlüssel einfügen.");
  if (!/^sk-ant-[\x21-\x7e]{8,400}$/.test(schluessel)) {
    throw nein("Das ist kein Schlüssel von Anthropic. Er beginnt mit „sk-ant-“.");
  }
  if (schluessel.startsWith("sk-ant-admin")) {
    throw nein("Das ist ein Admin-Schlüssel. Er kann keine Fotos lesen. Bitte leg einen normalen Schlüssel an.");
  }
  await speicher.geraetSchreiben("schluessel", schluessel);
  return schluesselZeigen();
}

// ----- Backup -----

async function backupStand() {
  const letztes = await speicher.geraetLesen("letztes_backup");
  const stand = backupFaellig(letztes, await speicher.geraetLesen("eingerichtet"), new Date());
  return { letztes, ...stand };
}

async function backupErstellen() {
  const jetzt = new Date();
  return { name: backupName(jetzt), text: backupText(await speicher.allesLesen(), jetzt), erstellt: jetzt.toISOString() };
}

/** Sieht nach, was in einer Backup-Datei steht, ohne etwas zu ändern. Daneben: was sie ersetzen würde. */
async function backupAnsehen(daten) {
  const { erstellt, daten: neue } = backupLesen(daten.text);
  const jetzige = await speicher.allesLesen();
  const zaehlen = (alle) => ({ lebensmittel: alle.lebensmittel.length, eintraege: alle.eintraege.length, gewichte: alle.gewichte.length });
  return { erstellt, backup: zaehlen(neue), jetzt: zaehlen(jetzige) };
}

async function backupLaden(daten) {
  const { erstellt, daten: neue } = backupLesen(daten.text);
  await speicher.allesErsetzen(neue, { eingerichtet: new Date().toISOString(), letztes_backup: erstellt });
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Welche Adresse macht was?
// ---------------------------------------------------------------------------

const nummer = (text) => Number(text);

function nummernPruefen(nummern) {
  if (Array.isArray(nummern) && nummern.every(Number.isSafeInteger)) return nummern;
  throw new Eingabefehler({ nummern: "Bitte eine Liste von Nummern angeben." });
}

// Je Zeile: Methode, Adresse, Aufgabe. Die Teile in Klammern bekommt die Aufgabe zuerst, dann
// die mitgeschickten Daten und den Suchtext. Status 200 gilt, wenn nichts anderes dasteht.
const WEGE = [
  ["GET", /^\/api\/lebensmittel$/, async (_, suche) => ({
    lebensmittel: (await speicher.lebensmittelListe(suche)).map(rechnen.lebensmittelAnsicht),
  })],
  ["POST", /^\/api\/lebensmittel$/, async (daten) => ({
    id: await speicher.lebensmittelAnlegen(rechnen.lebensmittelPruefen(daten)),
  }), 201],
  ["PUT", /^\/api\/lebensmittel\/([0-9]{1,15})$/, async (id, daten) => {
    await speicher.lebensmittelAendern(nummer(id), rechnen.lebensmittelPruefen(daten));
    return { ok: true };
  }],
  ["DELETE", /^\/api\/lebensmittel\/([0-9]{1,15})$/, async (id) => {
    await speicher.lebensmittelLoeschen(nummer(id));
    return { ok: true };
  }],

  // Nährwerte von einem Foto ablesen. Das Ergebnis füllt nur das Formular: Gespeichert wird nichts.
  ["POST", /^\/api\/naehrwerte\/erkennen$/, async (daten) =>
    erkennen(daten.bild, await speicher.geraetLesen("schluessel"))],
  // Nährwerte gegenprüfen, während nach einem Foto noch korrigiert wird
  ["POST", /^\/api\/naehrwerte\/pruefen$/, async (daten) => ({
    warnungen: rechnen.naehrwerteWarnungen(rechnen.naehrwerteSoweitLesbar(daten)),
  })],

  ["GET", /^\/api\/tag\/([^/]+)$/, tagZeigen],
  ["POST", /^\/api\/tag\/([^/]+)\/eintraege$/, eintragen, 201],
  ["POST", /^\/api\/tag\/([^/]+)\/kopieren$/, kopieren],
  ["PUT", /^\/api\/eintraege\/([0-9]{1,15})$/, async (id, daten) => {
    await speicher.eintragMengeAendern(nummer(id), rechnen.mengePruefen(daten.menge));
    return { ok: true };
  }],
  // So viele kcal wären es bei einer anderen Menge. Das steht beim Tippen da, gespeichert wird nichts.
  ["POST", /^\/api\/eintraege\/([0-9]{1,15})\/kcal$/, async (id, daten) => {
    const menge = rechnen.mengePruefen(daten.menge);
    const eintrag = await speicher.eintragHolen(nummer(id));
    return { kcal: rechnen.zahlAlsText(rechnen.eintragBerechnen(eintrag, eintrag.basis, menge).kcal, 0) };
  }],
  // Der entfernte Eintrag kommt mit zurück. "Rückgängig" legt ihn damit genau so wieder zurück.
  ["DELETE", /^\/api\/eintraege\/([0-9]{1,15})$/, async (id) => (
    { ok: true, eintrag: await speicher.eintragLoeschen(nummer(id)) }
  )],
  ["POST", /^\/api\/eintraege\/zuruecklegen$/, async ({ eintrag }) => {
    await speicher.eintragZuruecklegen(eintrag);
    return { ok: true };
  }],
  // Mehrere Einträge in einem Zug: So lässt sich "Von gestern übernehmen" rückgängig machen.
  ["POST", /^\/api\/eintraege\/entfernen$/, async ({ nummern }) => {
    await speicher.eintraegeLoeschen(nummernPruefen(nummern));
    return { ok: true };
  }],

  // Einstellungen. Jede Änderung gilt ab heute, frühere Tage behalten, was damals galt.
  ["GET", /^\/api\/einstellungen$/, async () => {
    const jetzt = heute();
    const { kalorienziel, anteile, grenzen, koerper } = await speicher.zieleFuer(jetzt);
    return { heute: jetzt, ...rechnen.einstellungenAnsicht(kalorienziel, anteile, grenzen, koerper) };
  }],
  ["PUT", /^\/api\/tagesziele$/, tageszieleSpeichern],
  ["POST", /^\/api\/makro-empfehlung$/, empfehlungZeigen],

  // Körpergewicht: je Tag höchstens ein Eintrag
  ["GET", /^\/api\/gewicht$/, gewichtStand],
  ["GET", /^\/api\/gewicht\/verlauf\/([^/]+)$/, gewichtVerlauf],
  ["GET", /^\/api\/gewicht\/([^/]+)$/, async (datum) => {
    const eintrag = await speicher.gewichtHolen(rechnen.datumPruefen(datum));
    return { datum, kg: eintrag ? kgText(eintrag.kg) : null };
  }],
  ["PUT", /^\/api\/gewicht\/([^/]+)$/, gewichtEintragen],
  // Der entfernte Eintrag kommt mit zurück. "Rückgängig" legt ihn damit genau so wieder zurück.
  ["DELETE", /^\/api\/gewicht\/([^/]+)$/, async (datum) => (
    { ok: true, eintrag: await speicher.gewichtLoeschen(rechnen.datumPruefen(datum)) }
  )],
  ["POST", /^\/api\/gewicht\/zuruecklegen$/, async ({ eintrag }) => {
    const zeile = eintrag || {};
    const [datum, kg] = zusammenPruefen(() => rechnen.datumPruefen(zeile.datum), () => rechnen.gewichtPruefen(zeile.kg));
    await speicher.gewichtZuruecklegen(datum, kg);
    return { ok: true };
  }],
  // Dasselbe einzeln. "Ziel ändern" im Bereich "Tag" ändert nur das Kalorienziel.
  ["PUT", /^\/api\/kalorienziel$/, async (daten) => {
    const [kcal, ab] = [rechnen.kalorienzielPruefen(daten.kcal), heute()];
    await speicher.zielSetzen(kcal, ab);
    return { ok: true, kcal: String(kcal), ab };
  }],
  ["PUT", /^\/api\/makro-anteile$/, async (daten) => {
    const [anteile, ab] = [rechnen.anteilePruefen(daten), heute()];
    await speicher.anteileSetzen(anteile, ab);
    return { ok: true, anteile, ab };
  }],
  ["PUT", /^\/api\/grenzen$/, async (daten) => {
    const [grenzen, ab] = [rechnen.grenzenPruefen(daten), heute()];
    await speicher.grenzenSetzen(grenzen, ab);
    return { ok: true, grenzen, ab };
  }],

  // Die eigenen Mahlzeiten
  ["GET", /^\/api\/mahlzeiten$/, async () => {
    const jetzt = heute();
    return { heute: jetzt, mahlzeiten: await speicher.mahlzeitenZumBearbeiten(jetzt) };
  }],
  ["POST", /^\/api\/mahlzeiten$/, async (daten) => {
    const name = rechnen.mahlzeitnamePruefen(daten.name);
    return { id: await mitFreiemNamen(() => speicher.mahlzeitAnlegen(name)) };
  }, 201],
  ["PUT", /^\/api\/mahlzeiten\/([0-9]{1,15})$/, async (id, daten) => {
    const name = rechnen.mahlzeitnamePruefen(daten.name);
    await mitFreiemNamen(() => speicher.mahlzeitUmbenennen(nummer(id), name));
    return { ok: true };
  }],
  ["PUT", /^\/api\/mahlzeiten\/reihenfolge$/, async ({ nummern }) => {
    await speicher.mahlzeitenOrdnen(nummernPruefen(nummern));
    return { ok: true };
  }],
  ["POST", /^\/api\/mahlzeiten\/([0-9]{1,15})\/entfernen$/, (id, daten) => mahlzeitEntfernen(nummer(id), daten)],

  // Ersteinrichtung
  ["GET", /^\/api\/einrichten$/, async () => ({ fertig: (await speicher.geraetLesen("eingerichtet")) !== null })],
  ["POST", /^\/api\/einrichten$/, einrichten],
  ["POST", /^\/api\/dauerhaft$/, async () => ({ zugesagt: await speicher.dauerhaftSpeichern() })],

  // Schlüssel für Claude: nur auf diesem Gerät, nie im Backup
  ["GET", /^\/api\/schluessel$/, schluesselZeigen],
  ["PUT", /^\/api\/schluessel$/, schluesselSpeichern],
  ["DELETE", /^\/api\/schluessel$/, async () => {
    await speicher.geraetLoeschen("schluessel");
    return schluesselZeigen();
  }],

  // Backup
  ["GET", /^\/api\/backup$/, backupStand],
  ["POST", /^\/api\/backup\/erstellen$/, backupErstellen],
  ["POST", /^\/api\/backup\/gespeichert$/, async ({ erstellt }) => {
    await speicher.geraetSchreiben("letztes_backup", erstellt);
    return backupStand();
  }],
  ["POST", /^\/api\/backup\/ansehen$/, backupAnsehen],
  ["POST", /^\/api\/backup\/laden$/, backupLaden],
];

async function beantworten(methode, adresse, daten) {
  const { pathname, searchParams } = new URL(adresse, "https://geraet.invalid");
  for (const [erlaubt, form, aufgabe, status = 200] of WEGE) {
    const treffer = erlaubt === methode && form.exec(pathname);
    if (treffer) {
      const teile = treffer.slice(1).map(decodeURIComponent);
      return { status, inhalt: await aufgabe(...teile, daten, searchParams.get("suche") || "") };
    }
  }
  throw new Absage(404, { fehler: "Diese Adresse gibt es in der App nicht." });
}

/**
 * Stellt eine Anfrage. Ergebnis: { ok, status, inhalt }. Auch wenn etwas schiefgeht, kommt eine
 * Antwort mit einer verständlichen Meldung in `inhalt.fehler`.
 */
export async function anfrage(methode, adresse, daten = {}) {
  let antwort;
  try {
    antwort = await beantworten(methode, adresse, daten);
  } catch (fehler) {
    if (fehler instanceof Absage) antwort = { status: fehler.status, inhalt: fehler.inhalt };
    else if (fehler instanceof Eingabefehler) {
      antwort = { status: 400, inhalt: { fehler: fehler.message, felder: fehler.felder } };
    } else if (fehler instanceof speicher.NichtGefunden) antwort = { status: 404, inhalt: { fehler: fehler.message } };
    else if (fehler instanceof BackupFehler) antwort = { status: 422, inhalt: { fehler: fehler.message } };
    else if (fehler instanceof Erkennungsfehler) {
      antwort = { status: 502, inhalt: { fehler: fehler.message, art: fehler.art } };
    } else if (fehler && fehler.name === "QuotaExceededError") {
      const text = "Auf diesem Gerät ist kein Platz mehr frei. Es wurde nichts gespeichert.";
      antwort = { status: 507, inhalt: { fehler: text } };
    } else {
      console.error(fehler);
      const text = "Da ist etwas schiefgegangen. Bitte versuch es noch einmal.";
      antwort = { status: 500, inhalt: { fehler: text } };
    }
  }
  return { ok: antwort.status < 400, ...antwort };
}
