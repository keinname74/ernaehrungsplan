/*
 * Speichern: liest und schreibt die Daten auf diesem Gerät (IndexedDB heißt der Speicher des Browsers).
 *
 * Wichtig: Jeder Tageseintrag enthält eine eigene Kopie von Name und Nährwerten des Lebensmittels.
 * Deshalb bleiben eingetragene Tage unverändert, wenn ein Lebensmittel später geändert oder
 * gelöscht wird.
 *
 * Zahlen stehen als Text im Speicher (z. B. "58.7"), damit sie genau bleiben. null heißt "unbekannt".
 */

import * as rechnen from "./rechnen.js";

const DATENBANK = "ernaehrungsplan";
const STAND = 2; // Stand des Aufbaus. Kommt später etwas dazu, wird er erhöht (siehe aufbauen).

// Alles, was in ein Backup gehört:
export const TABELLEN = ["lebensmittel", "eintraege", "mahlzeiten", "ziele", "makro_anteile", "grenzen", "gewichte"];
// Was nur dieses Gerät angeht und nie in ein Backup kommt, vor allem der Schlüssel für Claude:
const GERAET = "geraet";

/** Das Lebensmittel, den Eintrag oder die Mahlzeit gibt es nicht (mehr). */
export class NichtGefunden extends Error {}

/** Etwas geht so nicht, zum Beispiel weil am Zieltag schon etwas steht. `art` sagt, was los ist. */
export class Hindernis extends Error {
  constructor(art, angaben = {}) {
    super(art);
    this.art = art;
    Object.assign(this, angaben);
  }
}

// ---------------------------------------------------------------------------
// Verbindung zum Speicher
// ---------------------------------------------------------------------------

/** Legt an, was im Speicher fehlt. Vorhandene Daten bleiben dabei immer erhalten. */
function aufbauen(db, bisher) {
  if (bisher < 1) {
    db.createObjectStore("lebensmittel", { keyPath: "id", autoIncrement: true });
    db.createObjectStore("eintraege", { keyPath: "id", autoIncrement: true }).createIndex("datum", "datum");
    // Eine Mahlzeit hat einen Namen und einen Platz in der Reihenfolge. Ein Eintrag merkt sich nur
    // ihre Nummer, darum gilt ein neuer Name sofort für alle Tage. Eine entfernte Mahlzeit wird
    // nicht gelöscht, sondern bekommt den Tag, an dem sie entfernt wurde. So bleiben frühere Tage,
    // wie sie waren.
    const mahlzeiten = db.createObjectStore("mahlzeiten", { keyPath: "id", autoIncrement: true });
    rechnen.STANDARD_MAHLZEITEN.forEach((name, stelle) => {
      mahlzeiten.add({ name, platz: stelle + 1, entfernt_am: null });
    });
    // Ziele gelten immer ab einem Tag. Für einen Tag zählt der jüngste Eintrag, der nicht nach ihm
    // liegt: Ein neues Ziel gilt so ab heute, und frühere Tage behalten ihr damaliges.
    db.createObjectStore("ziele", { keyPath: "ab" });
    db.createObjectStore("makro_anteile", { keyPath: "ab" });
    db.createObjectStore("grenzen", { keyPath: "ab" });
    db.createObjectStore(GERAET, { keyPath: "name" });
  }
  // Stand 2: das Körpergewicht, je Tag höchstens ein Eintrag. Es kommt nur diese eine Tabelle dazu, alles andere
  // bleibt, wie es ist. Klappt das nicht, bricht der Browser den ganzen Schritt ab, und der Speicher ist wie vorher.
  if (bisher < 2) db.createObjectStore("gewichte", { keyPath: "datum" });
}

let verbindung = null; // das Versprechen auf die geöffnete Datenbank

function oeffnen() {
  if (verbindung) return verbindung;
  const diese = new Promise((gut, schlecht) => {
    const anfrage = indexedDB.open(DATENBANK, STAND);
    anfrage.onupgradeneeded = (ereignis) => aufbauen(anfrage.result, ereignis.oldVersion);
    anfrage.onerror = () => schlecht(anfrage.error);
    anfrage.onsuccess = () => {
      const db = anfrage.result;
      const vergessen = () => {
        if (verbindung === diese) verbindung = null;
      };
      db.onclose = vergessen; // das Gerät hat die Verbindung getrennt
      db.onversionchange = () => {
        db.close();
        vergessen();
      };
      gut(db);
    };
  });
  verbindung = diese;
  diese.catch(() => {
    if (verbindung === diese) verbindung = null;
  });
  return diese;
}

