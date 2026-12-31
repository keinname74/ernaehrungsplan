/*
 * Rechnen: Zahlen lesen, Eingaben prüfen, Nährwerte berechnen, Summen bilden.
 *
 * Dieser Teil kennt weder den Speicher noch die Oberfläche. Gerechnet wird mit genauen
 * Dezimalzahlen, nicht mit den Kommazahlen des Browsers: Dort ergibt 0,1 + 0,2 nämlich
 * 0,30000000000000004. Gerundet wird erst ganz am Ende und nur für die Anzeige.
 */

// ---------------------------------------------------------------------------
// Genaue Dezimalzahlen
// ---------------------------------------------------------------------------

const GENAU = 28; // so viele Stellen behält die App beim Rechnen
const hoch10 = (anzahl) => 10n ** BigInt(anzahl);
const laengeVon = (ziffern) => ziffern.toString().length;

/** Kürzt auf 28 Stellen. Liegt der Rest genau in der Mitte, gewinnt die gerade Ziffer. */
function begrenzt(ziffern, stellen) {
  const negativ = ziffern < 0n;
  let betrag = negativ ? -ziffern : ziffern;
  const zuViel = laengeVon(betrag) - GENAU;
  if (zuViel > 0) {
    const teiler = hoch10(zuViel);
    const rest = betrag % teiler;
    betrag /= teiler;
    if (rest * 2n > teiler || (rest * 2n === teiler && betrag % 2n === 1n)) betrag += 1n;
    stellen -= zuViel;
  }
  if (stellen < 0) {
    betrag *= hoch10(-stellen);
    stellen = 0;
  }
  return new Dezimal(negativ ? -betrag : betrag, stellen);
}

/** Eine genaue Zahl: `ziffern` mit `stellen` Nachkommastellen. 12,5 sind die Ziffern 125 mit einer Stelle. */
export class Dezimal {
  constructor(ziffern, stellen = 0) {
    this.ziffern = BigInt(ziffern);
    this.stellen = stellen;
  }

  /** Aus einem Text mit Punkt, zum Beispiel "58.7". Ist es keine brauchbare Zahl: null. */
  static aus(text) {
    const treffer = /^(-?)([0-9]*)(?:\.([0-9]*))?(?:[eE]([+-]?[0-9]+))?$/.exec(text);
    if (!treffer) return null;
    const [, vorzeichen, ganz, nach = "", exponent = "0"] = treffer;
    if (ganz + nach === "") return null;
    const ziffern = BigInt(ganz + nach);
    if (ziffern === 0n) return new Dezimal(0n, exponent === "0" ? nach.length : 0);
    const verschoben = Number(exponent);
    if (Math.abs(verschoben) > 1000) return null; // unsinnig groß oder klein
    const stellen = nach.length - verschoben;
    const betrag = stellen < 0 ? ziffern * hoch10(-stellen) : ziffern;
    return new Dezimal(vorzeichen ? -betrag : betrag, Math.max(0, stellen));
  }

  plus(andere) {
    const stellen = Math.max(this.stellen, andere.stellen);
    const eine = this.ziffern * hoch10(stellen - this.stellen);
    return begrenzt(eine + andere.ziffern * hoch10(stellen - andere.stellen), stellen);
  }

  minus(andere) {
    return this.plus(new Dezimal(-andere.ziffern, andere.stellen));
  }

  mal(andere) {
    return begrenzt(this.ziffern * andere.ziffern, this.stellen + andere.stellen);
  }

  /** Geteilt durch eine Zahl über 0. Geht es nicht auf, bleiben 28 Stellen. */
  durch(andere) {
    const mehr = laengeVon(andere.ziffern) - laengeVon(this.ziffern) + GENAU + 1;
    const oben = mehr >= 0 ? this.ziffern * hoch10(mehr) : this.ziffern;
    const unten = mehr >= 0 ? andere.ziffern : andere.ziffern * hoch10(-mehr);
    let ergebnis = oben / unten;
    let stellen = this.stellen - andere.stellen + mehr;
    if (oben % unten !== 0n) {
      if (ergebnis % 5n === 0n) ergebnis += 1n; // so rundet begrenzt() danach richtig
    } else {
      while (stellen > this.stellen - andere.stellen && ergebnis % 10n === 0n) {
        ergebnis /= 10n;
        stellen -= 1;
      }
    }
    return begrenzt(ergebnis, stellen);
  }

  /** Negativ, 0 oder positiv: kleiner, gleich oder größer als die andere Zahl. */
  verglichenMit(andere) {
    const stellen = Math.max(this.stellen, andere.stellen);
    const eine = this.ziffern * hoch10(stellen - this.stellen);
    const zweite = andere.ziffern * hoch10(stellen - andere.stellen);
    return eine < zweite ? -1 : eine > zweite ? 1 : 0;
  }

  groesserAls(andere) {
    return this.verglichenMit(andere) > 0;
  }

  betrag() {
    return this.ziffern < 0n ? new Dezimal(-this.ziffern, this.stellen) : this;
  }

  /** Kaufmännisch gerundet: Ab 5 geht es aufwärts. */
  gerundet(stellen) {
    if (this.stellen <= stellen) return new Dezimal(this.ziffern * hoch10(stellen - this.stellen), stellen);
    const teiler = hoch10(this.stellen - stellen);
    const positiv = this.betrag().ziffern;
    let ergebnis = positiv / teiler;
    if ((positiv % teiler) * 2n >= teiler) ergebnis += 1n;
    return new Dezimal(this.ziffern < 0n ? -ergebnis : ergebnis, stellen);
  }