// So heißen die Fehler, wenn das iPhone die Verbindung im Hintergrund getrennt hat.
const GETRENNT = ["InvalidStateError", "UnknownError", "AbortError"];

/** Vergisst die Verbindung. Beim nächsten Vorgang wird sie neu aufgebaut. */
async function trennen() {
  const alte = verbindung;
  verbindung = null;
  const db = alte && (await alte.catch(() => null));
  if (db) db.close();
}

/** Beginnt einen Vorgang. Klappt das nicht, weil die Verbindung getrennt ist, wird sie neu aufgebaut. */
async function beginnen(tabellen, art) {
  const starten = async () => (await oeffnen()).transaction(tabellen, art, { durability: "strict" });
  try {
    return await starten();
  } catch (fehler) {
    if (!GETRENNT.includes(fehler.name)) throw fehler;
    await trennen();
    return starten();
  }
}

const antwortAuf = (anfrage) =>
  new Promise((gut, schlecht) => {
    anfrage.onsuccess = () => gut(anfrage.result);
    anfrage.onerror = () => schlecht(anfrage.error);
  });

/**
 * Führt `arbeit` in einem Zug aus: Entweder wird alles gespeichert oder, wenn etwas schiefgeht,
 * gar nichts. `arbeit` bekommt die Tabellen und wartet nur auf den Speicher, auf nichts anderes.
 */
async function vorgang(tabellen, art, arbeit) {
  const t = await beginnen(tabellen, art);
  const fertig = new Promise((gut, schlecht) => {
    t.oncomplete = () => gut();
    t.onabort = () => schlecht(t.error || new Error("Der Vorgang wurde abgebrochen."));
  });
  fertig.catch(() => {}); // Den Fehler meldet schon, was weiter unten steht.
  let ergebnis;
  try {
    ergebnis = await arbeit(Object.fromEntries(tabellen.map((name) => [name, t.objectStore(name)])));
  } catch (fehler) {
    try {
      t.abort();
    } catch (schonVorbei) {
      // Der Speicher hat den Vorgang bereits selbst abgebrochen.
    }
    throw fehler;
  }
  await fertig;
  return ergebnis;
}

const schreiben = (tabellen, arbeit) => vorgang(tabellen, "readwrite", arbeit);

/** Lesen ändert nichts. Reißt die Verbindung dabei ab, geht es darum einfach noch einmal von vorn los. */
async function lesen(tabellen, arbeit) {
  try {
    return await vorgang(tabellen, "readonly", arbeit);
  } catch (fehler) {
    if (!GETRENNT.includes(fehler.name)) throw fehler;
    await trennen();
    return vorgang(tabellen, "readonly", arbeit);
  }
}

/** Bittet den Browser, die Daten nicht von sich aus zu löschen. Ergebnis: ob er es zusagt (null: unbekannt). */
export async function dauerhaftSpeichern() {
  try {
    if (await navigator.storage.persisted()) return true;
    return await navigator.storage.persist();
  } catch (fehler) {
    return null; // ältere Browser kennen das nicht
  }
}

// ---------------------------------------------------------------------------
// Lebensmittel
// ---------------------------------------------------------------------------

function mitZahlen(zeile) {
  const ergebnis = { ...zeile };
  for (const feld of rechnen.NAEHRWERTE) ergebnis[feld] = rechnen.zahlAusSpeicher(zeile[feld]);
  return ergebnis;
}

function werteZumSpeichern(daten) {
  const zeile = { name: daten.name, basis: daten.basis };
  for (const feld of rechnen.NAEHRWERTE) zeile[feld] = rechnen.zahlZumSpeichern(daten[feld]);
  return zeile;
}

/** Holt eine Zeile. Gibt es sie nicht, ist das ein Fehler mit dieser Meldung. */
async function holen(tabelle, nummer, meldung) {
  const zeile = await antwortAuf(tabelle.get(nummer));
  if (!zeile) throw new NichtGefunden(meldung);
  return zeile;
}