  /** Als Text mit Punkt und ohne überflüssige Nullen am Ende. */
  alsText() {
    const ziffern = this.betrag().ziffern.toString().padStart(this.stellen + 1, "0");
    const grenze = ziffern.length - this.stellen;
    const nach = ziffern.slice(grenze).replace(/0+$/, "");
    const text = nach ? `${ziffern.slice(0, grenze)}.${nach}` : ziffern.slice(0, grenze);
    return this.ziffern < 0n ? `-${text}` : text;
  }
}

const zahl = (wert) => (typeof wert === "string" ? Dezimal.aus(wert) : new Dezimal(BigInt(wert)));
const NULL = new Dezimal(0n);
const groessere = (eine, andere) => (andere.groesserAls(eine) ? andere : eine);

// ---------------------------------------------------------------------------
// Feste Angaben
// ---------------------------------------------------------------------------

// Worauf sich die Nährwerte eines Lebensmittels beziehen
export const BASIS_100G = "100g";
export const BASIS_100ML = "100ml"; // für Getränke und anderes Flüssige
export const BASIS_STUECK = "stueck";
export const BASEN = [BASIS_100G, BASIS_100ML, BASIS_STUECK];
export const BASIS_TEXT = { "100g": "pro 100 g", "100ml": "pro 100 ml", stueck: "pro Stück" };
export const EINHEIT = { "100g": "g", "100ml": "ml", stueck: "Stück" };

// Mit diesen Mahlzeiten fängt die App an. Danach legst du sie selbst fest.
export const STANDARD_MAHLZEITEN = ["Frühstück", "Mittagessen", "Abendessen"];
export const MAX_MAHLZEITNAME = 40; // länger darf ein Name nicht sein, damit er überall hinpasst
export const MAX_NAME = 80;

// Alle Nährwerte. Zucker ist ein Teil der Kohlenhydrate und wird nirgends dazugezählt.
// Ballaststoffe sind ein eigener Wert und nicht in den Kohlenhydraten enthalten.
export const NAEHRWERTE = ["kcal", "eiweiss", "kohlenhydrate", "zucker", "fett", "ballaststoffe"];
export const DARF_FEHLEN = ["zucker", "ballaststoffe"]; // leer heißt "unbekannt", nicht 0
const NACHKOMMASTELLEN = { kcal: 0, eiweiss: 1, kohlenhydrate: 1, zucker: 1, fett: 1, ballaststoffe: 1 };

/** Eine oder mehrere Eingaben sind ungültig. `felder` nennt zu jedem betroffenen Feld eine Meldung. */
export class Eingabefehler extends Error {
  constructor(felder) {
    super(Object.values(felder)[0]);
    this.felder = { ...felder };
  }
}

// ---------------------------------------------------------------------------
// Texte
// ---------------------------------------------------------------------------

const LEER = "\\t-\\r\\x1c-\\x20\\x85\\xa0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000";
const LEER_AM_RAND = new RegExp(`^[${LEER}]+|[${LEER}]+$`, "g");
const LEER_DAZWISCHEN = new RegExp(`[${LEER}]+`);

const ohneRand = (text) => text.replace(LEER_AM_RAND, "");
/** Die einzelnen Wörter eines Textes. */
export const woerter = (text) => text.split(LEER_DAZWISCHEN).filter(Boolean);
/** So viele Zeichen hat ein Text. Ein Emoji zählt als eines. */
export const zeichenAnzahl = (text) => [...text].length;
const anfang = (text, anzahl) => [...text].slice(0, anzahl).join("");

/** Zum Vergleichen: Groß- und Kleinschreibung zählt nicht, und „Soße“ ist dasselbe wie „SOSSE“. */
export function gefaltet(text) {
  let ergebnis = "";
  for (const zeichen of text) {
    if (zeichen === "ẞ") ergebnis += "ss";
    else if (zeichen === "ı") ergebnis += zeichen;
    else for (const gross of zeichen.toUpperCase()) ergebnis += gross.toLowerCase();
  }
  return ergebnis;
}

/** Gelten zwei Namen als derselbe? Groß- und Kleinschreibung zählt nicht. */
export function namenGleich(name, anderer) {
  return gefaltet(name) === gefaltet(anderer);
}

/** Danach wird sortiert: Äpfel stehen bei A und nicht hinter Z. */
export function sortierwert(name) {
  return gefaltet(name).replace(/[äöü]/g, (zeichen) => ({ ä: "a", ö: "o", ü: "u" })[zeichen]);
}

/** Vergleicht zwei Texte Zeichen für Zeichen. */
export function textVergleich(einer, anderer) {
  const [a, b] = [[...einer], [...anderer]];
  for (let stelle = 0; stelle < Math.min(a.length, b.length); stelle += 1) {
    const unterschied = a[stelle].codePointAt(0) - b[stelle].codePointAt(0);
    if (unterschied) return unterschied;
  }
  return a.length - b.length;
}

// ---------------------------------------------------------------------------
// Zahlen lesen und schreiben
// ---------------------------------------------------------------------------

const ZAHL = /^(?:[0-9]+(?:[.,][0-9]*)?|[.,][0-9]+)$/;
const TAUSENDERPUNKT = /^[1-9][0-9]{0,2}\.[0-9]{3}$/;
const MINUSZEICHEN = ["-", "\u2212", "\u2013"]; // Minus, mathematisches Minus, Gedankenstrich
const MINUS = "\u2212"; // für die Anzeige: das richtige Minuszeichen, kein kurzer Bindestrich
const MAX_ZEICHEN = 12;

/**
 * Macht aus einer Eingabe wie "12,5" eine genaue Zahl.
 *
 * Komma und Punkt gelten beide als Dezimalzeichen. Leer bedeutet "unbekannt" (null), wenn das
 * Feld leer bleiben darf. Negative Zahlen und alles, was keine Zahl ist, sind Eingabefehler.
 */
export function zahlLesen(eingabe, feld, leerErlaubt = false) {
  let text;
  if (eingabe === null || eingabe === undefined) text = "";
  else if (typeof eingabe === "string") text = ohneRand(eingabe);
  else if (typeof eingabe === "number") text = String(eingabe);
  else throw new Eingabefehler({ [feld]: "Bitte eine Zahl eingeben." });

  if (text === "") {
    if (leerErlaubt) return null;
    throw new Eingabefehler({ [feld]: "Bitte eine Zahl eingeben." });
  }
  if (MINUSZEICHEN.includes(text[0])) {
    throw new Eingabefehler({ [feld]: "Negative Werte sind nicht erlaubt." });
  }
  if (zeichenAnzahl(text) > MAX_ZEICHEN || !ZAHL.test(text)) {
    throw new Eingabefehler({ [feld]: `„${anfang(text, 20)}“ ist keine gültige Zahl. Beispiel: 12,5` });
  }
  if (TAUSENDERPUNKT.test(text)) {
    // "1.500" könnte 1500 oder 1,5 heißen. Lieber nachfragen als raten.
    const ohnePunkt = text.replace(".", "");
    const mitKomma = zahlGenauAlsText(Dezimal.aus(text));
    throw new Eingabefehler({
      [feld]:
        `„${text}“ ist nicht eindeutig. Meinst du ${ohnePunkt} oder ${mitKomma}? ` +
        "Bitte ohne Punkt oder mit Komma schreiben.",
    });
  }
  return Dezimal.aus(text.replace(",", "."));
}

/** Zahl für die Anzeige: kaufmännisch gerundet, mit Komma, ohne ",0" am Ende. */
export function zahlAlsText(wert, stellen) {
  return wert.gerundet(stellen).alsText().replace(".", ",");
}

/** Zahl ungerundet mit Komma, so wie sie eingegeben wurde (für Formulare und Mengen). */
export function zahlGenauAlsText(wert) {
  return wert.alsText().replace(".", ",");
}

/** Zahl als Text zum Speichern (mit Punkt). Unbekannt bleibt null. */
export function zahlZumSpeichern(wert) {
  return wert === null ? null : wert.alsText();
}

/** Gegenstück zu zahlZumSpeichern. */
export function zahlAusSpeicher(text) {
  return text === null || text === undefined ? null : Dezimal.aus(text);
}

// ---------------------------------------------------------------------------
// Eingaben prüfen
// ---------------------------------------------------------------------------

/** Prüft die Eingaben für ein Lebensmittel. Alle Fehler werden gesammelt und gemeinsam gemeldet. */
export function lebensmittelPruefen(eingabe) {
  const fehler = {};
  const name = typeof eingabe.name === "string" ? woerter(eingabe.name).join(" ") : "";
  if (!name) fehler.name = "Bitte einen Namen eingeben.";
  else if (zeichenAnzahl(name) > MAX_NAME) fehler.name = `Der Name ist zu lang (höchstens ${MAX_NAME} Zeichen).`;

  const { basis } = eingabe;
  if (!BASEN.includes(basis)) fehler.basis = "Bitte wählen: pro 100 g, pro 100 ml oder pro Stück.";

  const werte = {};
  for (const feld of NAEHRWERTE) {
    try {
      werte[feld] = zahlLesen(eingabe[feld], feld, DARF_FEHLEN.includes(feld));
    } catch (einzelfehler) {
      if (!(einzelfehler instanceof Eingabefehler)) throw einzelfehler;
      Object.assign(fehler, einzelfehler.felder);
    }
  }
  if (werte.zucker && werte.kohlenhydrate && werte.zucker.groesserAls(werte.kohlenhydrate)) {
    fehler.zucker = "Zucker ist ein Teil der Kohlenhydrate und darf nicht höher sein als sie.";
  }
  if (Object.keys(fehler).length > 0) throw new Eingabefehler(fehler);
  return { name, basis, ...werte };
}

// Grobe Gegenprobe für Nährwerte, zum Beispiel nach dem Ablesen von einem Foto:
// So viele kcal liefert ein Gramm ungefähr.
const KCAL_JE_GRAMM_GROB = { kohlenhydrate: 4, eiweiss: 4, fett: 9, ballaststoffe: 2 };
// Die kcal dürfen von dieser Rechnung um 15 Prozent abweichen, mindestens aber um 15 kcal.
const ABWEICHUNG_ANTEIL = zahl("0.15");
const ABWEICHUNG_KCAL = zahl(15);

/**
 * Liest die Nährwerte aus einem Formular. Was leer oder keine Zahl ist, gilt als unbekannt (null).
 * Meldet keine Fehler: Das ist für Hinweise gedacht, solange noch getippt wird.
 */
export function naehrwerteSoweitLesbar(eingabe) {
  const werte = {};
  for (const feld of NAEHRWERTE) {
    try {
      werte[feld] = zahlLesen(eingabe[feld], feld, true);
    } catch (fehler) {
      if (!(fehler instanceof Eingabefehler)) throw fehler;
      werte[feld] = null;
    }
  }
  return werte;
}

/**
 * Prüft grob, ob Nährwerte zusammenpassen. Ergebnis: eine Liste von Warnungen (Feld und Satz).
 *
 * Gewarnt wird, wenn Zucker höher ist als die Kohlenhydrate, und wenn die kcal nicht grob zu
 * 4 × Kohlenhydrate + 4 × Eiweiß + 9 × Fett + 2 × Ballaststoffe passen. Fehlt ein Wert, der
 * dafür nötig ist, wird nicht gewarnt. Unbekannte Ballaststoffe zählen hier als 0.
 */