const LEBENSMITTEL_WEG = "Dieses Lebensmittel gibt es nicht mehr.";
const EINTRAG_WEG = "Diesen Eintrag gibt es nicht mehr.";

/**
 * Alle Lebensmittel, alphabetisch. Mit `suche` nur die passenden: Groß- und Kleinschreibung
 * spielt keine Rolle, und bei mehreren Wörtern müssen alle im Namen vorkommen.
 */
export async function lebensmittelListe(suche = "") {
  const zeilen = await lesen(["lebensmittel"], ({ lebensmittel }) => antwortAuf(lebensmittel.getAll()));
  const gesucht = rechnen.woerter(rechnen.gefaltet(suche));
  return zeilen
    .filter((zeile) => gesucht.every((wort) => rechnen.gefaltet(zeile.name).includes(wort)))
    .map((zeile) => ({ zeile, wert: rechnen.sortierwert(zeile.name) }))
    .sort(
      (a, b) =>
        rechnen.textVergleich(a.wert, b.wert) ||
        rechnen.textVergleich(a.zeile.basis, b.zeile.basis) ||
        a.zeile.id - b.zeile.id
    )
    .map(({ zeile }) => mitZahlen(zeile));
}

/** Legt ein Lebensmittel an. `daten` kommt aus rechnen.lebensmittelPruefen. Ergebnis: seine Nummer. */
export function lebensmittelAnlegen(daten) {
  return schreiben(["lebensmittel"], ({ lebensmittel }) => antwortAuf(lebensmittel.add(werteZumSpeichern(daten))));
}

/** Ändert ein Lebensmittel. Schon eingetragene Tage bleiben, wie sie sind. */
export function lebensmittelAendern(nummer, daten) {
  return schreiben(["lebensmittel"], async ({ lebensmittel }) => {
    await holen(lebensmittel, nummer, LEBENSMITTEL_WEG);
    await antwortAuf(lebensmittel.put({ id: nummer, ...werteZumSpeichern(daten) }));
  });
}

/** Löscht ein Lebensmittel aus der Liste. Eingetragene Tage behalten es. */
export function lebensmittelLoeschen(nummer) {
  return schreiben(["lebensmittel"], async ({ lebensmittel }) => {
    await holen(lebensmittel, nummer, LEBENSMITTEL_WEG);
    await antwortAuf(lebensmittel.delete(nummer));
  });
}

// ---------------------------------------------------------------------------
// Ziele
// ---------------------------------------------------------------------------

/** Die jüngste Zeile, die an diesem Tag schon galt, oder null. */
async function gueltigAm(tabelle, datum) {
  const zeiger = await antwortAuf(tabelle.openCursor(IDBKeyRange.upperBound(datum), "prev"));
  return zeiger ? zeiger.value : null;
}

/** Was an einem Tag gilt: Kalorienziel (oder null), Verteilung auf die Makros und die beiden Tageswerte. */
async function zieleAus({ ziele, makro_anteile: verteilung, grenzen }, datum) {
  const ziel = await gueltigAm(ziele, datum);
  const anteile = await gueltigAm(verteilung, datum);
  const tageswerte = await gueltigAm(grenzen, datum);
  return {
    kalorienziel: ziel ? ziel.kcal : null,
    // Ohne eigene Einstellung gilt, was voreingestellt ist.
    anteile: Object.fromEntries(rechnen.MAKROS.map((makro) => [makro, (anteile || rechnen.STANDARD_ANTEILE)[makro]])),
    grenzen: Object.fromEntries(
      Object.keys(rechnen.STANDARD_GRENZEN).map((feld) => [feld, (tageswerte || rechnen.STANDARD_GRENZEN)[feld]])
    ),
    koerper: koerperAus(anteile),
  };
}

/**
 * Die Makros lassen sich auch nach Körpergewicht festlegen. Dann stehen in der Zeile der Verteilung zusätzlich
 * die Ziele für Fett und Eiweiß in Gramm (modus "gewicht") und die beiden Faktoren, sobald sie vom Voreingestellten
 * abweichen. Die Prozentwerte bleiben immer dabei: Sie gelten wieder, wenn zurück auf "Nach Prozent" gestellt wird.
 */