export function naehrwerteWarnungen(werte) {
  const warnungen = [];
  if (werte.zucker && werte.kohlenhydrate && werte.zucker.groesserAls(werte.kohlenhydrate)) {
    warnungen.push({
      feld: "zucker",
      text:
        "Zucker ist höher als die Kohlenhydrate. Zucker ist ein Teil der " +
        "Kohlenhydrate und kann nicht höher sein. Bitte vergleiche beide Werte mit dem Etikett.",
    });
  }
  const { kcal } = werte;
  if (kcal && MAKROS.every((feld) => werte[feld])) {
    const gerechnet = Object.entries(KCAL_JE_GRAMM_GROB).reduce(
      (bisher, [feld, jeGramm]) => bisher.plus((werte[feld] || NULL).mal(zahl(jeGramm))),
      NULL
    );
    const erlaubt = groessere(ABWEICHUNG_KCAL, ABWEICHUNG_ANTEIL.mal(groessere(kcal, gerechnet)));
    if (kcal.minus(gerechnet).betrag().groesserAls(erlaubt)) {
      warnungen.push({
        feld: "kcal",
        text:
          "Die kcal passen nicht zu den anderen Werten: Aus Kohlenhydraten, Eiweiß, " +
          `Fett und Ballaststoffen ergeben sich etwa ${zahlAlsText(gerechnet, 0)} kcal, ` +
          `eingetragen sind ${zahlAlsText(kcal, 0)} kcal. Bitte vergleiche die Werte mit dem ` +
          "Etikett. Bei Alkohol oder Zuckerersatz kann der Unterschied richtig sein.",
      });
    }
  }
  return warnungen;
}

// ----- Gegenproben für Werte, die von einem Foto abgelesen wurden -----
//
// Auf einem Etikett steht vieles doppelt: die Energie in kJ und in kcal, und oft jeder
// Wert einmal pro 100 g und einmal pro Portion. Stimmen zwei solche Angaben nach dem
// Ablesen nicht überein, wurde eine davon falsch gelesen.

const KJ_JE_KCAL = zahl("4.184");

/**
 * Beschreiben kcal und kJ dieselbe Energie? 1 kcal sind rund 4,2 kJ. Je nach Lebensmittel liegt
 * das Verhältnis zwischen 4,0 und 4,25. Erlaubt sind 6 Prozent Unterschied, bei kleinen Werten 2 kcal.
 */
export function kcalUndKjPassen(kcal, kj) {
  const ausKj = kj.durch(KJ_JE_KCAL);
  const erlaubt = groessere(zahl(2), zahl("0.06").mal(groessere(kcal, ausKj)));
  return !kcal.minus(ausKj).betrag().groesserAls(erlaubt);
}

/** Wie fein eine Zahl angegeben ist: 0,1 bei „23,5“ und 1 bei „148“. */
const letzteStelle = (wert) => new Dezimal(1n, wert.stellen);

/**
 * Passt ein Wert pro 100 g (oder ml) zu dem Wert, der für eine Portion angegeben ist?
 *
 * Beispiel: 23,5 g Kohlenhydrate in einer Portion von 40 g ergeben 58,75 g pro 100 g. Dazu
 * passen 58,7 g, aber nicht 53,7 g. Erlaubt ist, was durch das Runden der beiden Angaben
 * entsteht, und etwas Spielraum dazu.
 */
export function passtZurPortion(wert100, wertPortion, portionMenge) {
  const hundert = zahl(100);
  const hochgerechnet = wertPortion.mal(hundert).durch(portionMenge);
  const erlaubt = letzteStelle(wertPortion)
    .durch(zahl(2))
    .mal(hundert)
    .durch(portionMenge) // der Portionswert ist gerundet
    .plus(letzteStelle(wert100).durch(zahl(2))) // der Wert pro 100 g auch
    .plus(zahl("0.03").mal(groessere(wert100, hochgerechnet))) // Hersteller runden nicht immer gleich
    .plus(zahl("0.15"));
  return !wert100.minus(hochgerechnet).betrag().groesserAls(erlaubt);
}

/**
 * Welche Werte pro 100 g passen nicht zur Portionsspalte? Ergebnis: die Namen dieser Felder.
 *
 * Verglichen wird nur, wenn die Portionsspalte erkennbar dasselbe beschreibt: Mindestens drei
 * Werte stehen in beiden Spalten, und mindestens zwei Drittel davon passen zusammen. Passt fast
 * nichts, gehört die Spalte zu etwas anderem (zum Beispiel „mit Milch“).
 */
export function portionWiderspricht(werte100, wertePortion, portionMenge) {
  if (!portionMenge || !portionMenge.groesserAls(NULL)) return [];
  const beide = NAEHRWERTE.filter((feld) => werte100[feld] && wertePortion[feld]);
  if (beide.length < 3) return [];
  const daneben = beide.filter((feld) => !passtZurPortion(werte100[feld], wertePortion[feld], portionMenge));
  return daneben.length * 3 <= beide.length ? daneben : [];
}

/**
 * Ist ein Wert für diese Bezugsgröße unmöglich? Zum Beispiel 135 g Eiweiß pro 100 g: So fällt
 * auf, wenn beim Ablesen ein Komma verloren ging. Reines Fett hat rund 900 kcal pro 100 g. Pro
 * 100 ml sind etwas höhere Grammwerte möglich (Honig, Sirup). Pro Stück gibt es keine Grenze.
 */
export function kannNichtStimmen(feld, wert, basis) {
  if (basis === BASIS_100G) return wert.groesserAls(zahl(feld === "kcal" ? 930 : 100));
  if (basis === BASIS_100ML) return wert.groesserAls(zahl(feld === "kcal" ? 930 : 150));
  return false;
}

/** Prüft eine Menge (Gramm, Milliliter oder Anzahl Stück). Sie muss größer als 0 sein. */
export function mengePruefen(eingabe) {
  const menge = zahlLesen(eingabe, "menge");
  if (!menge.groesserAls(NULL)) throw new Eingabefehler({ menge: "Die Menge muss größer als 0 sein." });
  return menge;
}