function koerperAus(zeile) {
  const nachGewicht = Boolean(zeile) && zeile.modus === "gewicht";
  return {
    modus: nachGewicht ? "gewicht" : "prozent",
    gramm: nachGewicht ? { fett: zeile.gramm_fett, eiweiss: zeile.gramm_eiweiss } : null,
    faktoren: {
      fett: (zeile && zeile.faktor_fett) || rechnen.STANDARD_FAKTOREN.fett,
      eiweiss: (zeile && zeile.faktor_eiweiss) || rechnen.STANDARD_FAKTOREN.eiweiss,
    },
  };
}

/** Die Zeile der Verteilung, so wie sie gespeichert wird. Wer nur Prozent benutzt, bekommt sie genau wie bisher. */
function verteilungZeile(ab, anteile, koerper) {
  const zeile = { ab, ...anteile };
  const { fett, eiweiss } = koerper.faktoren;
  if (fett !== rechnen.STANDARD_FAKTOREN.fett || eiweiss !== rechnen.STANDARD_FAKTOREN.eiweiss) {
    Object.assign(zeile, { faktor_fett: fett, faktor_eiweiss: eiweiss });
  }
  if (koerper.modus === "gewicht") {
    Object.assign(zeile, { modus: "gewicht", gramm_fett: koerper.gramm.fett, gramm_eiweiss: koerper.gramm.eiweiss });
  }
  return zeile;
}

export function zieleFuer(datum) {
  return lesen(["ziele", "makro_anteile", "grenzen"], (tabellen) => zieleAus(tabellen, datum));
}

/** Legt das Kalorienziel fest, gültig ab dem Tag `ab`. Frühere Tage behalten ihr bisheriges. */
export function zielSetzen(kcal, ab) {
  return schreiben(["ziele"], ({ ziele }) => antwortAuf(ziele.put({ ab, kcal })));
}

/** Legt fest, wie sich die Kalorien in Prozent auf die Makros verteilen, gültig ab dem Tag `ab`. */
export function anteileSetzen(anteile, ab) {
  return schreiben(["makro_anteile"], async (tabellen) => {
    const { faktoren } = koerperAus(await gueltigAm(tabellen.makro_anteile, ab));
    await antwortAuf(tabellen.makro_anteile.put(verteilungZeile(ab, anteile, { modus: "prozent", gramm: null, faktoren })));
  });
}

/** Legt die Tageswerte für Zucker und Ballaststoffe fest, gültig ab dem Tag `ab`. */
export function grenzenSetzen(tageswerte, ab) {
  return schreiben(["grenzen"], ({ grenzen }) => antwortAuf(grenzen.put({ ab, ...tageswerte })));
}

/**
 * Alle drei in einem Zug, gültig ab dem Tag `ab`. Was sich nicht geändert hat, wird nicht noch einmal
 * gespeichert. kcal ist null, solange es noch kein Kalorienziel gibt. `koerper`: ob nach Körpergewicht gerechnet
 * wird, mit welchen Zielen und Faktoren (siehe koerperAus). Ohne diese Angabe bleibt das, wie es ist.
 */
export function tageszieleSetzen(kcal, anteile, tageswerte, ab, koerper = null) {
  return schreiben(["ziele", "makro_anteile", "grenzen"], async (tabellen) => {
    const bisher = await zieleAus(tabellen, ab);
    const anders = (neu, alt) => Object.keys(neu).some((feld) => neu[feld] !== alt[feld]);
    if (kcal !== null && kcal !== bisher.kalorienziel) await antwortAuf(tabellen.ziele.put({ ab, kcal }));
    const nach = koerper || bisher.koerper;
    if (anders(anteile, bisher.anteile) || JSON.stringify(nach) !== JSON.stringify(bisher.koerper)) {
      await antwortAuf(tabellen.makro_anteile.put(verteilungZeile(ab, anteile, nach)));
    }
    if (anders(tageswerte, bisher.grenzen)) await antwortAuf(tabellen.grenzen.put({ ab, ...tageswerte }));
  });
}

// ---------------------------------------------------------------------------
// Körpergewicht: je Tag höchstens ein Eintrag
// ---------------------------------------------------------------------------

const GEWICHT_WEG = "Diesen Eintrag gibt es nicht mehr.";
const gewichtAus = (zeile) => ({ datum: zeile.datum, kg: rechnen.zahlAusSpeicher(zeile.kg) });

/** Alle Einträge, der älteste zuerst. */
export function gewichteHolen() {
  return lesen(["gewichte"], async ({ gewichte }) => (await antwortAuf(gewichte.getAll())).map(gewichtAus));
}

/** Der Eintrag eines Tages oder null. */
export function gewichtHolen(datum) {
  return lesen(["gewichte"], async ({ gewichte }) => {
    const zeile = await antwortAuf(gewichte.get(datum));
    return zeile ? gewichtAus(zeile) : null;
  });
}

/**
 * Trägt das Gewicht für einen Tag ein. Steht dort schon eines, wird es geändert und nicht verdoppelt.
 * `bisher`: Der Eintrag stand vorher an diesem anderen Tag und zieht um.
 */
export function gewichtSetzen(datum, kg, bisher = null) {
  return schreiben(["gewichte"], async ({ gewichte }) => {
    if (bisher !== null && bisher !== datum) await antwortAuf(gewichte.delete(bisher));
    await antwortAuf(gewichte.put({ datum, kg: rechnen.zahlZumSpeichern(kg) }));
  });
}

/** Entfernt den Eintrag eines Tages. Ergebnis: die Zeile, wie sie im Speicher stand. "Rückgängig" legt sie damit zurück. */
export function gewichtLoeschen(datum) {
  return schreiben(["gewichte"], async ({ gewichte }) => {
    const zeile = await holen(gewichte, datum, GEWICHT_WEG);
    await antwortAuf(gewichte.delete(datum));
    return zeile;
  });
}

export function gewichtZuruecklegen(datum, kg) {
  return schreiben(["gewichte"], ({ gewichte }) => antwortAuf(gewichte.put({ datum, kg: rechnen.zahlZumSpeichern(kg) })));
}

// ---------------------------------------------------------------------------
// Mahlzeiten
// ---------------------------------------------------------------------------

const nachPlatz = (a, b) => a.platz - b.platz || a.id - b.id;
const gibtEs = (mahlzeit) => mahlzeit.entfernt_am === null;

async function alleMahlzeiten(tabelle) {
  return (await antwortAuf(tabelle.getAll())).sort(nachPlatz);
}

/** Eine Mahlzeit, die es noch gibt. Sonst NichtGefunden. */
function mahlzeitAus(alle, nummer) {
  const mahlzeit = alle.find((eine) => eine.id === nummer && gibtEs(eine));
  if (!mahlzeit) throw new NichtGefunden("Diese Mahlzeit gibt es nicht mehr.");
  return mahlzeit;
}

function nameMussFreiSein(alle, name, ausser = null) {
  if (alle.some((eine) => gibtEs(eine) && eine.id !== ausser && rechnen.namenGleich(eine.name, name))) {
    throw new Hindernis("name_vergeben");
  }
}

/**
 * Die Mahlzeiten, die es gibt, und wie viel in jeder ab heute eingetragen ist. Daran sieht die
 * App schon vor dem Entfernen, ob sie nachfragen muss, was mit den Einträgen passieren soll.
 */
export function mahlzeitenZumBearbeiten(heute) {
  return lesen(["mahlzeiten", "eintraege"], async ({ mahlzeiten, eintraege }) => {
    const alle = await alleMahlzeiten(mahlzeiten);
    const abHeute = await antwortAuf(eintraege.index("datum").getAll(IDBKeyRange.lowerBound(heute)));
    return alle.filter(gibtEs).map(({ id, name }) => {
      const eigene = abHeute.filter((eintrag) => eintrag.mahlzeit === id);
      return {
        id,
        name,
        eintraege_ab_heute: eigene.length,
        tage_ab_heute: new Set(eigene.map((eintrag) => eintrag.datum)).size,
      };
    });
  });
}

/**
 * Legt eine Mahlzeit an. Sie steht am Ende der Reihenfolge. Ergebnis: ihre Nummer. Hieß eine
 * entfernte Mahlzeit schon so, wird sie wieder aufgenommen. So stehen auf früheren Tagen keine
 * zwei gleichnamigen Mahlzeiten.
 */