const TAGE_IM_MONAT = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

/** Ist das ein echtes Datum in der Form JJJJ-MM-TT, zum Beispiel 2026-12-28? */
export function istDatum(eingabe) {
  const treffer = typeof eingabe === "string" && /^([0-9]{4})-([0-9]{2})-([0-9]{2})$/.exec(eingabe);
  if (!treffer) return false;
  const [jahr, monat, tag] = treffer.slice(1).map(Number);
  const schaltjahr = (jahr % 4 === 0 && jahr % 100 !== 0) || jahr % 400 === 0;
  if (jahr < 1 || monat < 1 || monat > 12) return false;
  return tag >= 1 && tag <= TAGE_IM_MONAT[monat - 1] + (monat === 2 && schaltjahr ? 1 : 0);
}

export function datumPruefen(eingabe, feld = "datum") {
  if (istDatum(eingabe)) return eingabe;
  throw new Eingabefehler({ [feld]: "Bitte ein gültiges Datum wählen." });
}

/** Prüft, ob eine Mahlzeit ausgewählt wurde. Ob es sie gibt, weiß nur der Speicher. */
export function mahlzeitPruefen(eingabe, feld = "mahlzeit") {
  if (Number.isSafeInteger(eingabe) && eingabe > 0) return eingabe;
  throw new Eingabefehler({ [feld]: "Bitte eine Mahlzeit wählen." });
}

/** Prüft den Namen einer Mahlzeit und gibt ihn aufgeräumt zurück. */
export function mahlzeitnamePruefen(eingabe) {
  const name = typeof eingabe === "string" ? woerter(eingabe).join(" ") : "";
  if (!name) throw new Eingabefehler({ name: "Bitte einen Namen eingeben." });
  if (zeichenAnzahl(name) > MAX_MAHLZEITNAME) {
    throw new Eingabefehler({ name: `Der Name ist zu lang (höchstens ${MAX_MAHLZEITNAME} Zeichen).` });
  }
  return name;
}

export const MAX_KALORIENZIEL = 99999;
const GANZE_ZAHL = /^[0-9]+$/;
const MIT_TAUSENDERPUNKTEN = /^[1-9][0-9]{0,2}(?:\.[0-9]{3})+$/;

/**
 * Prüft ein tägliches Kalorienziel in kcal: eine ganze Zahl über 0. Auch die Schreibweise mit
 * Tausenderpunkt ("2.000") ist erlaubt, denn hier kommen nur ganze Zahlen vor.
 */
export function kalorienzielPruefen(eingabe) {
  const nein = (text) => new Eingabefehler({ kcal: text });
  let text;
  if (eingabe === null || eingabe === undefined) text = "";
  else if (typeof eingabe === "string") text = ohneRand(eingabe);
  else if (Number.isInteger(eingabe)) text = String(eingabe);
  else throw nein("Bitte eine ganze Zahl eingeben, zum Beispiel 2000.");

  if (text === "") throw nein("Bitte ein Kalorienziel eingeben.");
  if (MINUSZEICHEN.includes(text[0])) throw nein("Das Ziel muss größer als 0 sein.");
  if (MIT_TAUSENDERPUNKTEN.test(text)) text = text.replaceAll(".", "");
  if (!GANZE_ZAHL.test(text)) {
    if (zeichenAnzahl(text) <= MAX_ZEICHEN && ZAHL.test(text)) {
      throw nein("Bitte eine ganze Zahl ohne Komma eingeben, zum Beispiel 2000.");
    }
    throw nein(`„${anfang(text, 20)}“ ist keine gültige Zahl. Beispiel: 2000`);
  }
  if (text.length > MAX_ZEICHEN || Number(text) > MAX_KALORIENZIEL) {
    throw nein(`Das ist zu viel. Möglich sind höchstens ${MAX_KALORIENZIEL} kcal.`);
  }
  if (Number(text) <= 0) throw nein("Das Ziel muss größer als 0 sein.");
  return Number(text);
}

// Makro-Ziele: Aus dem Kalorienziel wird berechnet, wie viel Gramm Kohlenhydrate,
// Eiweiß und Fett es am Tag sein sollen.
export const MAKROS = ["kohlenhydrate", "eiweiss", "fett"]; // in der Reihenfolge der Anzeige
const MAKRO_TITEL = { kohlenhydrate: "Kohlenhydrate", eiweiss: "Eiweiß", fett: "Fett" };
const KCAL_PRO_GRAMM = { kohlenhydrate: 4, eiweiss: 4, fett: 9 };
// So viel Prozent der Kalorien entfallen auf jedes Makro, solange nichts anderes eingestellt ist.
export const STANDARD_ANTEILE = { kohlenhydrate: 50, eiweiss: 30, fett: 20 };

/** Prüft die drei Prozentwerte: ganze Zahlen von 0 bis 100, zusammen genau 100. */
export function anteilePruefen(eingabe) {
  const fehler = {};
  const anteile = {};
  for (const makro of MAKROS) {
    const wert = eingabe[makro];
    let text = "";
    if (typeof wert === "string") text = ohneRand(wert);
    else if (Number.isInteger(wert)) text = String(wert);
    if (text.endsWith("%")) text = ohneRand(text.slice(0, -1));
    if (!GANZE_ZAHL.test(text) || text.length > 3 || Number(text) > 100) {
      fehler[makro] = "Bitte eine ganze Zahl von 0 bis 100 eingeben.";
    } else {
      anteile[makro] = Number(text);
    }
  }
  if (Object.keys(fehler).length > 0) throw new Eingabefehler(fehler);
  const zusammen = MAKROS.reduce((bisher, makro) => bisher + anteile[makro], 0);
  if (zusammen !== 100) {
    throw new Eingabefehler({ summe: `Zusammen sind das ${zusammen} %. Es müssen genau 100 % sein.` });
  }
  return anteile;
}