export function mahlzeitAnlegen(name) {
  return schreiben(["mahlzeiten"], async ({ mahlzeiten }) => {
    const alle = await antwortAuf(mahlzeiten.getAll());
    nameMussFreiSein(alle, name);
    const platz = Math.max(0, ...alle.map((eine) => eine.platz)) + 1;
    const fruehere = alle.find((eine) => !gibtEs(eine) && rechnen.namenGleich(eine.name, name));
    if (fruehere) return antwortAuf(mahlzeiten.put({ id: fruehere.id, name, platz, entfernt_am: null }));
    return antwortAuf(mahlzeiten.add({ name, platz, entfernt_am: null }));
  });
}

/** Gibt einer Mahlzeit einen neuen Namen. Er gilt für alle Tage, auch für vergangene. */
export function mahlzeitUmbenennen(nummer, name) {
  return schreiben(["mahlzeiten"], async ({ mahlzeiten }) => {
    const alle = await antwortAuf(mahlzeiten.getAll());
    const mahlzeit = mahlzeitAus(alle, nummer);
    nameMussFreiSein(alle, name, nummer);
    await antwortAuf(mahlzeiten.put({ ...mahlzeit, name }));
  });
}

/**
 * Bringt die Mahlzeiten in eine neue Reihenfolge. `nummern` nennt alle, die es gibt, von oben nach unten.
 * Stimmt das nicht mehr mit dem Speicher überein, bleibt alles, wie es war.
 */
export function mahlzeitenOrdnen(nummern) {
  return schreiben(["mahlzeiten"], async ({ mahlzeiten }) => {
    const reihe = (await alleMahlzeiten(mahlzeiten)).filter(gibtEs);
    const neue = nummern.map((nummer) => mahlzeitAus(reihe, nummer));
    if (new Set(neue).size !== reihe.length || neue.length !== reihe.length) {
      throw new NichtGefunden("Die Mahlzeiten haben sich inzwischen geändert. Bitte versuch es noch einmal.");
    }
    // Die vorhandenen Plätze werden neu verteilt. Entfernte Mahlzeiten behalten ihren.
    for (const [stelle, mahlzeit] of neue.entries()) {
      await antwortAuf(mahlzeiten.put({ ...mahlzeit, platz: reihe[stelle].platz }));
    }
  });
}

/**
 * Entfernt eine Mahlzeit ab heute. Frühere Tage bleiben, wie sie sind.
 *
 * Steht in ihr heute oder später noch etwas, muss `wasTun` sagen, was damit passiert:
 * "verschieben" (in die Mahlzeit `ziel`) oder "loeschen". Ohne diese Angabe passiert nichts.
 * Die letzte Mahlzeit lässt sich nicht entfernen.
 * Ergebnis: wie viele Einträge verschoben und wie viele gelöscht wurden.
 */
export function mahlzeitEntfernen(nummer, heute, wasTun = null, ziel = null) {
  return schreiben(["mahlzeiten", "eintraege"], async ({ mahlzeiten, eintraege }) => {
    const alle = await antwortAuf(mahlzeiten.getAll());
    const mahlzeit = mahlzeitAus(alle, nummer);
    if (alle.filter(gibtEs).length <= 1) throw new Hindernis("letzte_mahlzeit");

    const abHeute = await antwortAuf(eintraege.index("datum").getAll(IDBKeyRange.lowerBound(heute)));
    const eigene = abHeute.filter((eintrag) => eintrag.mahlzeit === nummer);
    const ergebnis = { verschoben: 0, geloescht: 0 };
    if (eigene.length > 0) {
      if (wasTun === "verschieben") {
        mahlzeitAus(alle, ziel);
        for (const eintrag of eigene) await antwortAuf(eintraege.put({ ...eintrag, mahlzeit: ziel }));
        ergebnis.verschoben = eigene.length;
      } else if (wasTun === "loeschen") {
        for (const eintrag of eigene) await antwortAuf(eintraege.delete(eintrag.id));
        ergebnis.geloescht = eigene.length;
      } else {
        const tage = new Set(eigene.map((eintrag) => eintrag.datum)).size;
        throw new Hindernis("eintraege_vorhanden", { anzahl: eigene.length, tage });
      }
    }
    await antwortAuf(mahlzeiten.put({ ...mahlzeit, entfernt_am: heute }));
    return ergebnis;
  });
}