/**
 * Rechnet aus dem Kalorienziel die Ziele in ganzen Gramm aus:
 * Kalorienziel × Prozent ÷ 100 ÷ kcal pro Gramm.
 * Beispiel: 2000 kcal bei 50 / 30 / 20 Prozent ergeben 250 g Kohlenhydrate, 150 g Eiweiß und 44 g Fett.
 */
export function makroZiele(kalorienziel, anteile) {
  const ziele = {};
  for (const makro of MAKROS) {
    const gramm = zahl(kalorienziel).mal(zahl(anteile[makro])).durch(zahl(100)).durch(zahl(KCAL_PRO_GRAMM[makro]));
    ziele[makro] = Number(gramm.gerundet(0).ziffern);
  }
  return ziele;
}

// Tageswerte: Zucker und Ballaststoffe haben je einen eigenen Wert in Gramm. Er hängt nicht vom
// Kalorienziel ab. Bei Zucker ist er ein Maximum, bei Ballaststoffen ein Mindestwert.
const MAXIMUM = "zucker";
const MINDESTWERT = "ballaststoffe";
// Das gilt, solange nichts anderes eingestellt ist, auch für vergangene Tage ohne eigenen Wert.
export const STANDARD_GRENZEN = { [MAXIMUM]: 90, [MINDESTWERT]: 30 };
export const MAX_TAGESWERT = 999;
const GANZE_GRAMM = new RegExp(`^([0-9]{1,12})[${LEER}]*g?$`);

/** Prüft die Tageswerte für Zucker und Ballaststoffe: ganze Gramm über 0, höchstens 999. */
export function grenzenPruefen(eingabe) {
  const fehler = {};
  const grenzen = {};
  for (const [feld, voreingestellt] of Object.entries(STANDARD_GRENZEN)) {
    const wert = eingabe[feld];
    let text = "";
    if (typeof wert === "string") text = ohneRand(wert);
    else if (Number.isInteger(wert)) text = String(wert);
    const treffer = GANZE_GRAMM.exec(text);
    const gramm = treffer ? Number(treffer[1]) : 0;
    if (gramm > MAX_TAGESWERT) fehler[feld] = `Das ist zu viel. Möglich sind höchstens ${MAX_TAGESWERT} g.`;
    else if (gramm > 0) grenzen[feld] = gramm;
    else fehler[feld] = `Bitte eine ganze Zahl über 0 eingeben, zum Beispiel ${voreingestellt}.`;
  }
  if (Object.keys(fehler).length > 0) throw new Eingabefehler(fehler);
  return grenzen;
}

// ---------------------------------------------------------------------------
// Rechnen
// ---------------------------------------------------------------------------

/**
 * Rechnet die Nährwerte für eine Menge aus.
 *
 * werte: die Nährwerte pro 100 g, pro 100 ml oder pro Stück (null = unbekannt)
 * menge: Gramm, Milliliter oder Anzahl Stück
 * Unbekannte Werte bleiben unbekannt und werden nicht zu 0.
 */
export function eintragBerechnen(werte, basis, menge) {
  if (!BASEN.includes(basis)) throw new Error(`Unbekannte Basis: ${basis}`);
  const faktor = basis === BASIS_STUECK ? menge : menge.durch(zahl(100));
  return Object.fromEntries(
    NAEHRWERTE.map((feld) => [feld, werte[feld] === null ? null : werte[feld].mal(faktor)])
  );
}

/**
 * Addiert berechnete Einträge, je Nährwert getrennt.
 *
 * Unbekannte Werte werden ausgelassen. Fehlt mindestens einer, ist die Summe als
 * unvollständig markiert. `bekannt` sagt, wie viele Werte in der Summe stecken.
 */
export function summe(berechneteEintraege) {
  const ergebnis = {};
  for (const feld of NAEHRWERTE) {
    const bekannt = berechneteEintraege.map((werte) => werte[feld]).filter((wert) => wert !== null);
    ergebnis[feld] = {
      wert: bekannt.reduce((bisher, wert) => bisher.plus(wert), NULL),
      unvollstaendig: bekannt.length < berechneteEintraege.length,
      bekannt: bekannt.length,
    };
  }
  return ergebnis;
}

/**
 * Wie sich die Kalorien auf Kohlenhydrate, Eiweiß und Fett verteilen, in ganzen Prozent.
 *
 * Gerechnet wird mit den Gramm, so wie sie auf der Seite stehen (eine Nachkommastelle). Zusammen sind es
 * immer genau 100: Zuerst wird abgerundet, und was dann fehlt, bekommen die mit dem größten Rest.
 * Sind alle drei 0 oder unbekannt, gibt es nichts zu verteilen. Dann ist das Ergebnis null.
 * Beispiel: 75,4 g Kohlenhydrate, 39,6 g Eiweiß und 15,3 g Fett ergeben 50, 27 und 23.
 */
export function kalorienAnteile(summen) {
  const kcal = MAKROS.map((makro) => summen[makro].wert.gerundet(1).ziffern * BigInt(KCAL_PRO_GRAMM[makro]));
  const zusammen = kcal.reduce((bisher, wert) => bisher + wert, 0n);
  if (zusammen === 0n) return null;
  const teile = kcal.map((wert, stelle) => ({
    makro: MAKROS[stelle],
    prozent: Number((wert * 100n) / zusammen),
    rest: Number((wert * 100n) % zusammen),
  }));
  const fehlt = 100 - teile.reduce((bisher, teil) => bisher + teil.prozent, 0);
  for (const teil of [...teile].sort((a, b) => b.rest - a.rest).slice(0, fehlt)) teil.prozent += 1;
  return Object.fromEntries(teile.map(({ makro, prozent }) => [makro, prozent]));
}

// ---------------------------------------------------------------------------
// Fertige Texte für die Anzeige
// ---------------------------------------------------------------------------

/** Ein Lebensmittel so, wie die Oberfläche es anzeigt (Zahlen als Text mit Komma). */
export function lebensmittelAnsicht(lebensmittel) {
  return {
    id: lebensmittel.id,
    name: lebensmittel.name,
    basis: lebensmittel.basis,
    basis_text: BASIS_TEXT[lebensmittel.basis],
    einheit: EINHEIT[lebensmittel.basis],
    werte: Object.fromEntries(
      NAEHRWERTE.map((feld) => [
        feld,
        lebensmittel[feld] === null ? null : zahlGenauAlsText(lebensmittel[feld]),
      ])
    ),
  };
}

function summeAnsicht(summen) {
  return Object.fromEntries(
    Object.entries(summen).map(([feld, teil]) => [
      feld,
      {
        text: zahlAlsText(teil.wert, NACHKOMMASTELLEN[feld]),
        unvollstaendig: teil.unvollstaendig,
        // Kein einziger Wert bekannt: Dann gibt es nichts Sinnvolles anzuzeigen.
        unbekannt: teil.unvollstaendig && teil.bekannt === 0,
      },
    ])
  );
}

/** Rundet einen Prozentwert für den Balken auf eine Stelle. Genau dazwischen gewinnt die gerade Ziffer. */
function aufEineStelle(wert) {
  if (Number.isInteger(wert * 4) && (wert * 4) % 4 === 1) return Number((Math.floor(wert) + 0.2).toFixed(1));
  return Number(wert.toFixed(1));
}

/**
 * Stellt einen Nährwert seinem Ziel gegenüber: gegessen, Ziel und was noch übrig ist.
 *
 * Diese eine Rechnung gilt für die Bereiche "Tag" und "Nährwerte". Darum stehen in beiden immer
 * dieselben Zahlen. Übrig = Ziel minus Gegessen, gerechnet mit der gerundeten Summe, so wie sie
 * auf der Seite steht. Dadurch passen die drei Zahlen immer zusammen. Über dem Ziel gibt es keine
 * Minuszahl, sondern den Stand "ueber" mit dem Betrag. Fehlt bei einem Eintrag der Wert, zählt er
 * nicht als 0: Die Summe ist dann als unvollständig markiert.
 */
function vergleich(teil, ziel) {
  const gegessen = teil.wert.gerundet(0).ziffern;
  const ansicht = {
    ziel: null,
    gegessen: String(gegessen),
    unvollstaendig: teil.unvollstaendig,
    unbekannt: teil.unvollstaendig && teil.bekannt === 0,
    stand: "ohne_ziel",
    betrag: null,
    anteil: 0, // so viel Prozent des Ziels sind gegessen, höchstens 100 (für den Balken)
  };
  if (ziel === null || ziel === undefined) return ansicht;
  const uebrig = BigInt(ziel) - gegessen;
  ansicht.ziel = String(ziel);
  ansicht.stand = uebrig >= 0n ? "uebrig" : "ueber";
  ansicht.betrag = String(uebrig >= 0n ? uebrig : -uebrig);
  if (ziel > 0) ansicht.anteil = Math.min(100, aufEineStelle((Number(gegessen) * 100) / ziel));
  else ansicht.anteil = gegessen > 0n ? 100 : 0;
  return ansicht;
}

/** Je Makro gegessen, Ziel und übrig (siehe vergleich). */
function makroAnsicht(kalorienziel, anteile, summen) {
  const ziele = kalorienziel === null ? {} : makroZiele(kalorienziel, anteile);
  return MAKROS.map((makro) => ({
    feld: makro,
    titel: MAKRO_TITEL[makro],
    prozent: anteile[makro],
    ...vergleich(summen[makro], ziele[makro]),
  }));
}

// Der Bereich "Nährwerte" zeigt je Nährwert eine Zeile, in dieser Reihenfolge. Zucker hat eine
// eigene Zeile, bleibt aber ein Teil der Kohlenhydrate: Er wird nirgends dazugezählt.
const NAEHRWERT_TITEL = {
  kcal: "Kalorien",
  kohlenhydrate: "Kohlenhydrate",
  eiweiss: "Eiweiß",
  fett: "Fett",
  zucker: "Zucker",
  ballaststoffe: "Ballaststoffe",
};

/**
 * Eine Zeile der Tabelle im Bereich "Nährwerte" mit allem, was in ihr steht.
 *
 * "uebrig" ist Ziel minus Gegessen, über dem Ziel also eine Minuszahl. Es fehlt (null), wenn es
 * kein Ziel gibt oder kein einziger Wert bekannt ist. Beim Stand "erreicht" zeigt die Seite statt
 * der Zahl ein Häkchen. "beitraege" sagt, wie viel jede Mahlzeit beigetragen hat. "fehlt_bei"
 * nennt die Lebensmittel, bei denen dieser Wert fehlt.
 */