// ---------------------------------------------------------------------------
// Tageseinträge
// ---------------------------------------------------------------------------

/** Alles, was zu einem Tag gehört: Einträge, alle Mahlzeiten (auch entfernte) und die Ziele. */
export function tagHolen(datum) {
  return lesen(["eintraege", "mahlzeiten", "ziele", "makro_anteile", "grenzen"], async (tabellen) => ({
    // Einträge desselben Tages kommen in der Reihenfolge, in der sie eingetragen wurden.
    eintraege: (await antwortAuf(tabellen.eintraege.index("datum").getAll(datum))).map((zeile) => ({
      ...mitZahlen(zeile),
      menge: rechnen.zahlAusSpeicher(zeile.menge),
    })),
    mahlzeiten: (await alleMahlzeiten(tabellen.mahlzeiten)).map((eine) => ({
      id: eine.id,
      name: eine.name,
      entfernt: !gibtEs(eine),
    })),
    ...(await zieleAus(tabellen, datum)),
  }));
}

/** Trägt ein Lebensmittel mit Menge ein und kopiert dabei Name und Nährwerte. Ergebnis: die Nummer. */
export function eintragHinzufuegen(datum, mahlzeit, lebensmittelNummer, menge) {
  return schreiben(["mahlzeiten", "lebensmittel", "eintraege"], async (tabellen) => {
    mahlzeitAus(await antwortAuf(tabellen.mahlzeiten.getAll()), mahlzeit);
    const { id, ...kopie } = await holen(tabellen.lebensmittel, lebensmittelNummer, LEBENSMITTEL_WEG);
    return antwortAuf(
      tabellen.eintraege.add({ datum, mahlzeit, menge: rechnen.zahlZumSpeichern(menge), ...kopie })
    );
  });
}

export function eintragMengeAendern(nummer, menge) {
  return schreiben(["eintraege"], async ({ eintraege }) => {
    const eintrag = await holen(eintraege, nummer, EINTRAG_WEG);
    await antwortAuf(eintraege.put({ ...eintrag, menge: rechnen.zahlZumSpeichern(menge) }));
  });
}

/** Ein Eintrag mit seinen Werten, zum Rechnen. */
export function eintragHolen(nummer) {
  return lesen(["eintraege"], async ({ eintraege }) => mitZahlen(await holen(eintraege, nummer, EINTRAG_WEG)));
}

/** Löscht einen Eintrag. Ergebnis: genau das, was im Speicher stand (siehe eintragZuruecklegen). */
export function eintragLoeschen(nummer) {
  return schreiben(["eintraege"], async ({ eintraege }) => {
    const zeile = await holen(eintraege, nummer, EINTRAG_WEG);
    await antwortAuf(eintraege.delete(nummer));
    return zeile;
  });
}

/** Legt einen gelöschten Eintrag unverändert zurück. Mit seiner alten Nummer steht er wieder an seinem alten Platz. */
export function eintragZuruecklegen(zeile) {
  return schreiben(["eintraege"], ({ eintraege }) => antwortAuf(eintraege.put(zeile)));
}

/** Löscht mehrere Einträge in einem Zug: alle oder keinen. Was es schon nicht mehr gibt, wird übergangen. */
export function eintraegeLoeschen(nummern) {
  return schreiben(["eintraege"], async ({ eintraege }) => {
    for (const nummer of nummern) await antwortAuf(eintraege.delete(nummer));
  });
}

/**
 * Kopiert alle Einträge eines Tages auf einen anderen Tag. Ergebnis: wie viele es waren.
 *
 * Hat der Tag Einträge in entfernten Mahlzeiten, muss `wohin` für jede davon sagen, in welche
 * Mahlzeit sie kommen: {Nummer der entfernten: Nummer der neuen}. Fehlt eine Angabe, passiert
 * nichts. Stehen am Zieltag schon Einträge, passiert ohne `ersetzen` nichts. Mit `ersetzen`
 * werden sie durch die Kopie ersetzt.
 */