function naehrwertZeile(feld, zahlen, mahlzeiten) {
  let { stand, betrag: uebrig } = zahlen;
  if (stand === "ueber") uebrig = MINUS + uebrig;
  if (zahlen.unbekannt) uebrig = null;
  // Ballaststoffe: Ab dem Tageswert ist es geschafft, mehr ist hier gut.
  if (feld === MINDESTWERT && (stand === "ueber" || zahlen.betrag === "0")) stand = "erreicht";

  const fehltBei = new Map(); // jedes Lebensmittel je Mahlzeit nur einmal
  for (const mahlzeit of mahlzeiten) {
    for (const eintrag of mahlzeit.eintraege) {
      if (eintrag.werte[feld] !== null) continue;
      fehltBei.set(JSON.stringify([eintrag.name, mahlzeit.titel]), { name: eintrag.name, mahlzeit: mahlzeit.titel });
    }
  }
  return {
    feld,
    titel: NAEHRWERT_TITEL[feld],
    einheit: feld === "kcal" ? "kcal" : "g",
    gegessen: zahlen.gegessen,
    ziel: zahlen.ziel,
    uebrig,
    unvollstaendig: zahlen.unvollstaendig,
    unbekannt: zahlen.unbekannt,
    stand,
    anteil: zahlen.anteil,
    beitraege: mahlzeiten.map((mahlzeit) => ({
      mahlzeit: mahlzeit.titel,
      leer: mahlzeit.eintraege.length === 0,
      ...mahlzeit.summe[feld],
    })),
    fehlt_bei: [...fehltBei.values()],
  };
}

/** Was der Bereich "Einstellungen" zeigt: Kalorienziel, Prozentwerte, Gramm-Ziele und Tageswerte. */
export function einstellungenAnsicht(kalorienziel, anteile, grenzen) {
  const ziele = kalorienziel === null ? null : makroZiele(kalorienziel, anteile);
  return {
    kalorienziel: kalorienziel === null ? null : String(kalorienziel),
    grenzen: Object.fromEntries(Object.keys(STANDARD_GRENZEN).map((feld) => [feld, String(grenzen[feld])])),
    anteile: Object.fromEntries(MAKROS.map((makro) => [makro, anteile[makro]])),
    standard_anteile: { ...STANDARD_ANTEILE },
    makros: MAKROS.map((makro) => ({
      feld: makro,
      titel: MAKRO_TITEL[makro],
      prozent: anteile[makro],
      kcal_pro_gramm: KCAL_PRO_GRAMM[makro],
      gramm: ziele === null ? null : String(ziele[makro]),
    })),
  };
}

/**
 * Baut aus den Einträgen eines Tages alles, was die Bereiche "Tag" und "Nährwerte" zeigen: die
 * Mahlzeiten mit ihren Einträgen und Summen, die Tagessumme, das Kalorienziel, die Makro-Ziele
 * und die Tabelle für den Bereich "Nährwerte".
 *
 * mahlzeiten: alle Mahlzeiten in der Reihenfolge der Anzeige, je mit "id", "name" und "entfernt".
 *   Eine entfernte Mahlzeit erscheint nur an Tagen, an denen noch etwas in ihr eingetragen ist.
 *   So bleiben frühere Tage, wie sie waren.
 * ziel: das Kalorienziel dieses Tages oder null
 * Summen werden aus den genauen Werten gebildet, nicht aus den gerundeten.
 */
export function tagesansicht(eintraege, mahlzeiten, ziel, anteile, grenzen) {
  const nachMahlzeit = new Map();
  for (const eintrag of eintraege) {
    if (!nachMahlzeit.has(eintrag.mahlzeit)) nachMahlzeit.set(eintrag.mahlzeit, []);
    nachMahlzeit.get(eintrag.mahlzeit).push(eintrag);
  }
  const abschnitte = mahlzeiten.map(({ id, name, entfernt }) => ({ id, titel: name, entfernt: Boolean(entfernt) }));
  // Sicherheitsnetz: Sollte ein Eintrag zu keiner bekannten Mahlzeit gehören, geht er
  // nicht verloren, sondern steht in einem eigenen Abschnitt.
  for (const nummer of nachMahlzeit.keys()) {
    if (!mahlzeiten.some((mahlzeit) => mahlzeit.id === nummer)) {
      abschnitte.push({ id: nummer, titel: "Ohne Mahlzeit", entfernt: true });
    }
  }

  const ansicht = [];
  const alleWerte = [];
  for (const { id, titel, entfernt } of abschnitte) {
    const zugehoerig = nachMahlzeit.get(id) || [];
    if (entfernt && zugehoerig.length === 0) continue;
    const werteDerMahlzeit = [];
    const zeilen = zugehoerig.map((eintrag) => {
      const werte = eintragBerechnen(eintrag, eintrag.basis, eintrag.menge);
      werteDerMahlzeit.push(werte);
      return {
        id: eintrag.id,
        name: eintrag.name,
        basis: eintrag.basis,
        menge: zahlGenauAlsText(eintrag.menge),
        einheit: EINHEIT[eintrag.basis],
        werte: Object.fromEntries(
          NAEHRWERTE.map((feld) => [
            feld,
            werte[feld] === null ? null : zahlAlsText(werte[feld], NACHKOMMASTELLEN[feld]),
          ])
        ),
      };
    });
    alleWerte.push(...werteDerMahlzeit);
    const summen = summe(werteDerMahlzeit);
    ansicht.push({ id, titel, entfernt, eintraege: zeilen, summe: summeAnsicht(summen), kcal_anteile: kalorienAnteile(summen) });
  }

  const tagessumme = summe(alleWerte);
  const kalorien = vergleich(tagessumme.kcal, ziel);
  const makros = makroAnsicht(ziel, anteile, tagessumme);
  // Die Tabelle übernimmt genau diese Zahlen. Dazu kommen Zucker und Ballaststoffe.
  const zahlen = { kcal: kalorien };
  for (const makro of makros) zahlen[makro.feld] = makro;
  for (const feld of Object.keys(STANDARD_GRENZEN)) zahlen[feld] = vergleich(tagessumme[feld], grenzen[feld]);
  return {
    mahlzeiten: ansicht,
    tagessumme: summeAnsicht(tagessumme),
    kalorienziel: kalorien,
    makros,
    naehrwerte: Object.keys(NAEHRWERT_TITEL).map((feld) => naehrwertZeile(feld, zahlen[feld], ansicht)),
    anzahl_eintraege: alleWerte.length,
  };
}