export function tagKopieren(quelle, ziel, ersetzen = false, wohin = {}) {
  return schreiben(["mahlzeiten", "eintraege"], async ({ mahlzeiten, eintraege }) => {
    const nachDatum = eintraege.index("datum");
    const zeilen = await antwortAuf(nachDatum.getAll(quelle));
    if (zeilen.length === 0) throw new Hindernis("quelle_leer");

    const alle = await antwortAuf(mahlzeiten.getAll());
    const vorhanden = (nummer) => alle.some((eine) => eine.id === nummer && gibtEs(eine));
    const offen = new Map();
    for (const { mahlzeit } of zeilen) {
      if (vorhanden(mahlzeit) || vorhanden(wohin[mahlzeit])) continue;
      const bekannt = alle.find((eine) => eine.id === mahlzeit);
      const bisher = offen.get(mahlzeit) || { id: mahlzeit, name: bekannt ? bekannt.name : "Ohne Mahlzeit", anzahl: 0 };
      offen.set(mahlzeit, { ...bisher, anzahl: bisher.anzahl + 1 });
    }
    if (offen.size > 0) throw new Hindernis("entfernte_mahlzeiten", { mahlzeiten: [...offen.values()] });

    const amZiel = await antwortAuf(nachDatum.getAllKeys(ziel));
    if (amZiel.length > 0 && !ersetzen) throw new Hindernis("ziel_nicht_leer", { anzahl: amZiel.length });
    for (const nummer of amZiel) await antwortAuf(eintraege.delete(nummer));
    for (const { id, ...zeile } of zeilen) {
      const mahlzeit = vorhanden(zeile.mahlzeit) ? zeile.mahlzeit : wohin[zeile.mahlzeit];
      await antwortAuf(eintraege.add({ ...zeile, datum: ziel, mahlzeit }));
    }
    return zeilen.length;
  });
}

// ---------------------------------------------------------------------------
// Alles auf einmal (für das Backup)
// ---------------------------------------------------------------------------

/** Alle Daten, Tabelle für Tabelle. Was nur dieses Gerät angeht, ist nicht dabei. */
export function allesLesen() {
  return lesen(TABELLEN, async (tabellen) => {
    const daten = {};
    for (const name of TABELLEN) daten[name] = await antwortAuf(tabellen[name].getAll());
    return daten;
  });
}

/**
 * Ersetzt alle Daten durch die aus einem Backup (geprüft in backup.js), in einem Zug: Geht etwas
 * schief, bleibt alles, wie es war. Der Schlüssel für Claude bleibt unberührt. Eine Tabelle, die in den
 * Daten fehlt, ist danach leer.
 */
export function allesErsetzen(daten, geraetWerte) {
  return schreiben([...TABELLEN, GERAET], async (tabellen) => {
    for (const name of TABELLEN) {
      await antwortAuf(tabellen[name].clear());
      for (const zeile of daten[name] || []) await antwortAuf(tabellen[name].put(zeile));
    }
    for (const [name, wert] of Object.entries(geraetWerte)) await antwortAuf(tabellen[GERAET].put({ name, wert }));
  });
}

// ---------------------------------------------------------------------------
// Was nur dieses Gerät angeht: Schlüssel, letztes Backup, ob die App schon eingerichtet ist
// ---------------------------------------------------------------------------

export async function geraetLesen(name) {
  const zeile = await lesen([GERAET], (tabellen) => antwortAuf(tabellen[GERAET].get(name)));
  return zeile ? zeile.wert : null;
}

export function geraetSchreiben(name, wert) {
  return schreiben([GERAET], (tabellen) => antwortAuf(tabellen[GERAET].put({ name, wert })));
}

export function geraetLoeschen(name) {
  return schreiben([GERAET], (tabellen) => antwortAuf(tabellen[GERAET].delete(name)));
}

/** Ersteinrichtung: Ziele und Vermerk in einem Zug. kcal ist null, wenn noch kein Ziel gesetzt wird. */
export function einrichten(kcal, anteile, ab, zeitpunkt) {
  return schreiben(["ziele", "makro_anteile", GERAET], async (tabellen) => {
    if (kcal !== null) await antwortAuf(tabellen.ziele.put({ ab, kcal }));
    if (anteile !== null) await antwortAuf(tabellen.makro_anteile.put({ ab, ...anteile }));
    await antwortAuf(tabellen[GERAET].put({ name: "eingerichtet", wert: zeitpunkt }));
  });
}
