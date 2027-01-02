/*
 * Ernährungsplan – Bedienung der Oberfläche.
 *
 * Hier wird nichts gerechnet und nichts geprüft. Eingaben gehen als Text an anfragen.js,
 * und angezeigt wird, was von dort zurückkommt. Alles läuft auf diesem Gerät.
 */

import { anfrage } from "./anfragen.js";

// ---------------------------------------------------------------------------
// Kleine Helfer
// ---------------------------------------------------------------------------

const $ = (id) => document.getElementById(id);

const AM_IPHONE =
  /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
// Wurde die App über das Symbol auf dem Home-Bildschirm geöffnet, also im Vollbild?
const ALS_APP = navigator.standalone === true || window.matchMedia("(display-mode: standalone)").matches;
// Wird dieses Gerät mit dem Finger bedient, also kein Rechner mit Maus?
const MIT_FINGER = navigator.standalone === true || window.matchMedia("(pointer: coarse)").matches;
// Am Handy sind die Fenster ganze Seiten oder Flächen von unten. Dieselbe Breite steht in stil.css.
const AM_HANDY = window.matchMedia("(max-width: 899px)");

/** Merkt sich etwas auf diesem Gerät. Erlaubt der Browser das nicht, geht es ohne. */
const merkzettel = {
  lesen(speicher, name) {
    try {
      return JSON.parse(window[speicher].getItem(name) || "null");
    } catch (fehler) {
      return null;
    }
  },
  schreiben(speicher, name, inhalt) {
    try {
      window[speicher].setItem(name, JSON.stringify(inhalt));
    } catch (fehler) {
      // Speicher voll oder gesperrt
    }
  },
  loeschen(speicher, name) {
    try {
      window[speicher].removeItem(name);
    } catch (fehler) {
      // gesperrt
    }
  },
};

/**
 * Baut ein HTML-Element. Texte werden immer als reiner Text eingesetzt, nie
 * als HTML. So kann ein Lebensmittelname die Seite nicht durcheinanderbringen.
 */
function el(tag, eigenschaften, ...kinder) {
  const element = document.createElement(tag);
  for (const [name, wert] of Object.entries(eigenschaften || {})) {
    if (wert === null || wert === undefined || wert === false) continue;
    if (name === "klasse") element.className = wert;
    else if (name === "text") element.textContent = wert;
    else if (name.startsWith("on")) element.addEventListener(name.slice(2), wert);
    else if (wert === true) element.setAttribute(name, "");
    else element.setAttribute(name, wert);
  }
  for (const kind of kinder) {
    if (kind === null || kind === undefined || kind === false) continue;
    element.append(kind);
  }
  return element;
}

// Kleine Bilder für Knöpfe, die erst hier entstehen: jeweils die Linien, aus denen sie bestehen.
const ZEICHEN = {
  plus: "M12 5v14M5 12h14",
  hoch: "M6 14.5l6-6 6 6",
  runter: "M6 9.5l6 6 6-6",
  weg: "M7 7l10 10M17 7L7 17",
  griff: "M5 8h14M5 12h14M5 16h14",
  haken: "M5.5 12.8l4.2 4.2 8.8-9.6",
};

/** Eines der kleinen Bilder aus ZEICHEN, zum Beispiel das Plus. */
function zeichen(name, groesse = 20, staerke = 2.4) {
  const netz = "http://www.w3.org/2000/svg";
  const bild = document.createElementNS(netz, "svg");
  const strich = document.createElementNS(netz, "path");
  const setzen = (element, eigenschaften) => {
    for (const [merkmal, wert] of Object.entries(eigenschaften)) element.setAttribute(merkmal, wert);
  };
  setzen(bild, {
    viewBox: "0 0 24 24",
    width: String(groesse),
    height: String(groesse),
    "aria-hidden": "true",
  });
  setzen(strich, {
    d: ZEICHEN[name],
    fill: "none",
    stroke: "currentColor",
    "stroke-width": String(staerke),
    "stroke-linecap": "round",
    "stroke-linejoin": "round",
  });
  bild.append(strich);
  return bild;
}

// Die Nährwerte in der Reihenfolge des Formulars.
const SPALTEN = [
  { feld: "kcal", titel: "kcal", einheit: "" },
  { feld: "kohlenhydrate", titel: "Kohlenhydrate", einheit: "g" },
  { feld: "zucker", titel: "Zucker", einheit: "g" },
  { feld: "eiweiss", titel: "Eiweiß", einheit: "g" },
  { feld: "fett", titel: "Fett", einheit: "g" },
  { feld: "ballaststoffe", titel: "Ballaststoffe", einheit: "g" },
];

// Die Nährwerte außer kcal, so wie sie überall angezeigt werden.
const WERTE = SPALTEN.slice(1);

// ---------------------------------------------------------------------------
// Meldungen und Fehler
// ---------------------------------------------------------------------------

let meldungsUhr = null;
let meldungsOrt = null; // Eine Meldung mit Knopf gehört zu der Ansicht, in der sie erschienen ist.

/** Zeigt unten kurz eine Meldung an, auf Wunsch mit einem Knopf: { text, tun }. */
function zeigeMeldung(text, schlecht, knopf = null) {
  const kasten = $("meldung");
  // Ein offenes Fenster liegt über allem anderen. Zu sehen ist die Meldung dann nur, wenn sie in ihm steht.
  const halter = oberstesFenster() || document.body;
  if (kasten.parentElement !== halter) halter.append(kasten);
  kasten.textContent = text;
  if (knopf) {
    const antippen = () => {
      meldungAusblenden();
      knopf.tun();
    };
    kasten.append(el("button", { type: "button", text: knopf.text, onclick: antippen }));
  }
  kasten.classList.toggle("schlecht", Boolean(schlecht));
  kasten.classList.toggle("mit-knopf", Boolean(knopf));
  kasten.hidden = false;
  meldungsOrt = knopf ? adresseVonHier() : null;
  clearTimeout(meldungsUhr);
  meldungsUhr = setTimeout(meldungAusblenden, schlecht || knopf ? 7000 : 3000);
}

function meldungAusblenden() {
  clearTimeout(meldungsUhr);
  meldungsOrt = null;
  $("meldung").hidden = true;
}

/**
 * Das Fenster, das gerade ganz oben liegt, oder null. Über "Mahlzeiten bearbeiten"
 * kann ein zweites Fenster offen sein. Es steht in der Seite weiter hinten. Was am Rechner
 * neben der Liste der Einstellungen steht, ist ein Teil der Seite und kein Fenster.
 */
function oberstesFenster() {
  const offene = document.querySelectorAll("dialog[open]:not(.daneben)");
  return offene.length ? offene[offene.length - 1] : null;
}

/**
 * Die Zeile für Fehler, die zu keinem Feld gehören. "Lebensmittel hinzufügen" hat zwei davon:
 * eine bei der Suche und eine bei der Menge. Es gilt die, die gerade zu sehen ist.
 */
function allgemeineZeile(bereich) {
  const zeilen = [...bereich.querySelectorAll('[data-fehler="allgemein"]')];
  return zeilen.find((zeile) => !zeile.parentElement.closest("[hidden], [inert]")) || zeilen[0];
}

/** Unerwarteter Fehler: im offenen Fenster zeigen, sonst als Meldung unten. */
function fehlerMelden(fehler) {
  console.error(fehler);
  const text = "Da ist etwas schiefgegangen. Bitte schließ die App und öffne sie noch einmal.";
  const fenster = oberstesFenster();
  const zeile = fenster && allgemeineZeile(fenster);
  if (zeile) {
    zeile.textContent = text;
    zeile.hidden = false;
    zeile.scrollIntoView({ block: "nearest" }); // in langen Fenstern stünde sie sonst außer Sicht
  } else {
    zeigeMeldung(text, true);
  }
}

/** Macht aus einer Funktion eine, die bei Fehlern eine Meldung zeigt. */
function sicher(funktion) {
  return async (...argumente) => {
    try {
      await funktion(...argumente);
    } catch (fehler) {
      fehlerMelden(fehler);
    }
  };
}

function fehlerLeeren(bereich) {
  for (const zeile of bereich.querySelectorAll(".fehler")) {
    zeile.hidden = true;
    zeile.textContent = "";
  }
  for (const feld of bereich.querySelectorAll("[aria-invalid]")) {
    feld.removeAttribute("aria-invalid");
  }
}

/** Zeigt die Fehlermeldungen der App an den passenden Feldern eines Formulars. */
function fehlerZeigen(formular, inhalt) {
  fehlerLeeren(formular);
  const felder = inhalt.felder || {};
  let allgemein = Object.keys(felder).length === 0 ? inhalt.fehler || "Das hat nicht geklappt." : "";
  for (const [feld, text] of Object.entries(felder)) {
    const zeile = formular.querySelector(`[data-fehler="${CSS.escape(feld)}"]`);
    if (!zeile) {
      allgemein = allgemein || text;
      continue;
    }
    zeile.textContent = text;
    zeile.hidden = false;
    const eingabe = formular.querySelector(`[name="${CSS.escape(feld)}"]`);
    if (eingabe) eingabe.setAttribute("aria-invalid", "true");
  }
  if (allgemein) {
    const zeile = allgemeineZeile(formular);
    zeile.textContent = allgemein;
    zeile.hidden = false;
    zeile.scrollIntoView({ block: "nearest" });
  }
  // Der Cursor springt in das oberste Feld mit einem Fehler.
  const erstesFeld = formular.querySelector('[aria-invalid="true"]');
  if (erstesFeld) erstesFeld.focus();
}

/** Verbindet ein Formular mit seiner Aufgabe. Doppeltes Absenden wird verhindert. */
function beimAbsenden(formular, aufgabe) {
  formular.addEventListener("submit", async (ereignis) => {
    ereignis.preventDefault();
    if (formular.dataset.laeuft) return;
    formular.dataset.laeuft = "ja";
    try {
      zahlErgaenzen();
      await aufgabe();
    } catch (fehler) {
      fehlerMelden(fehler);
    } finally {
      delete formular.dataset.laeuft;
    }
  });
}

/** Stellt eine Sicherheitsfrage. Ergebnis: true bei Zustimmung. */
function fragen(titel, text, jaText, neinText = "Abbrechen") {
  return new Promise((fertig) => {
    const fenster = $("dialog-frage");
    $("fr-titel").textContent = titel;
    $("fr-text").textContent = text;
    $("fr-ja").textContent = jaText;
    $("fr-nein").textContent = neinText;
    fenster.returnValue = "";
    fenster.addEventListener("close", () => fertig(fenster.returnValue === "ja"), { once: true });
    fenster.showModal();
  });
}

// ---------------------------------------------------------------------------
// Fenster: öffnen und zurückgehen
// ---------------------------------------------------------------------------
//
// Am Rechner sind alle Fenster kleine Fenster. Am Handy gibt es drei Arten (in index.html steht, welches
// Fenster welche hat): eine ganze Seite, eine Fläche von unten und das kleine Fenster für Rückfragen.

const beimOeffnen = new WeakMap(); // was in jedem Fenster stand, als es aufging

/** Alles, was in einem Fenster eingegeben oder gewählt ist, als Text. Suche und Dateien zählen nicht. */
function eingabenIn(fenster) {
  const felder = fenster.querySelectorAll('input:not([type="search"]):not([type="file"]):not(.tastatur-halter)');
  return JSON.stringify([...felder].map((feld) => (feld.type === "radio" ? auswahlZaehlt(feld) : wertVon(feld).trim())));
}

/**
 * Ob eine Auswahl als gewählt zählt. Unter "Tagesziele" zählt "Nach Körpergewicht" erst, wenn dazu auch Ziele
 * übernommen sind. Vorher gibt es dort nichts zu speichern: Wer nur nachsieht und zurückgeht, wird nicht gefragt.
 */
function auswahlZaehlt(feld) {
  if (feld.form !== $("tz-formular") || feld.name !== "modus" || $("tz-gramm-ziel-fett").value !== "") return feld.checked;
  return feld.value === "prozent";
}

/**
 * Öffnet ein Fenster und merkt sich, was darin steht. `feld`: Hier steht am Rechner gleich der Cursor.
 * Mit dem Finger geschieht das nicht, denn die Tastatur soll erst aufgehen, wenn ein Feld angetippt wird.
 */
function fensterOeffnen(fenster, feld = null) {
  if (AM_HANDY.matches) zurueckVorbereiten();
  fenster.showModal();
  const inhalt = fenster.querySelector(".fensterinhalt");
  if (inhalt) inhalt.scrollTop = 0;
  beimOeffnen.set(fenster, eingabenIn(fenster));
  if (feld && !MIT_FINGER) insFeld(feld);
}

/** Ist in einem Fenster etwas eingegeben, das noch nicht gespeichert ist? */
const getippt = (fenster) => fenster.open && eingabenIn(fenster) !== beimOeffnen.get(fenster);

const verwerfenFragen = () =>
  fragen("Eingaben verwerfen?", "Was du eingegeben hast, ist noch nicht gespeichert.", "Verwerfen", "Weiter bearbeiten");

/** Setzt den Cursor in ein Feld. Was darin steht, ist ausgewählt und lässt sich gleich überschreiben. */
function insFeld(feld) {
  feld.focus();
  if (feld.type === "text") feld.select();
}

/**
 * Der Weg zurück: der Pfeil oder das × links oben, die Esc-Taste und am iPhone das Wischen vom linken
 * Rand. Ist am Handy etwas eingegeben, aber noch nicht gespeichert, fragt die App vorher nach.
 */
async function zurueck(fenster) {
  // Bei "Lebensmittel hinzufügen" liegt die Menge am Handy als Fläche über der Liste. Sie geht zuerst zu.
  const auswahl = fenster === $("dialog-hinzufuegen");
  const nurMenge = auswahl && AM_HANDY.matches && Boolean(hzLebensmittel);
  const offen = auswahl ? nurMenge && $("hz-menge").value.trim() !== "" : getippt(fenster);
  if (AM_HANDY.matches && offen && !(await verwerfenFragen())) return;
  if (nurMenge) hzSchritt(null);
  else if (fenster === $("dialog-start")) await einrichtenSpaeter();
  else fenster.close();
}

/**
 * Wie schnell der Finger zuletzt war: Pixel je Millisekunde, nach unten oder nach rechts positiv. Es zählt die
 * letzte Zehntelsekunde. `spur`: wann er wo war, je { zeit, ort }.
 */
function schwung(spur, jetzt) {
  const zuletzt = spur.filter(({ zeit }) => jetzt - zeit < 100);
  if (zuletzt.length < 2) return 0;
  const [erstes, letztes] = [zuletzt[0], zuletzt[zuletzt.length - 1]];
  return letztes.zeit > erstes.zeit ? (letztes.ort - erstes.ort) / (letztes.zeit - erstes.zeit) : 0;
}

const ZIEHEN_AB = 6; // Erst nach so vielen Pixeln folgt die Fläche dem Finger. Beim Antippen hält sie so still.
const ZIEHEN_WEIT = 110; // Wird sie weiter heruntergezogen, geht sie zu ...
const ZIEHEN_SCHNELL = 0.5; // ... und auch bei einem schnellen Wisch nach unten (Pixel je Millisekunde).
const GLEITEN_MS = 200; // so lange gleitet etwas danach hinaus oder zurück, siehe .gleitet und .wisch in stil.css

/** Eine Fläche, die sich mit dem Finger herunterziehen lässt. Losgelassen geht sie zu oder gleitet zurück. */
function ziehbarMachen(fenster) {
  const inhalt = fenster.querySelector(".fensterinhalt");
  let zug = null; // solange ein Finger aufliegt, der ziehen könnte
  let uhr = null; // läuft, solange die Fläche gleitet

  const gleiten = (wohin, danach) => {
    fenster.classList.add("gleitet");
    fenster.style.transform = wohin;
    uhr = setTimeout(danach, GLEITEN_MS);
  };
  const stillstehen = () => {
    clearTimeout(uhr);
    fenster.classList.remove("gleitet", "geht");
    fenster.style.transform = "";
  };

  fenster.addEventListener(
    "touchstart",
    (ereignis) => {
      if (zug && zug.weg > 0) gleiten("", stillstehen); // Ein zweiter Finger kam dazu: Dann gleitet sie zurück.
      // Neben der Fläche, mit zwei Fingern und in einem Textfeld (dort setzt man den Cursor) wird nicht gezogen.
      const [finger, zweiter] = ereignis.touches;
      const geht = AM_HANDY.matches && !zweiter && ereignis.target !== fenster && ereignis.target.tagName !== "INPUT";
      zug = geht ? { x: finger.clientX, y: finger.clientY, weg: 0, spur: [] } : null;
    },
    { passive: true }
  );

  fenster.addEventListener(
    "touchmove",
    (ereignis) => {
      if (!zug) return;
      const [finger] = ereignis.touches;
      const weg = finger.clientY - zug.y;
      if (zug.weg === 0) {
        // Nach oben, zur Seite oder solange der Inhalt noch nicht wieder ganz oben steht, wird nur gescrollt.
        const quer = Math.abs(finger.clientX - zug.x);
        const gescrollt = inhalt.contains(ereignis.target) && inhalt.scrollTop > 0;
        if (gescrollt || weg < -ZIEHEN_AB || quer > Math.max(Math.abs(weg), ZIEHEN_AB)) zug = null;
        if (!zug || weg <= 0) return;
        if (weg > ZIEHEN_AB) stillstehen(); // Gleitet sie noch zurück, übernimmt jetzt der Finger.
      }
      ereignis.preventDefault(); // sonst würde der Inhalt mitscrollen
      zug.weg = Math.max(0, weg - ZIEHEN_AB);
      zug.spur = [...zug.spur.slice(-7), { zeit: ereignis.timeStamp, ort: finger.clientY }];
      fenster.style.transform = `translateY(${zug.weg}px)`;
    },
    { passive: false }
  );

  const loslassen = (ereignis) => {
    if (!zug) return;
    const { weg, spur } = zug;
    zug = null;
    if (weg === 0) return;
    const zu = ereignis.type === "touchend" && (weg > ZIEHEN_WEIT || schwung(spur, ereignis.timeStamp) > ZIEHEN_SCHNELL);
    if (zu && !getippt(fenster)) {
      document.activeElement.blur(); // Die Tastatur geht gleichzeitig zu.
      fenster.classList.add("geht");
      gleiten(`translateY(${weg + window.innerHeight - fenster.getBoundingClientRect().top}px)`, () => fenster.close());
    } else {
      gleiten("", stillstehen);
      if (zu) sicher(zurueck)(fenster); // Etwas ist eingegeben und nicht gespeichert: Dann fragt die App nach.
    }
  };
  fenster.addEventListener("touchend", loslassen);
  fenster.addEventListener("touchcancel", loslassen);
  fenster.addEventListener("close", stillstehen);
}

// ---------------------------------------------------------------------------
// Zahlenfelder: Antippen markiert die ganze Zahl
// ---------------------------------------------------------------------------
//
// Das erste Tippen irgendwo in die Zeile markiert die Zahl, und die erste Ziffer ersetzt sie ganz. Ein zweites
// Tippen setzt den Cursor: links von der Mitte der Zahl steht er vor ihr, rechts davon dahinter.
//
// Der Finger trifft dabei immer die Zeile und nie das Feld selbst (siehe stil.css). Tippt man am iPhone direkt
// in ein Feld, setzt es dort danach noch selbst den Cursor, und die Markierung wäre wieder weg. Erst wenn das
// Feld "frei" ist, also nach der ersten Ziffer oder dem zweiten Tippen, bedient man es direkt.

const MARKIERUNG_PRUEFEN_MS = [0, 80, 320, 250]; // in diesen Abständen sieht die App nach, ob die Markierung noch steht
const TASTATUR_KOMMT_MS = 1500; // Spätestens dann ist die Tastatur nach dem Antippen offen.

let zahl = null; // das aktive Zahlenfeld: { feld, vorher, hinweis, seit, frisch, geleert, pause }
let markierungHaelt = true; // sonst gilt die Ersatzlösung (siehe zahlLeeren)

/** Was in einem Feld gilt. Ist ein Pflichtfeld gerade leer, zählt noch der vorherige Wert. */
function wertVon(feld) {
  const leer = zahl && zahl.feld === feld && feld.value.trim() === "";
  return leer && (zahl.geleert || !("freiwillig" in feld.dataset)) ? zahl.vorher : feld.value;
}

/** Ein Zahlenfeld ist aktiv geworden: angetippt oder über die Pfeile über der Tastatur. */
function zahlAktiv(feld) {
  zahlAbschliessen();
  zahl = { feld, vorher: feld.value, hinweis: feld.placeholder, seit: Date.now(), frisch: true, geleert: false, pause: false };
  if (feld.value === "") zahlFreigeben(); // Hier gibt es nichts zu markieren.
  else if (markierungHaelt) zahlMarkieren(zahl);
  else zahlLeeren();
}

/** Markiert die ganze Zahl und sieht noch ein paarmal nach, bis die Tastatur sicher offen ist. */
function zahlMarkieren(stand, runde = 0) {
  if (stand !== zahl || !stand.frisch) return; // schon verlassen, getippt oder ein zweites Mal angetippt
  const { feld } = stand;
  if (feld.selectionStart !== 0 || feld.selectionEnd !== feld.value.length) {
    if (runde === MARKIERUNG_PRUEFEN_MS.length) {
      zahlLeeren();
      return;
    }
    feld.setSelectionRange(0, feld.value.length);
  }
  if (runde < MARKIERUNG_PRUEFEN_MS.length) setTimeout(zahlMarkieren, MARKIERUNG_PRUEFEN_MS[runde], stand, runde + 1);
}

/** Die Ersatzlösung, falls auf einem Gerät keine Markierung stehen bleibt: leeres Feld, die alte Zahl steht grau darin. */
function zahlLeeren() {
  const { feld } = zahl;
  markierungHaelt = false;
  Object.assign(zahl, { vorher: feld.value, geleert: true });
  feld.placeholder = feld.value;
  feld.value = "";
}

/** Ab jetzt bedient man das Feld selbst. */
function zahlFreigeben() {
  const { feld, vorher, hinweis, geleert } = zahl;
  if (geleert && feld.value === "") feld.value = vorher;
  feld.placeholder = hinweis;
  feld.classList.add("frei");
  Object.assign(zahl, { frisch: false, geleert: false });
}

/** Blieb ein Pflichtfeld leer, steht dort wieder der vorherige Wert. */
function zahlErgaenzen() {
  if (!zahl || wertVon(zahl.feld) === zahl.feld.value) return;
  const { feld, vorher, geleert } = zahl;
  feld.value = vorher;
  if (!geleert) feld.dispatchEvent(new Event("input", { bubbles: true })); // damit auch die Gramm wieder stimmen
}

/** Das Zahlenfeld wird verlassen. */
function zahlAbschliessen() {
  if (!zahl) return;
  zahlErgaenzen();
  zahl.feld.placeholder = zahl.hinweis;
  zahl.feld.classList.remove("frei");
  zahl = null;
}

/** Wo auf dem Bildschirm die Mitte der Zahl ist. */
function mitteDerZahl(feld) {
  const stil = getComputedStyle(feld);
  const kasten = feld.getBoundingClientRect();
  const stift = document.createElement("canvas").getContext("2d");
  stift.font = `${stil.fontWeight} ${stil.fontSize} ${stil.fontFamily}`;
  const halb = stift.measureText(feld.value).width / 2;
  if (stil.textAlign === "right") return kasten.right - parseFloat(stil.paddingRight) - halb;
  return kasten.left + parseFloat(stil.paddingLeft) + halb;
}

function zeileAngetippt(feld, ereignis) {
  ereignis.preventDefault(); // Der Name in der Zeile würde das Feld sonst noch einmal aktivieren.
  if (document.activeElement === feld) {
    // Ist das Feld aktiv, aber keine Tastatur da (etwa nach einem Wechsel der App), beginnt es von vorn.
    const tastatur = !MIT_FINGER || document.documentElement.classList.contains("tastatur");
    if (zahl && (tastatur || Date.now() - zahl.seit < TASTATUR_KOMMT_MS)) {
      zahlFreigeben();
      const stelle = ereignis.clientX < mitteDerZahl(feld) ? 0 : feld.value.length;
      feld.setSelectionRange(stelle, stelle);
      return;
    }
    feld.blur();
  }
  feld.focus(); // weiter geht es in zahlAktiv
}

for (const feld of document.querySelectorAll('input[inputmode="decimal"]:not(.tastatur-halter)')) {
  feld.addEventListener("focus", () => {
    if (zahl && zahl.feld === feld && zahl.pause) zahl.pause = false; // zurück in der App: Alles bleibt, wie es war.
    else zahlAktiv(feld);
  });
  feld.addEventListener("blur", () => {
    if (!zahl || zahl.feld !== feld) return;
    if (document.activeElement === feld) zahl.pause = true; // Nur die App ist in den Hintergrund gegangen.
    else zahlAbschliessen();
  });
  feld.addEventListener("input", () => {
    if (zahl && zahl.feld === feld) zahlFreigeben();
  });
  // Mit den Pfeiltasten einer echten Tastatur lässt sich die Markierung gleich verlassen.
  feld.addEventListener("keydown", () => {
    if (zahl && zahl.feld === feld && !zahl.geleert) zahlFreigeben();
  });
  const zeile = feld.closest(".feld");
  zeile.addEventListener("mousedown", (ereignis) => {
    if (ereignis.target !== feld) ereignis.preventDefault(); // sonst ginge die Tastatur beim zweiten Tippen kurz zu
  });
  zeile.addEventListener("click", (ereignis) => {
    if (ereignis.target !== feld) zeileAngetippt(feld, ereignis);
  });
}

// ---------------------------------------------------------------------------
// Anfragen an den Rest der App
// ---------------------------------------------------------------------------

let unterwegs = 0; // so viele Anfragen laufen gerade

/** Zum Beispiel api("GET", "/api/tag/2026-12-30"). Ergebnis: { ok, status, inhalt } (siehe anfragen.js). */
async function api(methode, pfad, daten) {
  unterwegs += 1;
  try {
    return await anfrage(methode, pfad, daten);
  } finally {
    unterwegs -= 1;
  }
}

// ---------------------------------------------------------------------------
// Datum
// ---------------------------------------------------------------------------

const DATUM_LANG = new Intl.DateTimeFormat("de-DE", {
  weekday: "long",
  day: "numeric",
  month: "long",
  year: "numeric",
});
const DATUM_OHNE_WOCHENTAG = new Intl.DateTimeFormat("de-DE", {
  day: "numeric",
  month: "long",
  year: "numeric",
});
const WOCHENTAG = new Intl.DateTimeFormat("de-DE", { weekday: "long" });
const DATUM_KURZ = new Intl.DateTimeFormat("de-DE", {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
});

function zweistellig(zahl) {
  return String(zahl).padStart(2, "0");
}

/** Datum als Text "JJJJ-MM-TT", nach der Uhr dieses Geräts (nicht Weltzeit). */
function alsText(datum) {
  return `${datum.getFullYear()}-${zweistellig(datum.getMonth() + 1)}-${zweistellig(datum.getDate())}`;
}

function ausText(text) {
  const [jahr, monat, tag] = text.split("-").map(Number);
  return new Date(jahr, monat - 1, tag);
}

function heute() {
  return alsText(new Date());
}

function verschieben(text, tage) {
  const datum = ausText(text);
  datum.setDate(datum.getDate() + tage);
  return alsText(datum);
}

function istDatum(text) {
  return /^\d{4}-\d{2}-\d{2}$/.test(text) && alsText(ausText(text)) === text;
}

function datumLang(text) {
  return DATUM_LANG.format(ausText(text));
}

// ---------------------------------------------------------------------------
// Zwischen den Bereichen wechseln
// ---------------------------------------------------------------------------

const BEREICHE = ["tag", "naehrwerte", "lebensmittel", "einstellungen"];
// "Tag" und "Nährwerte" zeigen immer denselben Tag. Wer in einem der beiden blättert, blättert in beiden.
const MIT_DATUM = ["tag", "naehrwerte"];
const zustand = { seite: "tag", datum: heute() };
let gezeigteSeite = null;

/** Zeigt der Bereich, der gerade zu sehen ist, einen bestimmten Tag? */
function zeigtTag() {
  return MIT_DATUM.includes(zustand.seite);
}

/** Liest aus der Adresse, welcher Bereich und welcher Tag gezeigt werden soll. */
function adresseLesen() {
  const teil = location.hash.replace(/^#/, "");
  if (teil === "lebensmittel" || teil === "einstellungen") {
    zustand.seite = teil;
    return;
  }
  const treffer = /^(tag|naehrwerte)(?:\/(\d{4}-\d{2}-\d{2}))?$/.exec(teil);
  zustand.seite = treffer ? treffer[1] : "tag";
  if (treffer && treffer[2] && istDatum(treffer[2])) zustand.datum = treffer[2];
}

function geheZu(seite, datum) {
  const ziel = MIT_DATUM.includes(seite) ? `#${seite}/${datum || zustand.datum}` : `#${seite}`;
  if (ziel !== adresseVonHier()) {
    zurueckVorbereiten();
    vorigeAnsichten.push(adresseVonHier());
    adresseSetzen(ziel);
  }
  sicher(anzeigen)();
}

// ----- Zurück mit einem Wisch vom linken Rand -----
//
// Das iPhone geht damit im Verlauf eine Stelle zurück. Danach ließe sich mit einem Wisch vom rechten Rand wieder
// vorblättern, und genau dort beginnt oft das Wischen, mit dem man einen Eintrag entfernt. Darum gibt es im Verlauf
// nie etwas zum Vorblättern: Er kennt nur zwei Stellen, "davor" und "hier", und die App steht immer auf der letzten.
// Welche Ansichten es davor gab, merkt sie sich selbst.

const vorigeAnsichten = []; // ihre Adressen, die neueste zuletzt

/** Ändert die Adresse, ohne dass der Verlauf länger wird. */
const adresseSetzen = (adresse) => history.replaceState(history.state, "", adresse);

/** Legt die beiden Stellen an, sobald es etwas gibt, von dem man zurückgehen kann. */
function zurueckVorbereiten() {
  if (history.state === "hier") return;
  history.replaceState("davor", "");
  hierher();
}

/** Stellt die App auf "hier". Was im Verlauf danach käme, gibt es damit nicht mehr. */
function hierher() {
  history.scrollRestoration = "manual"; // Beim Zurückgehen bleibt die Seite stehen, wo sie ist.
  history.pushState("hier", "", adresseVonHier());
  history.scrollRestoration = "auto"; // Beim Neuladen kommt sie wieder an dieselbe Stelle.
}

window.addEventListener("popstate", () => {
  if (history.state !== "davor") return;
  hierher();
  $("dialog-menue").close();
  const fenster = oberstesFenster();
  if (fenster) {
    // Ist ein Fenster offen, bleibt die Seite dahinter stehen, damit die Eingabe nicht bei einem anderen Tag
    // landet. Eine ganze Seite oder eine Fläche geht dabei zu, so wie mit dem Pfeil.
    if (AM_HANDY.matches && fenster.matches(".seite, .flaeche")) sicher(zurueck)(fenster);
  } else if (vorigeAnsichten.length > 0) {
    adresseSetzen(vorigeAnsichten.pop());
    sicher(anzeigen)();
  }
});

/** Schreibt einen Text nur, wenn er sich geändert hat. So bleibt die Seite ruhig. */
function textSetzen(element, text) {
  if (element.textContent !== text) element.textContent = text;
}

/** Oben: die große Überschrift, das Datum und die Knöpfe zum Blättern. */
function kopfZeigen() {
  const mitDatum = zeigtTag();
  $("tagwahl").hidden = !mitDatum;
  $("datumszeile").hidden = !mitDatum;

  let titel = zustand.seite === "lebensmittel" ? "Lebensmittel" : "Einstellungen";
  if (mitDatum) {
    const jetzt = heute();
    const nah = {
      [jetzt]: "Heute",
      [verschieben(jetzt, -1)]: "Gestern",
      [verschieben(jetzt, 1)]: "Morgen",
    }[zustand.datum];
    titel = nah || WOCHENTAG.format(ausText(zustand.datum));
    // Steht oben schon der Wochentag, braucht ihn das Datum darunter nicht noch einmal.
    const format = nah ? DATUM_LANG : DATUM_OHNE_WOCHENTAG;
    textSetzen($("datum-text"), format.format(ausText(zustand.datum)));
    if ($("datum-wahl").value !== zustand.datum) $("datum-wahl").value = zustand.datum;
    $("tag-heute").hidden = zustand.datum === jetzt;
  }
  textSetzen($("seiten-titel"), titel);

  // Der runde Plus-Knopf am Handy legt ein neues Lebensmittel an. Einträge für den Tag
  // kommen über das Plus bei der jeweiligen Mahlzeit dazu.
  $("plus").hidden = zustand.seite !== "lebensmittel";
}

async function anzeigen() {
  adresseLesen();
  if (meldungsOrt && meldungsOrt !== adresseVonHier()) meldungAusblenden(); // "Rückgängig" gilt nur für den Tag davor
  document.body.dataset.seite = zustand.seite;
  // Am Rechner: Die Unterseite der Einstellungen wird frei. Ist darin etwas getippt, wartet sie damit.
  if (zustand.seite !== "einstellungen" && nebenan() && !getippt(nebenan())) nebenanWegstellen();
  for (const bereich of BEREICHE) {
    const aktiv = bereich === zustand.seite;
    $(`seite-${bereich}`).hidden = !aktiv;
    const reiter = $(`reiter-${bereich}`);
    if (aktiv) reiter.setAttribute("aria-current", "page");
    else reiter.removeAttribute("aria-current");
  }
  kopfZeigen();
  if (gezeigteSeite !== zustand.seite) {
    gezeigteSeite = zustand.seite;
    window.scrollTo(0, 0); // ein anderer Bereich beginnt oben
  }
  if (zeigtTag()) {
    const wovon = zustand.seite === "naehrwerte" ? "Nährwerte am " : "";
    document.title = `${wovon}${DATUM_KURZ.format(ausText(zustand.datum))} – Ernährungsplan`;
    await tagLaden(); // füllt beide Bereiche, "Tag" und "Nährwerte"
  } else if (zustand.seite === "lebensmittel") {
    document.title = "Lebensmittel – Ernährungsplan";
    await lebensmittelLaden();
  } else {
    document.title = "Einstellungen – Ernährungsplan";
    await einstellungenLaden();
  }
}

// ---------------------------------------------------------------------------
// Gemeinsame Bausteine: Balken, Werte, Zeilen zum Aufklappen
// ---------------------------------------------------------------------------

const balkenStand = {}; // wie voll jeder Balken zuletzt war

/** Der gefüllte Teil eines Balkens. Er füllt sich kurz sichtbar: vom vorigen Stand bis zum neuen. */
function balkenFuellung(schluessel, anteil) {
  const fuellung = el("span", { klasse: "fuellung" });
  fuellung.style.width = `${balkenStand[schluessel] || 0}%`;
  balkenStand[schluessel] = anteil;
  setTimeout(() => {
    fuellung.style.width = `${anteil}%`;
  }, 30);
  return fuellung;
}

/** Ein Balken, der zeigt, wie viel vom Ziel erreicht ist. */
function balken(schluessel, anteil, eigenschaften) {
  return el(
    "div",
    {
      klasse: `balken${eigenschaften.ueber ? " ueber" : ""}`,
      role: "progressbar",
      "aria-label": eigenschaften.name,
      "aria-valuemin": "0",
      "aria-valuemax": eigenschaften.ziel,
      "aria-valuenow": String(Math.min(Number(eigenschaften.gegessen), Number(eigenschaften.ziel))),
      "aria-valuetext": eigenschaften.text,
    },
    balkenFuellung(schluessel, anteil)
  );
}

/** Steht da, wo kein Wert bekannt ist. Eine 0 wäre falsch. */
const unbekannt = () => el("span", { klasse: "unbekannt", text: "unbekannt" });

/** Eine Summe mit ihrer Einheit. Fehlt darin ein Wert, steht auf Wunsch "mind." davor. */
function summenText(summe, einheit, mitMind = false) {
  if (summe.unbekannt) return unbekannt();
  return `${mitMind && summe.unvollstaendig ? "mind. " : ""}${summe.text} ${einheit}`;
}

/** Steht klein und grau unter einer Summe: bei welchen Lebensmitteln der Wert fehlt. Jedes steht nur einmal da. */
const ohneAngabe = (lebensmittel) => `Ohne Angabe: ${[...new Set(lebensmittel.map((eines) => eines.name))].join(", ")}`;

/** Alle Nährwerte eines Lebensmittels außer kcal als Liste. */
function werteListe(werte) {
  return el(
    "dl",
    { klasse: "werte" },
    ...WERTE.map(({ feld, titel, einheit }) =>
      el("div", {}, el("dt", { text: titel }), el("dd", {}, werte[feld] === null ? unbekannt() : `${werte[feld]} ${einheit}`))
    )
  );
}

/** Die kcal-Zahl am Ende einer Zeile. Vorleseprogramme hören die Einheit dazu. */
function kcalFeld(text) {
  return el("span", { klasse: "kcal" }, text, el("span", { klasse: "nur-vorlesen", text: " kcal" }));
}

// Fast alle Lebensmittel gelten pro 100 g. Das steht einmal über der Liste, und nur bei den anderen steht es dabei.
const BASIS_KURZ = { stueck: "Stück", "100ml": "100 ml" };

/** Ein Lebensmittel in einer Liste: der Name, klein dahinter vielleicht "Stück" oder "100 ml", rechts grau die kcal. */
function listenZeile(lebensmittel) {
  const kurz = BASIS_KURZ[lebensmittel.basis];
  return [
    el("span", { klasse: "listen-name" }, lebensmittel.name, kurz && " ", kurz && el("span", { klasse: "basis-kurz", text: kurz })),
    el("span", { klasse: "listen-kcal", text: `${lebensmittel.werte.kcal === null ? "?" : lebensmittel.werte.kcal} kcal` }),
  ];
}

const offen = new Set(); // welche Zeilen gerade aufgeklappt sind

/**
 * Etwas zum Aufklappen: Der Kopf ist ein Knopf, darunter steht der Inhalt.
 * Was offen ist, bleibt offen, auch wenn die Seite ihre Zahlen neu holt. Nur beim
 * Blättern auf einen anderen Tag klappen die "Nährwerte" wieder zu (siehe naehrwerteZuklappen).
 */
function aufklappbar(schluessel, kopfKlasse, kopfKinder, inhalt) {
  const mehrId = `mehr-${schluessel}`;
  const istOffen = offen.has(schluessel);
  const mehr = el("div", { klasse: "mehr", id: mehrId, hidden: !istOffen }, ...inhalt);
  const kopf = el(
    "button",
    { type: "button", klasse: kopfKlasse, "aria-expanded": String(istOffen), "aria-controls": mehrId },
    ...kopfKinder,
    el("span", { klasse: "pfeil", "aria-hidden": "true" })
  );
  kopf.addEventListener("click", () => {
    const jetztOffen = kopf.getAttribute("aria-expanded") !== "true";
    kopf.setAttribute("aria-expanded", String(jetztOffen));
    mehr.hidden = !jetztOffen;
    if (jetztOffen) offen.add(schluessel);
    else offen.delete(schluessel);
  });
  return [kopf, mehr];
}

/** Klappt die Zeilen unter "Nährwerte" zu. Was in der Liste der Lebensmittel aufgeklappt ist, bleibt offen. */
function naehrwerteZuklappen() {
  for (const schluessel of [...offen]) {
    if (schluessel.startsWith("n-")) offen.delete(schluessel);
  }
}

// ---------------------------------------------------------------------------
// Bereich "Tag"
// ---------------------------------------------------------------------------

let gezeigterTag = null; // der Tag, dessen Einträge gerade auf der Seite stehen
let gezeigterTagInhalt = ""; // und was die App zuletzt für diesen Tag geliefert hat
let tagStand = null; // dasselbe zum Nachschlagen, zum Beispiel welche Mahlzeiten es gibt
let vortagStand = null; // der Tag davor, aber nur, wenn es von dort etwas zu übernehmen gibt
let tagAnfrage = 0; // laufende Nummer: Nur die neueste Anfrage darf die Seite ändern.

/** Die eigenen Mahlzeiten in ihrer Reihenfolge, je mit Nummer und Name. Entfernte gehören nicht dazu. */
function meineMahlzeiten() {
  return (tagStand ? tagStand.mahlzeiten : [])
    .filter((mahlzeit) => !mahlzeit.entfernt)
    .map((mahlzeit) => ({ id: mahlzeit.id, name: mahlzeit.titel }));
}

/** Eine Auswahl aus Mahlzeiten: eine Reihe von Knöpfen, von denen einer gewählt sein kann. */
function mahlzeitenPillen(name, mahlzeiten, gewaehlt) {
  return mahlzeiten.map((mahlzeit) =>
    el(
      "label",
      { klasse: "pille" },
      el("input", {
        type: "radio",
        name,
        value: String(mahlzeit.id),
        checked: mahlzeit.id === gewaehlt,
      }),
      el("span", { text: mahlzeit.name })
    )
  );
}

/** Was in einer Auswahl gewählt ist, als Text. Ist nichts gewählt: "". */
function auswahlWert(formular, name) {
  const punkt = formular.querySelector(`input[name="${CSS.escape(name)}"]:checked`);
  return punkt ? punkt.value : "";
}

/** Die Mahlzeit, die in einer Auswahl gewählt ist: ihre Nummer oder null. */
function gewaehlteMahlzeit(formular, name) {
  const wert = auswahlWert(formular, name);
  return wert ? Number(wert) : null;
}

/**
 * Holt die Einträge des Tages und zeigt sie an, in den Bereichen "Tag" und "Nährwerte"
 * zugleich. "still" heißt: bei Problemen keine Meldung zeigen (wenn ein Bereich nur
 * vorsorglich gefüllt wird).
 */
async function tagLaden(still = false) {
  const datum = zustand.datum;
  const nummer = ++tagAnfrage;

  let antwort;
  let davor = null;
  let wiegen = false; // Heute ist noch kein Gewicht eingetragen: Dann steht oben die Zeile "Gewicht eintragen".
  try {
    antwort = await api("GET", `/api/tag/${datum}`);
    if (antwort.ok) davor = await vortagHolen(antwort.inhalt);
    if (antwort.ok && datum === heute()) wiegen = (await gewichtStandLaden()) && !gewichtStand.heute_eingetragen;
  } catch (fehler) {
    if (nummer === tagAnfrage) tagNichtGeladen(datum);
    throw fehler; // die Meldung dazu zeigt, wer tagLaden aufgerufen hat
  }
  if (nummer !== tagAnfrage) return; // eine neuere Anfrage ist schon unterwegs
  if (zustand.datum !== datum) return; // inzwischen weitergeblättert
  if (!antwort.ok) {
    tagNichtGeladen(datum);
    if (!still) zeigeMeldung(antwort.inhalt.fehler || "Der Tag konnte nicht geladen werden.", true);
    return;
  }
  const tag = antwort.inhalt;
  vortagStand = davor;
  const inhalt = JSON.stringify([tag, davor !== null, wiegen]);
  if (gezeigterTag === datum && gezeigterTagInhalt === inhalt) return; // nichts Neues: Seite so lassen
  if (gezeigterTag !== datum) naehrwerteZuklappen(); // Bei einem anderen Tag ist wieder alles zugeklappt.
  tagStand = tag;
  kalorienzielZeigen(tag.kalorienziel);
  makrosZeigen(tag.makros, tag.kalorienziel);
  naehrwerteZeigen(tag);
  $("mahlzeiten").replaceChildren(...tag.mahlzeiten.map(mahlzeitZeigen));
  wisch = null; // Die Zeilen sind neu, und alle sind zu.
  offeneZeile = null;
  $("tag-kopieren").disabled = tag.anzahl_eintraege === 0;
  $("gestern-uebernehmen").hidden = davor === null;
  $("gewicht-eintragen").hidden = !wiegen;
  gezeigterTag = datum;
  gezeigterTagInhalt = inhalt;
}

/** Unter dem neuen Datum dürfen nicht die Einträge eines anderen Tages stehen bleiben. */
function tagNichtGeladen(datum) {
  if (zustand.datum !== datum || gezeigterTag === datum) return;
  gezeigterTag = null;
  gezeigterTagInhalt = "";
  tagStand = null;
  vortagStand = null;
  for (const kachel of ["kalorienziel", "nw-tag"]) {
    $(kachel).replaceChildren(el("p", { klasse: "leer", text: "Dieser Tag konnte nicht geladen werden." }));
  }
  $("makros").replaceChildren();
  $("makros").closest(".tafel").hidden = true; // eine leere Kachel sähe nur verwirrend aus
  $("mahlzeiten").replaceChildren();
  $("tag-kopieren").disabled = true;
  $("gestern-uebernehmen").hidden = true;
  $("gewicht-eintragen").hidden = true;
}

// ----- Kalorien: ganz oben und am größten steht, was übrig ist -----

/** Die große Zahl mit dem, was davor und dahinter steht. */
function grosseZahl(vorsatz, zahl, einheit) {
  return el(
    "p",
    { klasse: "gross" },
    vorsatz ? el("span", { klasse: "vorsatz", text: vorsatz }) : null,
    el("span", { klasse: "zahl", text: zahl }),
    el("span", { klasse: "einheit", text: einheit })
  );
}

function kalorienzielZeigen(ziel) {
  // Fehlt irgendwo ein kcal-Wert, zählt er nicht als 0: Die Summe ist dann unvollständig.
  const marke = () => (ziel.unvollstaendig ? el("span", { klasse: "marke", text: "unvollständig" }) : null);

  if (ziel.stand === "ohne_ziel") {
    // Ohne Ziel steht hier nur, was gegessen wurde, und der Weg zu den Tageszielen.
    const gegessen = ziel.unbekannt
      ? el("p", { klasse: "leer" }, "Gegessen: ", el("span", { klasse: "unbekannt", text: "unbekannt" }))
      : grosseZahl(ziel.unvollstaendig ? "mindestens" : "", ziel.gegessen, "kcal gegessen");
    $("kalorienziel").replaceChildren(
      ...[
        gegessen,
        marke(),
        ziel.tag_ist_vergangen && el("p", { klasse: "hinweis", text: "Für diesen Tag gab es noch kein Kalorienziel." }),
        !ziel.aktuelles_ziel &&
          el("button", { type: "button", klasse: "ziel-festlegen", text: "Kalorienziel festlegen", onclick: sicher(zuDenTageszielen) }),
      ].filter(Boolean)
    );
    return;
  }

  // Über dem Ziel steht keine Minuszahl, sondern "... kcal über dem Ziel".
  const ueber = ziel.stand === "ueber";
  let vorsatz = "";
  if (ziel.unvollstaendig) vorsatz = ueber ? "mindestens" : "höchstens";
  const gross = grosseZahl(vorsatz, ziel.betrag, ueber ? "kcal über dem Ziel" : "kcal übrig");

  const leiste = balken("kalorien", ziel.anteil, {
    ueber,
    name: "So viel vom Kalorienziel ist gegessen",
    ziel: ziel.ziel,
    gegessen: ziel.gegessen,
    text: `${ziel.gegessen} von ${ziel.ziel} kcal`,
  });

  const gegessen = el("span", {});
  if (ziel.unbekannt) {
    gegessen.append("Gegessen: ", el("span", { klasse: "unbekannt", text: "unbekannt" }));
  } else {
    gegessen.append(`${ziel.unvollstaendig ? "mind. " : ""}${ziel.gegessen} kcal gegessen`);
  }
  if (ziel.unvollstaendig) gegessen.append(" ", marke());

  const fuss = el("p", { klasse: "kalorien-fuss" }, gegessen, el("span", { text: `Ziel ${ziel.ziel} kcal` }));
  $("kalorienziel").replaceChildren(gross, leiste, fuss);
}

/** Das Ziel stellt man bei den Tageszielen ein: am Handy eine Seite über "Tag", am Rechner im Bereich "Einstellungen". */
async function zuDenTageszielen() {
  if (AM_HANDY.matches) {
    await unterseiteOeffnen("ziele");
  } else {
    unterseite = "ziele";
    geheZu("einstellungen");
  }
}

// ----- Makros: je Makro gegessen, Ziel und übrig -----

/** Zum Beispiel "88 von 150 g, noch 62 g" oder "162 von 150 g, 12 g über dem Ziel". */
function makroText(makro) {
  let gegessen = makro.gegessen;
  if (makro.unbekannt) gegessen = "unbekannt";
  else if (makro.unvollstaendig) gegessen = `mind. ${makro.gegessen}`;
  if (makro.stand === "ueber") {
    const mindestens = makro.unvollstaendig ? "mindestens " : "";
    return `${gegessen} von ${makro.ziel} g, ${mindestens}${makro.betrag} g über dem Ziel`;
  }
  const hoechstens = makro.unvollstaendig ? "höchstens " : "";
  return `${gegessen} von ${makro.ziel} g, ${hoechstens}noch ${makro.betrag} g`;
}

function makroSpalte(makro) {
  const hatZiel = makro.stand !== "ohne_ziel";
  const ueber = makro.stand === "ueber";

  const zahl = el("p", { klasse: "makro-zahl" });
  if (makro.unvollstaendig && !makro.unbekannt) zahl.append(el("span", { klasse: "vorsatz", text: "mind." }));
  zahl.append(el("span", { klasse: "zahl", text: makro.unbekannt ? "?" : makro.gegessen }));
  zahl.append(el("span", { klasse: "einheit", text: " g" }));

  const teile = [el("p", { klasse: "makro-name", text: makro.titel }), zahl];
  if (hatZiel) {
    teile.push(
      balken(`makro-${makro.feld}`, makro.anteil, {
        ueber,
        name: `${makro.titel}: so viel vom Ziel ist gegessen`,
        ziel: makro.ziel,
        gegessen: makro.gegessen,
        text: makroText(makro),
      })
    );
    // Über dem Ziel steht keine Minuszahl, sondern "... g über dem Ziel".
    if (ueber) {
      const mindestens = makro.unvollstaendig ? "mindestens " : "";
      teile.push(
        el("p", { klasse: "makro-rest" }, el("b", { text: `${mindestens}${makro.betrag} g über dem Ziel` }))
      );
    } else {
      const hoechstens = makro.unvollstaendig ? "höchstens " : "";
      teile.push(el("p", { klasse: "makro-rest", text: `${hoechstens}noch ${makro.betrag} g` }));
    }
  }
  // Fehlt irgendwo ein Wert, zählt er nicht als 0: Die Summe ist dann unvollständig.
  if (makro.unvollstaendig) {
    teile.push(el("p", { klasse: "makro-marke" }, el("span", { klasse: "marke", text: "unvollständig" })));
  }
  return el("div", { klasse: `makro ${makro.feld}` }, ...teile);
}

function makrosZeigen(makros, ziel) {
  $("makros").closest(".tafel").hidden = false;
  const teile = [el("div", { klasse: "drei" }, ...makros.map(makroSpalte))];
  if (makros.every((makro) => makro.stand === "ohne_ziel")) {
    teile.push(
      el("p", {
        klasse: "hinweis",
        text:
          ziel && ziel.tag_ist_vergangen
            ? "Für diesen Tag gab es noch kein Kalorienziel und deshalb auch keine Makro-Ziele."
            : "Die Ziele für Kohlenhydrate, Eiweiß und Fett werden aus deinem Kalorienziel berechnet. " +
              "Leg dafür oben ein Kalorienziel fest.",
      })
    );
  }
  $("makros").replaceChildren(...teile);
}

// ----- Mahlzeiten -----

/**
 * Eine Mahlzeit: oben Name und kcal, daneben das Plus, darunter die Einträge. Antippen von Name oder
 * kcal öffnet die Seite mit allem, was die Mahlzeit enthält. Ist sie leer, gibt es dort nichts anzutippen.
 */
function mahlzeitZeigen(mahlzeit) {
  const name = [mahlzeit.titel];
  // Eine entfernte Mahlzeit steht nur noch an Tagen da, an denen etwas in ihr eingetragen
  // ist. Sie trägt ein Schild, und Neues lässt sich nicht mehr in sie eintragen.
  if (mahlzeit.entfernt) name.push(" ", el("span", { klasse: "marke leise", text: "entfernt" }));

  const kopf = el("header", {});
  const kachel = el("article", { klasse: "tafel mahlzeit", "data-nummer": mahlzeit.id }, kopf);
  if (mahlzeit.eintraege.length === 0) {
    kopf.append(
      el("div", {}, el("h3", {}, ...name), el("p", { klasse: "sub", text: "Noch nichts eingetragen" }))
    );
  } else {
    const kcal = mahlzeit.summe.kcal;
    const knopf = el(
      "button",
      { type: "button", klasse: "mahlzeit-kopf", "aria-haspopup": "dialog", onclick: () => uebersichtOeffnen(mahlzeit) },
      el("span", { klasse: "name" }, ...name),
      el("span", { klasse: "sub" }, kcal.unvollstaendig ? "mind. " : "", el("b", { text: kcal.text }), " kcal")
    );
    kopf.append(el("h3", {}, knopf));
    kachel.append(el("ul", { klasse: "zeilen" }, ...mahlzeit.eintraege.map(eintragZeile)));
  }
  if (!mahlzeit.entfernt) {
    // Das Plus ist der Weg, ein Lebensmittel einzutragen: gleich in diese Mahlzeit.
    kopf.append(
      el(
        "button",
        {
          type: "button",
          klasse: "rund plus",
          "aria-label": `Lebensmittel zu ${mahlzeit.titel} hinzufügen`,
          onclick: () => hinzufuegenOeffnen(mahlzeit),
        },
        zeichen("plus", 22, 2.8)
      )
    );
  }
  return kachel;
}

/**
 * Ein Eintrag: Name, Menge und kcal. Antippen öffnet die Fläche, in der sich die Menge ändern lässt. Hinter der
 * Zeile liegt "Entfernen". Es kommt zum Vorschein, wenn man sie nach links wischt.
 */
function eintragZeile(eintrag) {
  const knopf = el(
    "button",
    { type: "button", klasse: "zeilenkopf eintrag", "aria-haspopup": "dialog", onclick: () => mengeOeffnen(eintrag) },
    el("span", { klasse: "name", text: eintrag.name }),
    el("span", { klasse: "menge", text: `${eintrag.menge} ${eintrag.einheit}` }),
    kcalFeld(eintrag.werte.kcal === null ? "?" : eintrag.werte.kcal)
  );
  const weg = el(
    "button",
    {
      type: "button",
      klasse: "wisch-weg",
      tabindex: "-1",
      "aria-label": `${eintrag.name} entfernen`,
      onclick: () => sicher(eintragEntfernen)(eintrag, zeile),
    },
    el("span", { text: "Entfernen" })
  );
  const zeile = el("li", { klasse: "zeile" }, el("div", { klasse: "wisch" }, knopf, weg));
  return zeile;
}

// ----- Einen Eintrag entfernen: die Zeile nach links wischen -----
//
// Kurz gewischt bleibt die Zeile offen, und man tippt auf "Entfernen". Weit gewischt wird der Eintrag beim Loslassen
// gleich entfernt. Scrollen geht immer vor: Erst wenn der Finger klar zur Seite geht, beginnt das Wischen. War es
// einmal keines, wird auch keines mehr daraus, bis der Finger wieder oben ist.

const WISCHEN_AB = 10; // Nach so vielen Pixeln steht fest, ob der Finger wischt oder scrollt.
const WISCHEN_WEIT = 0.6; // Weiter als dieser Teil der Zeile: Loslassen entfernt den Eintrag.
const WISCHEN_SCHNELL = 0.3; // Ein schneller Wisch öffnet oder schließt sie auch auf kurzem Weg (Pixel je Millisekunde).
const ROLLT_NOCH_MS = 150; // So kurz nach dem Scrollen hält ein Finger nur die rollende Seite an.

let aufgesetzt = null; // wo der Finger eine Zeile zuletzt berührt hat: { x, y }
let wisch = null; // solange daraus ein Wisch werden kann: { zeile, x, y, warOffen, laeuft, beginn, weg, spur }
let offeneZeile = null; // höchstens eine
let zuletztGescrollt = 0;
let antippenGilt = true; // Hat sich der Finger auf einer Zeile bewegt, zählt das Loslassen nicht als Antippen.
let antippenUhr = null;
let seiteSteht = false; // Gibt es nichts zu scrollen, bleibt die Seite unter dem Finger stehen.

/**
 * Passt alles auf den Bildschirm, gibt es nichts zu scrollen. Das iPhone ließe die Seite dann trotzdem über ihren Rand
 * ziehen und zurückfedern, und das wirkt unruhig. Mit offener Tastatur oder vergrößert muss sie sich aber verschieben
 * lassen, sonst käme man nicht an alles heran.
 */
function nichtsZuScrollen() {
  const wurzel = document.documentElement;
  const sicht = window.visualViewport;
  if (wurzel.classList.contains("tastatur") || (sicht && sicht.scale > 1.01)) return false;
  return wurzel.scrollHeight <= wurzel.clientHeight + 1;
}

/** Verschiebt eine Zeile, um Pixel (nach links als negative Zahl) oder als Text wie "-100%". Bei 0 ist sie zu. */
function zeileSchieben(zeile, weg) {
  zeile.style.setProperty("--weg", typeof weg === "number" ? `${weg}px` : weg);
  zeile.classList.toggle("auf", weg !== 0);
}

/** So weit ist eine offene Zeile verschoben. */
const wegOffen = (zeile) => -zeile.querySelector(".wisch-weg span").offsetWidth;

function zeileSchliessen() {
  if (offeneZeile) zeileSchieben(offeneZeile, 0);
  offeneZeile = null;
}

/** Aus dem Wisch wird nichts: Es wird gescrollt, ein zweiter Finger kam dazu, oder ein Anruf kommt dazwischen. */
function wischAbbrechen() {
  if (wisch && wisch.laeuft) {
    wisch.zeile.classList.remove("folgt", "weit");
    zeileSchieben(wisch.zeile, 0);
  }
  zeileSchliessen();
  wisch = null;
}

/**
 * Die Zeile, auf der ein Finger liegt: unter "Tag" ein Eintrag einer Mahlzeit, auf der Seite "Gewicht" ein Eintrag
 * der Liste. Rechts zählt auch der Rand daneben dazu: Ganz außen am Bildschirm beginnt das Wischen besonders oft.
 */
function zeileBei(x, y) {
  const unter = document.elementFromPoint(x, y);
  const bereich = unter && unter.closest("#dialog-gewicht") ? $("gw-eintraege") : $("mahlzeiten");
  const rechts = bereich.getBoundingClientRect().right - 24;
  const stelle = document.elementFromPoint(Math.min(x, rechts), y);
  return stelle && stelle.closest(".wisch");
}

function wischBeginnen(ereignis) {
  clearTimeout(antippenUhr);
  antippenGilt = true;
  aufgesetzt = null;
  const [finger, zweiter] = ereignis.touches;
  seiteSteht = !oberstesFenster() && nichtsZuScrollen(); // In einem Fenster scrollt dessen Inhalt, nicht die Seite.
  if (zweiter) {
    wischAbbrechen();
    return;
  }
  const zeile = zeileBei(finger.clientX, finger.clientY);
  if (offeneZeile && offeneZeile !== zeile) {
    // Woanders hin getippt schließt die offene Zeile, sonst nichts. Nur die Leiste und "Rückgängig" gehen weiter.
    zeileSchliessen();
    antippenGilt = Boolean(ereignis.target.closest(".leiste, .meldung"));
  }
  if (!zeile) return;
  aufgesetzt = { x: finger.clientX, y: finger.clientY };
  if (performance.now() - zuletztGescrollt < ROLLT_NOCH_MS) return;
  wisch = { zeile, ...aufgesetzt, warOffen: zeile === offeneZeile, laeuft: false, spur: [] };
}

function wischBewegen(ereignis) {
  // Gibt es nichts zu scrollen, bleibt die Seite stehen, statt sich über ihren Rand ziehen zu lassen. Mit zwei Fingern
  // wird vergrößert, das bleibt möglich.
  if (seiteSteht && ereignis.cancelable && ereignis.touches.length === 1) ereignis.preventDefault();
  if (!wisch) return;
  if (!ereignis.cancelable) {
    wischAbbrechen(); // Der Browser scrollt schon.
    return;
  }
  const [finger] = ereignis.touches;
  const { zeile } = wisch;
  const quer = finger.clientX - wisch.x;
  const hoch = Math.abs(finger.clientY - wisch.y);
  if (!wisch.laeuft) {
    if (Math.max(Math.abs(quer), hoch) < WISCHEN_AB) return; // noch nicht zu erkennen
    // Klar waagerecht heißt: mindestens doppelt so weit zur Seite wie nach oben oder unten.
    if (Math.abs(quer) < 2 * hoch || (quer > 0 && !wisch.warOffen)) {
      wischAbbrechen();
      return;
    }
    wisch.laeuft = true;
    // Der Weg bis hierher zählt nicht mit. So springt die Zeile am Anfang nicht.
    wisch.beginn = (wisch.warOffen ? wegOffen(zeile) : 0) + (quer > 0 ? -WISCHEN_AB : WISCHEN_AB);
    zeile.classList.add("folgt");
    const stelle = document.querySelector(".angetippt");
    if (stelle) stelle.classList.remove("angetippt");
  } else if (hoch > Math.abs(quer)) {
    wischAbbrechen(); // Der Finger geht doch eher nach oben oder unten.
    return;
  }
  ereignis.preventDefault(); // sonst würde die Seite dabei scrollen
  wisch.weg = Math.min(0, Math.max(-zeile.offsetWidth, wisch.beginn + quer));
  wisch.spur = [...wisch.spur.slice(-7), { zeit: ereignis.timeStamp, ort: finger.clientX }];
  zeileSchieben(zeile, wisch.weg);
  zeile.classList.toggle("weit", -wisch.weg > zeile.offsetWidth * WISCHEN_WEIT);
}

function wischBeenden(ereignis) {
  const [finger] = ereignis.changedTouches;
  if (aufgesetzt && Math.hypot(finger.clientX - aufgesetzt.x, finger.clientY - aufgesetzt.y) >= WISCHEN_AB) antippenGilt = false;
  if (wisch && wisch.laeuft) {
    const { zeile, weg, spur } = wisch;
    const tempo = schwung(spur, ereignis.timeStamp);
    const weit = zeile.classList.contains("weit") && tempo < WISCHEN_SCHNELL;
    const auf = tempo < -WISCHEN_SCHNELL || (tempo < WISCHEN_SCHNELL && weg < wegOffen(zeile) / 2);
    zeile.classList.remove("folgt");
    if (weit) {
      zeile.querySelector(".wisch-weg").click();
    } else {
      zeile.classList.remove("weit");
      zeileSchieben(zeile, auf ? wegOffen(zeile) : 0);
      offeneZeile = auf ? zeile : null;
    }
  } else if (wisch && wisch.warOffen && !ereignis.target.closest(".wisch-weg")) {
    zeileSchliessen(); // auf die offene Zeile selbst getippt
    antippenGilt = false;
  }
  wisch = null;
  // Das Antippen meldet der Browser gleich nach dem Loslassen. Danach zählt es wieder.
  if (!antippenGilt) {
    antippenUhr = setTimeout(() => {
      antippenGilt = true;
    }, 400);
  }
}

const OHNE_BEWEGUNG = window.matchMedia("(prefers-reduced-motion: reduce)");

/**
 * Nimmt den Eintrag ohne Rückfrage aus der Mahlzeit. Dafür lässt er sich gleich danach zurückholen. Die Zeile gleitet
 * hinaus, dann schließt sich die Lücke.
 */
async function eintragEntfernen(eintrag, zeile) {
  const { datum } = zustand;
  const kachel = zeile.closest(".mahlzeit");
  const hoehe = kachel.offsetHeight;
  const platz = [...zeile.parentElement.children].indexOf(zeile);
  const zurueckholen = () => {
    zeile.inert = false;
    zeile.firstElementChild.classList.remove("weit");
    zeileSchieben(zeile.firstElementChild, 0);
  };
  zeile.inert = true; // Ein zweites Antippen zählt nicht mehr.
  offeneZeile = null;
  zeileSchieben(zeile.firstElementChild, "-100%");
  let antwort;
  try {
    const hinaus = new Promise((weiter) => setTimeout(weiter, OHNE_BEWEGUNG.matches ? 0 : GLEITEN_MS));
    [antwort] = await Promise.all([api("DELETE", `/api/eintraege/${eintrag.id}`), hinaus]);
  } catch (fehler) {
    zurueckholen();
    throw fehler;
  }
  if (!antwort.ok) {
    zurueckholen();
    zeigeMeldung(antwort.inhalt.fehler || "Das hat nicht geklappt.", true);
    return;
  }
  await tagLaden();
  if (zustand.datum !== datum) return; // inzwischen weitergeblättert
  const jetzt = $("mahlzeiten").querySelector(`[data-nummer="${kachel.dataset.nummer}"]`);
  if (jetzt && !zeile.isConnected) lueckeSchliessen(zeile, platz, jetzt, hoehe - jetzt.offsetHeight);
  rueckgaengigAnbieten(`${eintrag.name} entfernt.`, "/api/eintraege/zuruecklegen", { eintrag: antwort.inhalt.eintrag });
}

/** Legt die entfernte Zeile noch einmal an ihren Platz und lässt sie dort von `hoehe` Pixeln auf 0 schrumpfen. */
function lueckeSchliessen(zeile, platz, kachel, hoehe) {
  if (OHNE_BEWEGUNG.matches || hoehe <= 0) return;
  // War es der letzte Eintrag, hat die Mahlzeit keine Liste mehr. Für diesen Augenblick bekommt sie eine.
  const liste = kachel.querySelector(".zeilen") || kachel.appendChild(el("ul"));
  zeile.classList.add("luecke");
  liste.insertBefore(zeile, liste.children[platz] || null);
  const ablauf = zeile.animate([{ height: `${hoehe}px` }, { height: "0px" }], { duration: GLEITEN_MS, easing: "ease-out" });
  ablauf.onfinish = () => (liste.className ? zeile : liste).remove();
}

// ----- Seite: was die ganze Mahlzeit enthält (nur zum Ansehen) -----

const UEBERSICHT = ["kohlenhydrate", "eiweiss", "fett", "zucker", "ballaststoffe"]; // in dieser Reihenfolge
const RING_RADIUS = 54; // wie der graue Kreis in index.html, auf einem Bild von 120 mal 120
const RING_LUECKE = 0.01; // so viel vom ganzen Kreis bleibt zwischen zwei Stücken frei

/** Ein Stück des Rings als Weg für das Bild. von, bis: 0 ist ganz oben, 0,25 rechts, 1 wieder oben. */
function ringStueck(von, bis) {
  const ort = (stelle) => {
    const winkel = 2 * Math.PI * stelle;
    return `${60 + RING_RADIUS * Math.sin(winkel)} ${60 - RING_RADIUS * Math.cos(winkel)}`;
  };
  // Zwei Bögen hintereinander: So geht auch der ganze Kreis.
  const bogen = (stelle) => `A${RING_RADIUS} ${RING_RADIUS} 0 0 1 ${ort(stelle)}`;
  return `M${ort(von)}${bogen((von + bis) / 2)}${bogen(bis)}`;
}

/** Der Ring und die Prozentwerte daneben. anteile: Prozent je Makro oder null, wenn es nichts zu verteilen gibt. */
function verteilungZeigen(anteile) {
  $("ue-ring-leer").toggleAttribute("hidden", anteile !== null);
  $("ue-verteilung").classList.toggle("leerer-ring", anteile === null);
  const stuecke = MAKRO_FELDER.filter((feld) => anteile && anteile[feld] > 0).length;
  const luecke = stuecke > 1 ? RING_LUECKE : 0; // Ein einziges Makro ist ein geschlossener Kreis.
  let von = luecke / 2;
  for (const feld of MAKRO_FELDER) {
    const prozent = anteile ? anteile[feld] : 0;
    const bis = von + (prozent / 100) * (1 - stuecke * luecke);
    $(`ue-ring-${feld}`).setAttribute("d", prozent > 0 ? ringStueck(von, bis) : "");
    if (prozent > 0) von = bis + luecke;
    $(`ue-anteil-${feld}`).textContent = anteile ? `${prozent} %` : "–";
  }
}

function uebersichtOeffnen({ titel, summe, eintraege, kcal_anteile: anteile }) {
  $("ue-titel").textContent = titel;
  $("ue-kcal").textContent = summe.kcal.text;
  $("ue-kcal").classList.toggle("lang", summe.kcal.text.length > 4);
  verteilungZeigen(anteile);
  $("ue-summen").replaceChildren(
    ...UEBERSICHT.map((feld) => {
      // Bei welchem Lebensmittel etwas fehlt, steht dabei, nur nicht bei Ballaststoffen: Viele nennen sie nicht.
      const ohne = feld === OHNE_SCHILD ? [] : eintraege.filter((eintrag) => eintrag.werte[feld] === null);
      return el(
        "div",
        {},
        el("dt", { text: WERTE.find((spalte) => spalte.feld === feld).titel }),
        el("dd", {}, summenText(summe[feld], "g")),
        ohne.length > 0 && el("dd", { klasse: "ohne-angabe", text: ohneAngabe(ohne) })
      );
    })
  );
  fensterOeffnen($("dialog-uebersicht"));
}

function mengenfeldBeschriften(vorsilbe, basis, einheit) {
  const titel = {
    stueck: "Anzahl (auch halbe Stücke, z. B. 0,5)",
    "100ml": "Menge in Milliliter",
  };
  $(`${vorsilbe}-menge-titel`).textContent = titel[basis] || "Menge in Gramm";
  $(`${vorsilbe}-einheit`).textContent = einheit;
}

// ----- Lebensmittel zu einer Mahlzeit hinzufügen -----

let hzMahlzeit = null; // die Mahlzeit, deren Plus angetippt wurde
let hzLebensmittel = null;
let hzTreffer = [];
let hzUhr = null;
let hzDatum = null; // zu diesem Tag gehört der Eintrag, auch wenn inzwischen ein neuer Tag begonnen hat
let hzGeoeffnetAm = null;

/** Hat seit dem Öffnen des Fensters ein neuer Tag begonnen, steht dabei, für welchen Tag der Eintrag ist. */
function hzTagZeigen() {
  const neuerTag = hzGeoeffnetAm !== heute();
  $("hz-tag").textContent = neuerTag ? `Dieser Eintrag gehört zu ${datumLang(hzDatum)}.` : "";
  $("hz-tag").hidden = !neuerTag;
}

/** Öffnet das Fenster über das Plus einer Mahlzeit. In diese Mahlzeit kommt, was hier gewählt wird. */
function hinzufuegenOeffnen(mahlzeit) {
  const formular = $("hz-formular");
  hzMahlzeit = mahlzeit;
  $("hz-titel").textContent = mahlzeit.titel;
  hzDatum = zustand.datum;
  hzGeoeffnetAm = heute();
  hzTagZeigen();
  $("hz-suche").value = "";
  hzTrefferLeeren("");
  fehlerLeeren(formular);
  fensterOeffnen($("dialog-hinzufuegen"));
  hzSchritt(null);
  sicher(hzSuchen)();
}

/**
 * Zeigt den Teil, der dran ist. Am Handy bleibt die Liste stehen, und die Menge liegt als Fläche darüber.
 * Am Rechner steht die Menge an der Stelle der Suche.
 */
function hzTeileZeigen() {
  const gewaehlt = Boolean(hzLebensmittel);
  const darueber = gewaehlt && AM_HANDY.matches;
  $("hz-schritt-suche").hidden = gewaehlt && !darueber;
  $("hz-schritt-menge").hidden = !gewaehlt;
  $("hz-speichern").hidden = !gewaehlt;
  $("hz-kopf").inert = darueber;
  $("hz-inhalt").inert = darueber;
}

AM_HANDY.addEventListener("change", hzTeileZeigen); // zum Beispiel, wenn ein Tablet gedreht wird

/** Erst wird ein Lebensmittel gewählt, dann die Menge eingegeben. */
function hzSchritt(lebensmittel) {
  hzLebensmittel = lebensmittel;
  if (lebensmittel) eingabeAngefangen = true;
  hzTeileZeigen();
  fehlerLeeren($("hz-formular"));
  if (lebensmittel) {
    $("hz-name").textContent = lebensmittel.name;
    $("hz-basis").textContent = `(${lebensmittel.basis_text})`;
    mengenfeldBeschriften("hz", lebensmittel.basis, lebensmittel.einheit);
    $("hz-menge").value = "";
    tastaturErwarten();
    insFeld($("hz-menge"));
  } else if (!MIT_FINGER) {
    insFeld($("hz-suche"));
  }
}

async function hzSuchen() {
  const suche = $("hz-suche").value;
  let antwort;
  try {
    antwort = await api("GET", `/api/lebensmittel?suche=${encodeURIComponent(suche)}`);
  } catch (fehler) {
    hzTrefferLeeren(suche);
    throw fehler;
  }
  if ($("hz-suche").value !== suche) return; // inzwischen weitergetippt
  if (!antwort.ok) {
    hzTrefferLeeren(suche);
    fehlerZeigen($("hz-formular"), antwort.inhalt);
    return;
  }
  if (!hzLebensmittel) fehlerLeeren($("hz-formular"));
  hzTreffer = antwort.inhalt.lebensmittel || [];
  $("hz-basis-hinweis").hidden = hzTreffer.length === 0;
  const name = suche.trim();
  if (hzTreffer.length > 0) {
    $("hz-treffer").replaceChildren(
      ...hzTreffer.map((lebensmittel) =>
        el("button", { type: "button", klasse: "treffer", onclick: () => hzSchritt(lebensmittel) }, ...listenZeile(lebensmittel))
      )
    );
  } else if (name) {
    // Was gesucht wurde, lässt sich gleich anlegen. Der Name steht dann schon da.
    const anlegen = () => lebensmittelFenster(null, true, name);
    $("hz-treffer").replaceChildren(
      el("p", { klasse: "leer", text: "Nichts gefunden" }),
      el("button", { type: "button", klasse: "treffer neu-anlegen", text: `‚${name}‘ neu anlegen`, onclick: anlegen })
    );
  } else {
    $("hz-treffer").replaceChildren(
      el("p", { klasse: "leer", text: "Du hast noch keine Lebensmittel angelegt. Leg dein erstes gleich hier an." })
    );
  }
}

/** Schlägt die Suche fehl, bleiben keine Treffer einer früheren Suche stehen. */
function hzTrefferLeeren(suche) {
  if ($("hz-suche").value !== suche) return;
  hzTreffer = [];
  $("hz-basis-hinweis").hidden = true;
  $("hz-treffer").replaceChildren();
}

$("hz-suche").addEventListener("input", () => {
  clearTimeout(hzUhr);
  hzUhr = setTimeout(sicher(hzSuchen), 150);
});

$("hz-anderes").addEventListener("click", () => hzSchritt(null));

// Fehlt das Lebensmittel noch, wird es von hier aus angelegt. Die Seite dafür liegt
// dann über dieser. Nach dem Speichern geht es hier mit der Menge weiter.
$("hz-neu").addEventListener("click", () => lebensmittelFenster(null, true));

/**
 * Das eben angelegte Lebensmittel ist gleich gewählt: Es fehlt nur noch die Menge. Erst wenn es da ist,
 * geht die Seite zum Anlegen zu. So wechselt der Cursor ohne Pause, und die Tastatur bleibt offen.
 */
async function hzNeuesLebensmittel(nummer) {
  $("hz-suche").value = "";
  const antwort = await api("GET", "/api/lebensmittel?suche=");
  const liste = antwort.ok ? antwort.inhalt.lebensmittel || [] : [];
  const neues = liste.find((lebensmittel) => lebensmittel.id === nummer);
  $("dialog-lebensmittel").close(); // dabei wird auch das Foto verworfen
  if (neues) hzSchritt(neues);
  await hzSuchen(); // die Liste dahinter kennt das neue jetzt auch
}

beimAbsenden($("hz-formular"), async () => {
  if (!hzLebensmittel) {
    // Eingabetaste im Suchfeld: Gibt es genau einen Treffer, wird er gewählt.
    if (hzTreffer.length === 1) hzSchritt(hzTreffer[0]);
    return;
  }
  const antwort = await api("POST", `/api/tag/${hzDatum}/eintraege`, {
    mahlzeit: hzMahlzeit.id,
    lebensmittel_id: hzLebensmittel.id,
    menge: $("hz-menge").value,
  });
  if (!antwort.ok) {
    fehlerZeigen($("hz-formular"), antwort.inhalt);
    return;
  }
  $("dialog-hinzufuegen").close();
  zeigeMeldung(`${hzLebensmittel.name} hinzugefügt.`);
  await tagLaden();
});

// ----- Fläche: Menge eines Eintrags ändern -----

let mgEintrag = null;
let mgAnfrage = 0; // laufende Nummer: Nur die neueste Anfrage darf die Kalorien ändern.

function mengeOeffnen(eintrag) {
  mgEintrag = eintrag;
  $("mg-titel").textContent = eintrag.name;
  mengenfeldBeschriften("mg", eintrag.basis, eintrag.einheit);
  fehlerLeeren($("mg-formular"));
  $("mg-menge").value = eintrag.menge;
  mgAnfrage += 1; // Was noch zum vorigen Eintrag unterwegs ist, zählt nicht mehr.
  $("mg-kcal").textContent = eintrag.werte.kcal;
  tastaturErwarten();
  fensterOeffnen($("dialog-menge"));
  insFeld($("mg-menge")); // bei der Menge geht die Tastatur sofort auf
}

/** Bei jedem Tippen: die Kalorien für diese Menge. Ohne brauchbare Zahl steht dort ein Strich. */
async function mengeAnsehen() {
  const nummer = ++mgAnfrage;
  const antwort = await api("POST", `/api/eintraege/${mgEintrag.id}/kcal`, { menge: $("mg-menge").value });
  if (nummer === mgAnfrage) textSetzen($("mg-kcal"), antwort.ok ? antwort.inhalt.kcal : "–");
}

beimAbsenden($("mg-formular"), async () => {
  const antwort = await api("PUT", `/api/eintraege/${mgEintrag.id}`, { menge: $("mg-menge").value });
  if (!antwort.ok) {
    fehlerZeigen($("mg-formular"), antwort.inhalt);
    return;
  }
  $("dialog-menge").close();
  zeigeMeldung("Menge geändert.");
  await tagLaden();
});

/**
 * Sagt kurz, was geschehen ist, mit dem Knopf "Rückgängig". Er schickt `daten` an `adresse`. `danach` zeigt den
 * neuen Stand: sonst den Tag, beim Gewicht die Seite "Gewicht".
 */
function rueckgaengigAnbieten(text, adresse, daten, danach = tagLaden) {
  const zuruecknehmen = async () => {
    const antwort = await api("POST", adresse, daten);
    if (antwort.ok) zeigeMeldung("Rückgängig gemacht.");
    else zeigeMeldung(antwort.inhalt.fehler || "Das hat nicht geklappt.", true);
    await danach();
  };
  zeigeMeldung(text, false, { text: "Rückgängig", tun: sicher(zuruecknehmen) });
}

// ----- Das kleine Menü zu den drei Punkten: "Tag kopieren" und "Mahlzeiten bearbeiten" -----

/** Öffnet das Menü gleich unter den Punkten. Weit unten auf dem Bildschirm steht es darüber. */
function menueOeffnen() {
  const menue = $("dialog-menue");
  const punkte = $("mahlzeiten-menue").getBoundingClientRect();
  const { clientWidth: breite, clientHeight: hoehe } = document.documentElement;
  const darueber = punkte.bottom > hoehe - 220; // darunter wäre nicht genug Platz bis zur Leiste
  menue.classList.toggle("darueber", darueber);
  menue.style.top = `${window.scrollY + (darueber ? punkte.top - 4 : punkte.bottom + 4)}px`;
  menue.style.right = `${breite - $("mahlzeiten").getBoundingClientRect().right}px`;
  menue.showModal();
  $("mahlzeiten-menue").setAttribute("aria-expanded", "true");
}

// ----- Von gestern übernehmen -----

const eintraegeText = (anzahl) => (anzahl === 1 ? "1 Eintrag" : `${anzahl} Einträge`);

/**
 * Holt den Tag davor, wenn es von dort etwas zu übernehmen gibt: Dort ist etwas eingetragen und am
 * angezeigten Tag noch nichts. Sonst ist das Ergebnis null.
 */
async function vortagHolen(tag) {
  if (tag.anzahl_eintraege > 0) return null;
  const antwort = await api("GET", `/api/tag/${verschieben(tag.datum, -1)}`);
  return antwort.ok && antwort.inhalt.anzahl_eintraege > 0 ? antwort.inhalt : null;
}

/** Kopiert alles vom Tag davor auf den angezeigten, noch leeren Tag. */
async function gesternUebernehmen() {
  const quelle = vortagStand;
  const ziel = zustand.datum;
  const antwort = await api("POST", `/api/tag/${quelle.datum}/kopieren`, { ziel });
  if (antwort.status === 409 && antwort.inhalt.entfernte_mahlzeiten) {
    // Eine Mahlzeit von gestern gibt es nicht mehr. Wohin ihre Einträge sollen, fragt "Tag kopieren".
    kopierenOeffnen(quelle);
    return;
  }
  await tagLaden();
  if (antwort.ok) uebernommenMelden(ziel);
  else zeigeMeldung(antwort.inhalt.fehler || "Das hat nicht geklappt.", true);
}

/** Nach dem Übernehmen: sagt, wie viele Einträge es waren, und bietet "Rückgängig" an. */
function uebernommenMelden(datum) {
  if (!tagStand || tagStand.datum !== datum) return; // inzwischen weitergeblättert
  // Übernommen wird nur auf einen leeren Tag. Was jetzt dort steht, ist also genau das Übernommene.
  const nummern = tagStand.mahlzeiten.flatMap((mahlzeit) => mahlzeit.eintraege.map((eintrag) => eintrag.id));
  rueckgaengigAnbieten(`${eintraegeText(nummern.length)} übernommen.`, "/api/eintraege/entfernen", { nummern });
}

// ----- Tag kopieren -----

let kpTag = null; // der Tag, der kopiert wird

/** Kopiert wird der angezeigte Tag oder, wenn beim Übernehmen eine Frage offen ist, der Tag davor. */
function kopierenOeffnen(tag = tagStand) {
  kpTag = tag;
  $("kp-text").textContent = `Alle Einträge von ${datumLang(tag.datum)} werden kopiert.`;
  $("kp-ziel").value = verschieben(tag.datum, 1);
  fehlerLeeren($("kp-formular"));
  $("kp-wohin").replaceChildren(); // keine Antworten von einem anderen Tag stehen lassen
  wohinFragen();
  fensterOeffnen($("dialog-kopieren"), $("kp-ziel"));
}

/**
 * Stehen an diesem Tag Einträge in einer Mahlzeit, die inzwischen entfernt wurde, fragt das
 * Fenster für jede davon, in welche Mahlzeit ihre Einträge beim Kopieren kommen sollen.
 * Was schon gewählt ist, bleibt gewählt.
 */
function wohinFragen() {
  const formular = $("kp-formular");
  const ziele = meineMahlzeiten();
  const entfernte = kpTag.mahlzeiten.filter((mahlzeit) => mahlzeit.entfernt);
  const teile = entfernte.map((mahlzeit) => {
    const anzahl = mahlzeit.eintraege.length;
    const name = `wohin-${mahlzeit.id}`;
    return el(
      "fieldset",
      { klasse: "auswahl", "data-entfernte": String(mahlzeit.id) },
      el("legend", {
        text:
          `„${mahlzeit.titel}“ gibt es nicht mehr. In welche Mahlzeit ` +
          `${anzahl === 1 ? "soll der Eintrag" : `sollen die ${anzahl} Einträge`} daraus?`,
      }),
      el("div", { klasse: "pillen" }, ...mahlzeitenPillen(name, ziele, gewaehlteMahlzeit(formular, name))),
      el("p", { klasse: "fehler", "data-fehler": name, hidden: true })
    );
  });
  $("kp-wohin").replaceChildren(...teile);
}

beimAbsenden($("kp-formular"), async () => {
  const formular = $("kp-formular");
  const quelle = kpTag.datum;
  const ziel = $("kp-ziel").value;
  // Für jede entfernte Mahlzeit: in welche Mahlzeit ihre Einträge kommen sollen.
  const wohin = {};
  for (const frage of $("kp-wohin").children) {
    const nummer = frage.dataset.entfernte;
    const gewaehlt = gewaehlteMahlzeit(formular, `wohin-${nummer}`);
    if (gewaehlt !== null) wohin[nummer] = gewaehlt;
  }
  let antwort = await api("POST", `/api/tag/${quelle}/kopieren`, { ziel, wohin });

  if (antwort.status === 409 && antwort.inhalt.entfernte_mahlzeiten) {
    // Es fehlt noch eine Antwort, wohin die Einträge aus einer entfernten Mahlzeit sollen.
    // Nichts wurde kopiert. Die Fragen werden auf den neuesten Stand gebracht und markiert.
    await tagLaden(true);
    kpTag = [tagStand, vortagStand].find((tag) => tag && tag.datum === quelle) || kpTag;
    wohinFragen();
    const felder = {};
    for (const mahlzeit of antwort.inhalt.entfernte_mahlzeiten) {
      felder[`wohin-${mahlzeit.id}`] = "Bitte eine Mahlzeit wählen.";
    }
    fehlerZeigen(formular, { felder, fehler: antwort.inhalt.fehler });
    return;
  }

  if (antwort.status === 409) {
    // Am Zieltag steht schon etwas: erst nachfragen, dann ersetzen.
    $("dialog-kopieren").close();
    const anzahl = antwort.inhalt.ziel_hat_eintraege;
    const ja = await fragen(
      "Vorhandene Einträge ersetzen?",
      `Am ${datumLang(ziel)} ${anzahl === 1 ? "ist schon 1 Eintrag" : `sind schon ${anzahl} Einträge`} ` +
        `eingetragen. Beim Kopieren ${anzahl === 1 ? "wird er" : "werden sie"} gelöscht und durch die Kopie ersetzt.`,
      "Ersetzen"
    );
    if (!ja) return;
    antwort = await api("POST", `/api/tag/${quelle}/kopieren`, { ziel, wohin, ersetzen: true });
    if (!antwort.ok) {
      zeigeMeldung(antwort.inhalt.fehler || "Das Kopieren hat nicht geklappt.", true);
      return;
    }
  } else if (!antwort.ok) {
    fehlerZeigen($("kp-formular"), antwort.inhalt);
    return;
  } else {
    $("dialog-kopieren").close();
    if (quelle !== zustand.datum && ziel === zustand.datum) {
      // Das war "Von gestern übernehmen" mit einer Frage dazwischen. Der Tag war leer und bleibt zu sehen.
      await tagLaden();
      uebernommenMelden(ziel);
      return;
    }
  }

  zeigeMeldung(`${eintraegeText(antwort.inhalt.kopiert)} kopiert auf ${datumLang(ziel)}.`);
  geheZu("tag", ziel);
});

// ----- Die eigenen Mahlzeiten bearbeiten: umbenennen, hinzufügen, entfernen, Reihenfolge -----

let mzListe = []; // die Mahlzeiten, wie sie gerade im Fenster stehen
let mzLaeuft = false; // solange eine Änderung gespeichert wird, nimmt das Fenster keine zweite an

/** Füllt die Seite mit der Liste der eigenen Mahlzeiten. Ergebnis: ob das geklappt hat. */
function mahlzeitenFuellen() {
  mzLaeuft = false;
  fehlerLeeren($("mz-formular"));
  mzMelden("");
  return mahlzeitenHolen();
}

/** Öffnet sie aus dem Bereich "Tag". In den Einstellungen öffnet unterseiteOeffnen dieselbe Seite. */
async function mahlzeitenOeffnen() {
  if (await mahlzeitenFuellen()) fensterOeffnen($("dialog-mahlzeiten"));
}

/** Holt die Liste und zeigt sie im Fenster. Ergebnis: ob das geklappt hat. */
async function mahlzeitenHolen() {
  const antwort = await api("GET", "/api/mahlzeiten");
  if (!antwort.ok) {
    const text = antwort.inhalt.fehler || "Die Mahlzeiten konnten nicht geladen werden.";
    if ($("dialog-mahlzeiten").open) fehlerZeigen($("mz-formular"), { fehler: text });
    else zeigeMeldung(text, true);
    return false;
  }
  mzListe = antwort.inhalt.mahlzeiten || [];
  mahlzeitenZeigen();
  return true;
}

/** Nach jeder Änderung: die Liste im Fenster und die Seite dahinter auf den neuen Stand bringen. */
async function nachMahlzeitenAenderung() {
  await mahlzeitenHolen();
  await tagLaden(true);
  await staendeLaden(); // die Anzahl in den Einstellungen
}

/** Schreibt unter die Liste, was zuletzt geschehen ist. `nurVorlesen`: Zu sehen ist es nicht, nur zu hören. */
function mzMelden(text, nurVorlesen = false) {
  $("mz-stand").textContent = text;
  $("mz-stand").classList.toggle("nur-vorlesen", nurVorlesen);
}

function mzZeile(nummer) {
  return $("mz-liste").querySelector(`[data-mahlzeit="${nummer}"]`);
}

/** Je Mahlzeit eine Zeile: links der Name, rechts der Griff. Bei nur einer gibt es nichts zu ziehen. */
function mahlzeitenZeigen() {
  $("mz-liste").replaceChildren(
    ...mzListe.map((mahlzeit, stelle) =>
      el(
        "li",
        { klasse: `mz-zeile${stelle === 0 ? " oberste" : ""}`, "data-mahlzeit": String(mahlzeit.id) },
        el("button", { type: "button", klasse: "mz-name", text: mahlzeit.name, onclick: () => nameOeffnen(mahlzeit) }),
        mzListe.length > 1 &&
          el(
            "button",
            { type: "button", klasse: "mz-griff", "aria-label": `„${mahlzeit.name}“ verschieben` },
            zeichen("griff", 22, 1.8)
          )
      )
    )
  );
}

const MZ_RASTEN_MS = 170; // so lange dauert das Einrasten nach dem Loslassen, siehe .mz-zeile in stil.css
const MZ_RAND = 64; // so nah am oberen oder unteren Rand rollt eine lange Liste weiter

/**
 * Ziehen am Griff: Die Zeile folgt dem Finger. Schiebt sie sich über die Mitte einer anderen, macht diese
 * Platz. Beim Loslassen rastet sie ein, und die neue Reihenfolge ist gespeichert.
 */
function mahlzeitZiehen(ereignis) {
  const griff = ereignis.target.closest(".mz-griff");
  if (!griff || !ereignis.isPrimary || ereignis.button !== 0 || mzLaeuft) return;
  mzLaeuft = true;
  mzMelden("");
  fehlerLeeren($("mz-formular"));

  const liste = $("mz-liste");
  const inhalt = liste.closest(".fensterinhalt");
  const zeilen = [...liste.children];
  const zeile = griff.closest(".mz-zeile");
  const von = zeilen.indexOf(zeile);
  // Wo jede Zeile steht und wie hoch sie ist. Lange Namen brechen um, darum sind nicht alle gleich hoch.
  const oben = zeilen.map((eine) => eine.offsetTop);
  const hoch = zeilen.map((eine) => eine.offsetHeight);
  const letzte = zeilen.length - 1;
  // Weiter als bis zum Anfang und zum Ende der Liste geht es nicht.
  const hoechstens = [oben[0] - oben[von], oben[letzte] + hoch[letzte] - hoch[von] - oben[von]];
  const anfang = ereignis.clientY + inhalt.scrollTop;
  let finger = ereignis.clientY;
  let nach = von;
  let bild = 0;
  const ENDE = ["pointerup", "pointercancel"]; // losgelassen oder vom iPhone unterbrochen

  const folgen = () => {
    const weg = Math.min(hoechstens[1], Math.max(hoechstens[0], finger + inhalt.scrollTop - anfang));
    zeile.style.transform = `translateY(${weg}px)`;
    const oberkante = oben[von] + weg;
    nach = von;
    zeilen.forEach((eine, stelle) => {
      if (stelle === von) return;
      const mitte = oben[stelle] + hoch[stelle] / 2;
      const macht = stelle < von ? oberkante < mitte : oberkante + hoch[von] > mitte; // Macht sie Platz?
      const richtung = stelle < von ? 1 : -1;
      if (macht) nach -= richtung;
      eine.style.transform = macht ? `translateY(${richtung * hoch[von]}px)` : "";
      eine.classList.toggle("oberste", stelle + (macht ? richtung : 0) === 0);
    });
    return weg;
  };

  // Passt die Liste nicht auf den Bildschirm, rollt sie weiter, solange die Zeile am Rand gehalten wird.
  const rollen = () => {
    if (!zeile.isConnected) return; // Die Seite wurde inzwischen neu aufgebaut.
    const { top, bottom } = inhalt.getBoundingClientRect();
    const zuHoch = Math.max(0, top + MZ_RAND - finger);
    const zuTief = Math.max(0, finger - bottom + MZ_RAND);
    const weg = folgen();
    if (zuHoch && weg > hoechstens[0]) inhalt.scrollTop -= Math.min(10, zuHoch / 5);
    else if (zuTief && weg < hoechstens[1]) inhalt.scrollTop += Math.min(10, zuTief / 5);
    bild = requestAnimationFrame(rollen);
  };

  const bewegen = (bewegung) => {
    finger = bewegung.clientY;
  };
  const beenden = (ende) => {
    cancelAnimationFrame(bild);
    griff.removeEventListener("pointermove", bewegen);
    for (const art of ENDE) griff.removeEventListener(art, beenden);
    if (ende.type === "pointerup") {
      finger = ende.clientY;
      folgen();
    } else {
      nach = von; // vom iPhone unterbrochen, zum Beispiel durch einen Anruf: Dann bleibt alles, wie es war.
    }
    sicher(mahlzeitEinrasten)(zeilen, von, nach, oben, hoch);
  };

  griff.setPointerCapture(ereignis.pointerId);
  griff.addEventListener("pointermove", bewegen);
  for (const art of ENDE) griff.addEventListener(art, beenden);
  liste.classList.add("zieht");
  zeile.classList.add("gezogen");
  bild = requestAnimationFrame(rollen);
}

/** Nach dem Loslassen: Gespeichert wird sofort, während die Zeile noch an ihren Platz gleitet. */
async function mahlzeitEinrasten(zeilen, von, nach, oben, hoch) {
  try {
    const zeile = zeilen[von];
    const platz = nach > von ? oben[nach] + hoch[nach] - hoch[von] : oben[nach];
    zeile.classList.replace("gezogen", "rastet");
    zeile.style.transform = `translateY(${platz - oben[von]}px)`;
    if (nach === von) for (const eine of zeilen) if (eine !== zeile) eine.style.transform = "";

    const neue = [...mzListe];
    neue.splice(nach, 0, ...neue.splice(von, 1));
    const gespeichert =
      nach === von ? null : api("PUT", "/api/mahlzeiten/reihenfolge", { nummern: neue.map((eine) => eine.id) });
    await new Promise((weiter) => setTimeout(weiter, MZ_RASTEN_MS));
    const antwort = await gespeichert;
    if (antwort && antwort.ok) mzMelden(`„${mzListe[von].name}“ steht jetzt an ${nach + 1}. Stelle.`, true);
    await nachMahlzeitenAenderung(); // zeichnet die Liste neu, genau so, wie sie jetzt aussieht
    if (antwort && !antwort.ok) fehlerZeigen($("mz-formular"), antwort.inhalt);
  } finally {
    $("mz-liste").classList.remove("zieht");
    mzLaeuft = false;
  }
}

// ----- Fläche für eine Mahlzeit: umbenennen, entfernen oder neu anlegen -----

let nmMahlzeit = null; // die Mahlzeit, um die es geht. null: Es wird eine neue angelegt.

function nameOeffnen(mahlzeit) {
  if (mzLaeuft) return; // Eine andere wird gerade gezogen.
  nmMahlzeit = mahlzeit;
  $("nm-titel").textContent = mahlzeit ? "Mahlzeit bearbeiten" : "Neue Mahlzeit";
  $("nm-neu").hidden = Boolean(mahlzeit);
  // Die letzte Mahlzeit lässt sich nicht entfernen. Dann steht statt des Knopfs da, warum.
  $("nm-entfernen").hidden = !mahlzeit || mzListe.length <= 1;
  $("nm-letzte").hidden = !mahlzeit || mzListe.length > 1;
  fehlerLeeren($("nm-formular"));
  fehlerLeeren($("mz-formular"));
  $("nm-name").value = mahlzeit ? mahlzeit.name : "";
  fensterOeffnen($("dialog-name"), $("nm-name"));
}

beimAbsenden($("nm-formular"), async () => {
  const name = $("nm-name").value;
  const antwort = nmMahlzeit
    ? await api("PUT", `/api/mahlzeiten/${nmMahlzeit.id}`, { name })
    : await api("POST", "/api/mahlzeiten", { name });
  if (!antwort.ok) {
    fehlerZeigen($("nm-formular"), antwort.inhalt);
    return;
  }
  $("dialog-name").close();
  const nummer = nmMahlzeit ? nmMahlzeit.id : antwort.inhalt.id;
  await nachMahlzeitenAenderung();
  const jetzt = mzListe.find((eine) => eine.id === nummer);
  if (!jetzt) return;
  if (!nmMahlzeit) mzMelden(`„${jetzt.name}“ hinzugefügt.`);
  else if (jetzt.name !== nmMahlzeit.name) mzMelden(`„${nmMahlzeit.name}“ heißt jetzt „${jetzt.name}“.`);
  const zeile = mzZeile(nummer);
  if (zeile) {
    zeile.scrollIntoView({ block: "nearest" });
    zeile.querySelector(".mz-name").focus();
  }
});

// ----- Mahlzeit entfernen -----

let efMahlzeit = null; // die Mahlzeit, zu der das Fenster mit der Nachfrage gerade offen ist

/**
 * Entfernt eine Mahlzeit. Sie verschwindet ab heute, frühere Tage bleiben unverändert.
 * Steht in ihr heute oder später noch etwas, kommt erst die Frage, was damit passieren soll.
 */
async function mahlzeitEntfernen(mahlzeit) {
  if (mzLaeuft) return;
  fehlerLeeren($("nm-formular"));
  if (mahlzeit.eintraege_ab_heute > 0) {
    entfernenOeffnen(mahlzeit);
    return;
  }
  const ja = await fragen(
    `„${mahlzeit.name}“ entfernen?`,
    "Die Mahlzeit verschwindet ab heute. Frühere Tage mit Einträgen darin bleiben unverändert.",
    "Entfernen"
  );
  if (!ja) return;
  mzLaeuft = true;
  try {
    const antwort = await api("POST", `/api/mahlzeiten/${mahlzeit.id}/entfernen`, {});
    await nachMahlzeitenAenderung();
    if (antwort.ok) {
      $("dialog-name").close();
      mzMelden(`„${mahlzeit.name}“ entfernt.`);
    } else if (antwort.inhalt.eintraege_ab_heute) {
      // Inzwischen wurde doch etwas eingetragen (zum Beispiel in einem zweiten Fenster): erst nachfragen.
      const neu = mzListe.find((eine) => eine.id === mahlzeit.id);
      if (neu) entfernenOeffnen(neu);
    } else {
      fehlerZeigen($("nm-formular"), antwort.inhalt);
    }
  } finally {
    mzLaeuft = false;
  }
}

/** Öffnet die Nachfrage: Die Einträge ab heute in eine andere Mahlzeit verschieben oder löschen? */
function entfernenOeffnen(mahlzeit) {
  efMahlzeit = mahlzeit;
  const formular = $("ef-formular");
  formular.reset();
  fehlerLeeren(formular);
  const anzahl = mahlzeit.eintraege_ab_heute;
  const tage = mahlzeit.tage_ab_heute;
  $("ef-titel").textContent = `„${mahlzeit.name}“ entfernen`;
  $("ef-text").textContent =
    `In „${mahlzeit.name}“ ` +
    (anzahl === 1 ? "steht heute oder später noch 1 Eintrag" : `stehen heute oder später noch ${anzahl} Einträge`) +
    (tage > 1 ? `, verteilt auf ${tage} Tage.` : ".");
  $("ef-frage").textContent =
    anzahl === 1 ? "Was soll mit diesem Eintrag passieren?" : "Was soll mit diesen Einträgen passieren?";
  const andere = mzListe.filter((eine) => eine.id !== mahlzeit.id);
  $("ef-ziele").replaceChildren(
    ...mahlzeitenPillen("ziel", andere, andere.length === 1 ? andere[0].id : null)
  );
  efAuswahlZeigen();
  $("dialog-entfernen").showModal();
}

/** Zeigt die Frage "In welche Mahlzeit?" nur, wenn verschoben werden soll. */
function efAuswahlZeigen() {
  const wahl = auswahlWert($("ef-formular"), "eintraege");
  $("ef-wohin").hidden = wahl !== "verschieben";
  $("ef-hinweis").textContent =
    wahl === "loeschen"
      ? "Gelöschte Einträge lassen sich nicht zurückholen. Frühere Tage bleiben unverändert."
      : "Frühere Tage bleiben unverändert.";
}

beimAbsenden($("ef-formular"), async () => {
  const formular = $("ef-formular");
  const mahlzeit = efMahlzeit;
  const angaben = { eintraege: auswahlWert(formular, "eintraege") };
  if (angaben.eintraege === "verschieben") angaben.ziel = gewaehlteMahlzeit(formular, "ziel");
  const antwort = await api("POST", `/api/mahlzeiten/${mahlzeit.id}/entfernen`, angaben);
  if (!antwort.ok) {
    fehlerZeigen(formular, antwort.inhalt);
    return;
  }
  $("dialog-entfernen").close();
  $("dialog-name").close();
  const ziel = mzListe.find((eine) => eine.id === angaben.ziel);
  await nachMahlzeitenAenderung();
  const { verschoben, geloescht } = antwort.inhalt;
  let text = `„${mahlzeit.name}“ entfernt.`;
  if (verschoben && ziel) {
    text += ` ${verschoben === 1 ? "1 Eintrag steht" : `${verschoben} Einträge stehen`} jetzt in „${ziel.name}“.`;
  } else if (geloescht) {
    text += ` ${geloescht === 1 ? "1 Eintrag wurde" : `${geloescht} Einträge wurden`} gelöscht.`;
  }
  mzMelden(text);
});

// ---------------------------------------------------------------------------
// Bereich "Nährwerte": derselbe Tag wie unter "Tag" als Tabelle, je Nährwert eine Zeile
// ---------------------------------------------------------------------------

/**
 * Zeigt die Tabelle. Alle Zahlen kommen aus derselben Antwort der App wie die
 * Tagesansicht (siehe tagLaden). Darum stehen in beiden Bereichen immer dieselben Werte.
 */
function naehrwerteZeigen(tag) {
  const teile = [];
  if (tag.kalorienziel.stand === "ohne_ziel") {
    teile.push(
      el("p", {
        klasse: "hinweis",
        text: tag.kalorienziel.tag_ist_vergangen
          ? "Für diesen Tag gab es noch kein Kalorienziel."
          : "Du hast noch kein Kalorienziel festgelegt. Das geht unter „Einstellungen“ bei „Tagesziele“.",
      })
    );
  }
  teile.push(
    // Vorleseprogramme hören diese drei Wörter bei jeder Zahl (siehe naehrwertZahl), hier also nicht.
    el(
      "div",
      { klasse: "nw-spalten", "aria-hidden": "true" },
      ...["Gegessen", "Ziel", "Übrig"].map((spalte) => el("span", { text: spalte }))
    ),
    el("ul", { klasse: "zeilen" }, ...tag.naehrwerte.map((wert) => naehrwertZeile(wert, tag)))
  );
  $("nw-tag").replaceChildren(...teile);
}

// Viele Verpackungen nennen keine Ballaststoffe. Dass sie fehlen, steht darum nur leise in der aufgeklappten Zeile.
const OHNE_SCHILD = "ballaststoffe";

/** Ein Nährwert: Name, drei Zahlen und ein dünner Balken. Aufgeklappt steht da, was jede Mahlzeit beiträgt. */
function naehrwertZeile(wert, tag) {
  const kopf = [
    el(
      "span",
      { klasse: "nw-name" },
      el("span", { klasse: "nw-titel", text: wert.titel }),
      " ",
      el("span", { klasse: "nw-einheit", text: wert.einheit }),
      // Fehlt irgendwo ein Wert, zählt er nicht als 0: Die Zahlen sind dann unvollständig.
      wert.unvollstaendig && wert.feld !== OHNE_SCHILD && el("span", { klasse: "marke", text: "unvollständig" })
    ),
    wert.unbekannt
      ? naehrwertZahl("gegessen", "nw-gegessen", "?", "unbekannt")
      : naehrwertZahl("gegessen", "nw-gegessen", wert.gegessen),
    wert.ziel ? naehrwertZahl("Ziel", "nw-ziel", wert.ziel) : naehrwertZahl("Ziel", "nw-ziel", "–", "keins"),
    naehrwertUebrig(wert),
    // Ein voller Balken heißt: Das Ziel oder der eingestellte Tageswert ist erreicht oder überschritten.
    el("span", { klasse: "balken duenn", "aria-hidden": "true" }, balkenFuellung(`n-${wert.feld}`, wert.anteil)),
  ];
  // Kalorien und Makros tragen ihre Farbe, Zucker und Ballaststoffe sind grau (siehe stil.css).
  const klasse = wert.feld === "kcal" ? "zeile" : `zeile ${wert.feld}`;
  const [knopf, mehr] = aufklappbar(`n-${wert.feld}`, "nw-kopf", kopf, naehrwertHerkunft(wert, tag));
  // Es ist immer nur eine Zeile offen: Geht diese auf, klappt die andere zu.
  knopf.addEventListener("click", () => {
    if (knopf.getAttribute("aria-expanded") !== "true") return;
    for (const andere of $("nw-tag").querySelectorAll('.nw-kopf[aria-expanded="true"]')) {
      if (andere !== knopf) andere.click();
    }
  });
  return el("li", { klasse }, knopf, mehr);
}

/**
 * Eine der drei Zahlen. Das Wort davor hören nur Vorleseprogramme, sonst steht es in der
 * Kopfzeile. Steht statt einer Zahl ein Zeichen da, lesen sie dafür `gesprochen` vor.
 */
function naehrwertZahl(wort, klasse, inhalt, gesprochen) {
  return el(
    "span",
    { klasse: `nw-zahl ${klasse}` },
    el("span", { klasse: "nur-vorlesen", text: `, ${wort} ${gesprochen || ""}` }),
    gesprochen ? el("span", { "aria-hidden": "true" }, inhalt) : inhalt
  );
}

/** Was übrig ist: "97", über dem Ziel "−12". Sind die Ballaststoffe erreicht, steht dort ein Häkchen. */
function naehrwertUebrig(wert) {
  if (wert.stand === "erreicht") {
    return naehrwertZahl("übrig", "nw-uebrig", zeichen("haken", 20, 3), "nichts, erreicht");
  }
  if (!wert.uebrig) {
    return wert.ziel
      ? naehrwertZahl("übrig", "nw-uebrig", "?", "unbekannt")
      : naehrwertZahl("übrig", "nw-uebrig", "–", "ohne Ziel nicht bekannt");
  }
  return naehrwertZahl("übrig", wert.stand === "ueber" ? "nw-uebrig ueber" : "nw-uebrig", wert.uebrig);
}

/** Aufgeklappt: was jede Mahlzeit beigetragen hat, und bei welchen Lebensmitteln der Wert fehlt. */
function naehrwertHerkunft(wert, tag) {
  if (tag.anzahl_eintraege === 0) {
    return [el("p", { klasse: "leiser", text: "An diesem Tag ist noch nichts eingetragen." })];
  }
  const zeile = (name, inhalt, klasse) =>
    el("div", { klasse }, el("dt", { text: name }), el("dd", {}, inhalt));
  const leise = wert.feld === OHNE_SCHILD;
  const teile = [
    el(
      "dl",
      { klasse: "werte" },
      ...wert.beitraege.map((beitrag) =>
        zeile(
          beitrag.mahlzeit,
          beitrag.leer
            ? el("span", { klasse: "leiser", text: "nichts eingetragen" })
            : summenText(beitrag, wert.einheit, !leise)
        )
      ),
      zeile("Tagessumme", summenText(tag.tagessumme[wert.feld], wert.einheit, !leise), "summe")
    ),
  ];
  if (wert.fehlt_bei.length > 0 && leise) {
    teile.push(el("p", { klasse: "ohne-angabe", text: ohneAngabe(wert.fehlt_bei) }));
  } else if (wert.fehlt_bei.length > 0) {
    const einzeln = wert.fehlt_bei.length === 1;
    const namen = wert.fehlt_bei.flatMap((eines, stelle) => [
      stelle > 0 ? ", " : "",
      el("b", { text: eines.name }),
      ` (${eines.mahlzeit})`,
    ]);
    teile.push(
      el(
        "p",
        { klasse: "warnung" },
        einzeln ? "Bei diesem Lebensmittel fehlt der Wert: " : "Bei diesen Lebensmitteln fehlt der Wert: ",
        ...namen,
        ". Die Summe zeigt nur, was bekannt ist."
      )
    );
  }
  return teile;
}

// ---------------------------------------------------------------------------
// Bereich "Lebensmittel"
// ---------------------------------------------------------------------------

let lmUhr = null;
let lmBearbeiteId = null;

let gezeigteSuche = null; // der Suchtext, zu dem die Liste auf der Seite gehört
let gezeigteListe = ""; // und was die App zuletzt dafür geliefert hat
let listenAnfrage = 0; // laufende Nummer: Nur die neueste Anfrage darf die Seite ändern.

/** Holt die Liste der Lebensmittel und zeigt sie an. "still": siehe tagLaden. */
async function lebensmittelLaden(still = false) {
  const suche = $("lm-suche").value;
  const nummer = ++listenAnfrage;
  let antwort;
  try {
    antwort = await api("GET", `/api/lebensmittel?suche=${encodeURIComponent(suche)}`);
  } catch (fehler) {
    if (nummer === listenAnfrage) listeNichtGeladen(suche);
    throw fehler; // die Meldung dazu zeigt, wer lebensmittelLaden aufgerufen hat
  }
  if (nummer !== listenAnfrage) return; // eine neuere Anfrage ist schon unterwegs
  if ($("lm-suche").value !== suche) return; // inzwischen weitergetippt
  if (!antwort.ok) {
    listeNichtGeladen(suche);
    if (!still) zeigeMeldung(antwort.inhalt.fehler || "Die Liste konnte nicht geladen werden.", true);
    return;
  }
  const liste = antwort.inhalt.lebensmittel || [];
  const inhalt = JSON.stringify(liste);
  if (gezeigteSuche === suche && gezeigteListe === inhalt) return; // nichts Neues: Seite so lassen
  gezeigteSuche = suche;
  gezeigteListe = inhalt;
  $("lm-basis-hinweis").hidden = liste.length === 0;
  if (liste.length === 0) {
    const text = suche.trim()
      ? `Kein Lebensmittel passt zu „${suche.trim()}“.`
      : "Noch keine Lebensmittel. Leg dein erstes mit dem Plus an.";
    $("lm-liste").replaceChildren(el("p", { klasse: "leer", text }));
    return;
  }
  $("lm-liste").replaceChildren(el("ul", { klasse: "zeilen" }, ...liste.map(lebensmittelZeile)));
}

/** Unter einem neuen Suchtext dürfen nicht die Treffer einer anderen Suche stehen bleiben. */
function listeNichtGeladen(suche) {
  if ($("lm-suche").value !== suche || gezeigteSuche === suche) return;
  gezeigteSuche = null;
  gezeigteListe = "";
  $("lm-basis-hinweis").hidden = true;
  $("lm-liste").replaceChildren(
    el("p", { klasse: "leer", text: "Die Liste konnte nicht geladen werden." })
  );
}

/** Ein Lebensmittel: Name und kcal. Aufgeklappt alle Werte und die beiden Knöpfe. */
function lebensmittelZeile(lebensmittel) {
  const inhalt = [
    werteListe(lebensmittel.werte),
    el(
      "div",
      { klasse: "knoepfe" },
      el("button", {
        type: "button",
        klasse: "knopf",
        text: "Bearbeiten",
        "aria-label": `${lebensmittel.name} bearbeiten`,
        onclick: () => lebensmittelFenster(lebensmittel),
      }),
      el("button", {
        type: "button",
        klasse: "knopf",
        text: "Löschen",
        "aria-label": `${lebensmittel.name} löschen`,
        onclick: sicher(() => lebensmittelLoeschen(lebensmittel)),
      })
    ),
  ];
  return el("li", { klasse: "zeile" }, ...aufklappbar(`lm${lebensmittel.id}`, "zeilenkopf", listenZeile(lebensmittel), inhalt));
}

const WERTE_TITEL = {
  "100g": "Nährwerte pro 100 g",
  "100ml": "Nährwerte pro 100 ml",
  stueck: "Nährwerte pro Stück",
};

function basisTitelSetzen() {
  const basis = $("lm-formular").elements.basis.value;
  $("lm-werte-titel").textContent = WERTE_TITEL[basis] || "Nährwerte";
}

// Wurde das Fenster über das Plus einer Mahlzeit geöffnet, geht es nach dem Speichern dort weiter.
let lmFuerMahlzeit = false;

/**
 * Öffnet das Formular: leer für ein neues Lebensmittel oder gefüllt zum Bearbeiten.
 * fuerMahlzeit: Das Fenster "Lebensmittel hinzufügen" ist offen und wartet auf das neue Lebensmittel.
 * name: So heißt das neue Lebensmittel schon, wenn vorher danach gesucht wurde.
 */
function lebensmittelFenster(lebensmittel, fuerMahlzeit = false, name = "") {
  const formular = $("lm-formular");
  lmBearbeiteId = lebensmittel ? lebensmittel.id : null;
  lmFuerMahlzeit = Boolean(fuerMahlzeit) && !lebensmittel;
  $("lm-dialog-titel").textContent = lebensmittel ? "Lebensmittel bearbeiten" : "Neues Lebensmittel";
  $("lm-hinweis-aendern").hidden = !lebensmittel;
  formular.reset();
  formular.elements.name.value = name;
  fehlerLeeren(formular);
  fotoVergessen();
  $("lm-foto").hidden = Boolean(lebensmittel); // Fotos gibt es nur beim Anlegen
  if (lebensmittel) {
    formular.elements.name.value = lebensmittel.name;
    formular.elements.basis.value = lebensmittel.basis;
    for (const spalte of SPALTEN) {
      const wert = lebensmittel.werte[spalte.feld];
      formular.elements[spalte.feld].value = wert === null ? "" : wert;
    }
  }
  basisTitelSetzen();
  fensterOeffnen($("dialog-lebensmittel"), formular.elements.name);
}

// "Weiter" auf der Tastatur des Handys springt vom Namen zu den Kalorien. Sonst würde sie das halb leere
// Formular schon abschicken.
$("lm-name").addEventListener("keydown", (ereignis) => {
  if (!MIT_FINGER || ereignis.key !== "Enter" || ereignis.isComposing) return;
  ereignis.preventDefault();
  $("lm-kcal").focus();
});

beimAbsenden($("lm-formular"), async () => {
  const formular = $("lm-formular");
  const daten = { name: formular.elements.name.value, basis: formular.elements.basis.value };
  for (const spalte of SPALTEN) daten[spalte.feld] = formular.elements[spalte.feld].value;

  const neu = lmBearbeiteId === null;
  const fuerMahlzeit = lmFuerMahlzeit && neu && $("dialog-hinzufuegen").open;
  if (fuerMahlzeit) tastaturHalten(); // gleich geht es mit der Menge weiter
  const antwort = neu
    ? await api("POST", "/api/lebensmittel", daten)
    : await api("PUT", `/api/lebensmittel/${lmBearbeiteId}`, daten);
  if (!antwort.ok) {
    $("lm-tastatur").blur();
    fehlerZeigen(formular, antwort.inhalt);
    return;
  }
  if (fuerMahlzeit) {
    await hzNeuesLebensmittel(antwort.inhalt.id);
    return;
  }
  $("dialog-lebensmittel").close(); // dabei wird auch das Foto verworfen
  zeigeMeldung(neu ? "Lebensmittel angelegt." : "Änderung gespeichert.");
  await lebensmittelLaden();
});

// ----- Nährwerte von einem Foto ablesen (nur beim Anlegen) -----
//
// Das Foto wird hier richtig gedreht und verkleinert und geht dann direkt an Claude
// (siehe erkennung.js). Die Werte, die zurückkommen, füllen nur das Formular: Gespeichert
// wird erst mit "Speichern". Das Foto wird nirgends abgelegt. Schließt sich das Fenster,
// ist es weg.

// So groß darf ein Foto für Claude höchstens sein. Größere verkleinert Claude selbst noch
// einmal, und dabei ginge Schärfe verloren. Gezählt wird in Kästchen von 28 Pixeln.
const FOTO_MAX_KANTE = 2576;
const FOTO_MAX_BILDTEILE = 4784;
const FOTO_KAESTCHEN = 28;
const FOTO_MAX_BYTES = 60000000; // größere Dateien öffnet die App gar nicht erst

let fotoLauf = 0; // laufende Nummer: Nur das zuletzt gewählte Foto darf das Formular füllen.
let fotoGelesen = false; // Stehen gerade Werte von einem Foto im Formular?
let fotoLaeuft = false; // Kamera oder Fotoauswahl sind offen, oder ein Foto wird gerade gelesen
let pruefUhr = null;
let pruefLauf = 0;

/** Zeigt unter den Foto-Knöpfen, was gerade passiert. art: "laeuft", "gut", "achtung" oder "schlecht". */
function fotoStand(text, art) {
  const zeile = $("lm-foto-stand");
  zeile.textContent = text || "";
  zeile.className = `foto-stand ${art || ""}`.trim();
  zeile.hidden = !text;
}

function fotoKnoepfeSperren(gesperrt) {
  $("lm-foto-kamera").disabled = gesperrt;
  $("lm-foto-wahl").disabled = gesperrt;
}

/** Entfernt die Markierungen und Hinweise, die von einem Foto stammen. */
function fotoMarkenLeeren() {
  const formular = $("lm-formular");
  for (const feld of formular.querySelectorAll("input.markiert")) feld.classList.remove("markiert");
  for (const zeile of formular.querySelectorAll(".foto-hinweis")) {
    zeile.hidden = true;
    zeile.textContent = "";
  }
  $("lm-warnungen").hidden = true;
  $("lm-warnungen").replaceChildren();
}

/** Verwirft das Foto und alles, was dazu angezeigt wird. Die Eingaben im Formular bleiben. */
function fotoVergessen() {
  fotoLauf += 1; // eine noch laufende Erkennung darf nichts mehr eintragen
  pruefLauf += 1;
  clearTimeout(pruefUhr);
  fotoGelesen = false;
  fotoLaeuft = false;
  fotoStand("");
  fotoKnoepfeSperren(false);
  fotoMarkenLeeren();
  $("lm-foto-ansicht").removeAttribute("src");
  $("ft-bild").removeAttribute("src");
  $("lm-foto-bild").hidden = true;
  $("dialog-lebensmittel").classList.remove("mit-foto");
  $("lm-datei-kamera").value = "";
  $("lm-datei-wahl").value = "";
}

function fotoZeigen(adresse) {
  $("lm-foto-ansicht").src = adresse;
  $("lm-foto-bild").hidden = false;
  $("lm-foto-bild").disabled = !AM_HANDY.matches; // am Rechner steht es schon groß da
  $("dialog-lebensmittel").classList.add("mit-foto");
}

$("lm-foto-bild").addEventListener("click", () => {
  $("ft-bild").src = $("lm-foto-ansicht").src;
  fensterOeffnen($("dialog-foto"));
});

/**
 * Vor einem neuen Foto: Was vom vorigen Foto eingetragen wurde, verschwindet, damit
 * neben dem neuen Foto keine Werte vom alten stehen. Der Name bleibt.
 * Was du von Hand eingetragen hast (ohne Foto), bleibt ebenfalls.
 */
function fotoWerteLeeren() {
  if (!fotoGelesen) return;
  const formular = $("lm-formular");
  fotoGelesen = false;
  pruefLauf += 1;
  clearTimeout(pruefUhr);
  fehlerLeeren(formular);
  fotoMarkenLeeren();
  for (const spalte of SPALTEN) formular.elements[spalte.feld].value = "";
  for (const knopf of formular.elements.basis) knopf.checked = knopf.defaultChecked;
  basisTitelSetzen();
}

/** Liest eine Datei als Text, mit dem der Browser ein Bild anzeigen kann (data:...). */
function dateiLesen(datei) {
  return new Promise((fertig, gescheitert) => {
    const leser = new FileReader();
    leser.onload = () => fertig(String(leser.result));
    leser.onerror = () => gescheitert(leser.error || new Error("Die Datei war nicht lesbar."));
    leser.readAsDataURL(datei);
  });
}

/** Lässt den Browser das Bild öffnen. Er dreht es dabei so, wie es aufgenommen wurde. null: Er kann es nicht. */
function bildOeffnen(adresse) {
  return new Promise((fertig) => {
    const bild = new Image();
    bild.onload = () => fertig(bild.naturalWidth > 0 && bild.naturalHeight > 0 ? bild : null);
    bild.onerror = () => fertig(null);
    bild.src = adresse;
  });
}

/** Die größte Größe mit denselben Seitenverhältnissen, die Claude nicht noch einmal verkleinert. */
function fotoZielgroesse(breite, hoehe) {
  let faktor = Math.min(1, FOTO_MAX_KANTE / Math.max(breite, hoehe));
  for (;;) {
    const b = Math.max(1, Math.floor(breite * faktor));
    const h = Math.max(1, Math.floor(hoehe * faktor));
    if (Math.ceil(b / FOTO_KAESTCHEN) * Math.ceil(h / FOTO_KAESTCHEN) <= FOTO_MAX_BILDTEILE) return [b, h];
    faktor *= 0.99;
  }
}

function zeichenflaeche(breite, hoehe) {
  const flaeche = document.createElement("canvas");
  flaeche.width = breite;
  flaeche.height = hoehe;
  const stift = flaeche.getContext("2d");
  if (!stift) throw new Error("Hier lässt sich kein Bild zeichnen.");
  stift.imageSmoothingEnabled = true;
  stift.imageSmoothingQuality = "high";
  return [flaeche, stift];
}

/**
 * Verkleinert ein Bild und gibt es als JPEG zurück (data:image/jpeg;base64,...).
 * Sehr große Fotos werden in Schritten halbiert: So bleibt kleine Schrift lesbar.
 */
function alsKleinesJpeg(bild) {
  let quelle = bild;
  let breite = bild.naturalWidth;
  let hoehe = bild.naturalHeight;
  const [zielBreite, zielHoehe] = fotoZielgroesse(breite, hoehe);
  while (breite >= zielBreite * 2 && hoehe >= zielHoehe * 2) {
    breite = Math.floor(breite / 2);
    hoehe = Math.floor(hoehe / 2);
    const [flaeche, stift] = zeichenflaeche(breite, hoehe);
    stift.drawImage(quelle, 0, 0, breite, hoehe);
    quelle = flaeche;
  }
  const [flaeche, stift] = zeichenflaeche(zielBreite, zielHoehe);
  stift.fillStyle = "#ffffff"; // durchsichtige Stellen werden weiß
  stift.fillRect(0, 0, zielBreite, zielHoehe);
  stift.drawImage(quelle, 0, 0, zielBreite, zielHoehe);
  return flaeche.toDataURL("image/jpeg", 0.9);
}

/**
 * Macht das Foto fertig zum Abschicken: gedreht, verkleinert, als JPEG (data:image/jpeg;base64,...).
 * null: Dieses Foto kann der Browser nicht lesen.
 */
async function fotoVorbereiten(datei) {
  const bild = await bildOeffnen(await dateiLesen(datei));
  if (!bild) return null;
  const jpeg = alsKleinesJpeg(bild);
  return jpeg.startsWith("data:image/jpeg;base64,") ? jpeg : null;
}

/** Trägt ein, was die App vom Foto abgelesen hat. Der Name bleibt, wie er ist: Den gibst du selbst ein. */
function fotoEintragen(ergebnis) {
  const formular = $("lm-formular");
  fehlerLeeren(formular);
  fotoMarkenLeeren();

  for (const knopf of formular.elements.basis) knopf.checked = knopf.value === ergebnis.basis;
  basisTitelSetzen();
  if (ergebnis.basis_hinweis) {
    $("lm-foto-basis").textContent = ergebnis.basis_hinweis;
    $("lm-foto-basis").hidden = false;
  }

  for (const spalte of SPALTEN) {
    const angabe = (ergebnis.felder || {})[spalte.feld] || { wert: "", hinweis: null };
    const eingabe = formular.elements[spalte.feld];
    eingabe.value = angabe.wert || "";
    if (!angabe.hinweis) continue;
    eingabe.classList.add("markiert");
    const zeile = formular.querySelector(`[data-foto-hinweis="${spalte.feld}"]`);
    zeile.textContent = angabe.hinweis;
    zeile.hidden = false;
  }
  warnungenZeigen(ergebnis.warnungen);
  fotoGelesen = true;
}

function warnungenZeigen(warnungen) {
  const kasten = $("lm-warnungen");
  kasten.replaceChildren(
    ...(warnungen || []).map((warnung) => el("p", { klasse: "warnung", text: warnung.text }))
  );
  kasten.hidden = kasten.children.length === 0;
}

/** Ein Foto wurde aufgenommen oder ausgewählt: vorbereiten, ablesen lassen, eintragen. */
async function fotoGewaehlt(datei) {
  const lauf = ++fotoLauf;
  const abgeloest = () => lauf !== fotoLauf; // das Fenster wurde geschlossen oder ein neues Foto gewählt
  const vonHand = " Du kannst die Werte auch von Hand eintragen.";
  if (datei.size > FOTO_MAX_BYTES) {
    fotoStand("Das Foto ist zu groß. Bitte nimm ein anderes." + vonHand, "schlecht");
    return;
  }
  fotoKnoepfeSperren(true);
  fotoWerteLeeren();
  fotoStand("Das Foto wird vorbereitet …", "laeuft");
  try {
    let jpeg = null;
    try {
      jpeg = await fotoVorbereiten(datei);
    } catch (fehler) {
      console.error(fehler);
    }
    if (abgeloest()) return;
    if (!jpeg) {
      fotoStand("Dieses Foto kann die App nicht lesen. Bitte nimm ein anderes oder fotografiere die Tabelle neu." + vonHand, "schlecht");
      return;
    }
    fotoZeigen(jpeg);
    fotoStand("Das Foto wird gelesen. Das dauert ein paar Sekunden …", "laeuft");

    const antwort = await api("POST", "/api/naehrwerte/erkennen", { bild: jpeg.slice(jpeg.indexOf(",") + 1) });
    if (abgeloest()) return;
    const { inhalt } = antwort;
    if (!antwort.ok) {
      fotoStand(inhalt.fehler + vonHand, "schlecht");
      return;
    }
    if (!inhalt.erkannt) {
      fotoStand(inhalt.meldung || "Auf dem Foto war keine Nährwerttabelle zu erkennen.", "achtung");
      return;
    }
    fotoEintragen(inhalt);
    fotoStand(
      "Die Werte vom Foto sind eingetragen. Vergleiche sie bitte mit dem Foto und gib einen Namen ein.",
      "gut"
    );
  } finally {
    if (!abgeloest()) {
      fotoLaeuft = false;
      fotoKnoepfeSperren(false);
    }
  }
}

// Die beiden Knöpfe öffnen die Kamera oder die Auswahl des Geräts.
for (const [knopf, eingabe] of [
  ["lm-foto-kamera", "lm-datei-kamera"],
  ["lm-foto-wahl", "lm-datei-wahl"],
]) {
  $(knopf).addEventListener("click", () => {
    // Fehlt der Schlüssel oder das Internet, steht das gleich da und nicht erst nach dem Foto.
    if (!schluesselDa) {
      fotoStand("Dafür fehlt noch dein Schlüssel. Trag ihn unter „Einstellungen“ bei „Foto-Erkennung“ ein.", "achtung");
      return;
    }
    if (navigator.onLine === false) {
      fotoStand("Die Foto-Erkennung braucht Internet. Du kannst die Werte auch von Hand eintragen.", "achtung");
      return;
    }
    // Die Kamera braucht viel Speicher. Manchmal lädt das iPhone die App danach neu:
    // Dann ist wenigstens die angefangene Eingabe noch da.
    fotoLaeuft = true;
    eingabeAngefangen = true;
    entwurfMerken();
    $(eingabe).click();
  });
  $(eingabe).addEventListener("cancel", () => {
    fotoLaeuft = false; // Kamera oder Auswahl wurden ohne Foto geschlossen
  });
  $(eingabe).addEventListener("change", () => {
    const datei = $(eingabe).files && $(eingabe).files[0];
    $(eingabe).value = ""; // damit dasselbe Foto noch einmal gewählt werden kann
    if (datei) sicher(fotoGewaehlt)(datei);
  });
}

// Schließt sich das Fenster (Speichern, Abbrechen oder Esc-Taste), wird das Foto verworfen.
$("dialog-lebensmittel").addEventListener("close", fotoVergessen);

/** Nach einem Foto: Solange korrigiert wird, prüft die App die Werte immer wieder gegen. */
async function gegenprobe() {
  if (!fotoGelesen) return;
  const lauf = ++pruefLauf;
  const formular = $("lm-formular");
  const daten = {};
  for (const spalte of SPALTEN) daten[spalte.feld] = formular.elements[spalte.feld].value;
  const antwort = await api("POST", "/api/naehrwerte/pruefen", daten);
  if (lauf !== pruefLauf || !fotoGelesen || !antwort.ok) return;
  warnungenZeigen(antwort.inhalt.warnungen);
}

for (const spalte of SPALTEN) {
  $(`lm-${spalte.feld}`).addEventListener("input", () => {
    if (!fotoGelesen) return;
    // Was du selbst eingibst, braucht keine Markierung mehr.
    const eingabe = $(`lm-${spalte.feld}`);
    eingabe.classList.remove("markiert");
    const zeile = $("lm-formular").querySelector(`[data-foto-hinweis="${spalte.feld}"]`);
    zeile.hidden = true;
    zeile.textContent = "";
    clearTimeout(pruefUhr);
    pruefUhr = setTimeout(() => gegenprobe().catch(() => {}), 400);
  });
}
for (const knopf of $("lm-formular").elements.basis) {
  knopf.addEventListener("change", () => {
    // Wer die Bezugsgröße selbst wählt, braucht den Hinweis vom Foto dazu nicht mehr.
    $("lm-foto-basis").hidden = true;
    $("lm-foto-basis").textContent = "";
  });
}

async function lebensmittelLoeschen(lebensmittel) {
  const ja = await fragen(
    "Lebensmittel löschen?",
    `„${lebensmittel.name}“ (${lebensmittel.basis_text}) wird aus deiner Liste gelöscht. ` +
      "Schon eingetragene Tage bleiben, wie sie sind.",
    "Löschen"
  );
  if (!ja) return;
  const antwort = await api("DELETE", `/api/lebensmittel/${lebensmittel.id}`);
  if (!antwort.ok && antwort.status !== 404) {
    zeigeMeldung(antwort.inhalt.fehler || "Das hat nicht geklappt.", true);
    return;
  }
  zeigeMeldung("Lebensmittel gelöscht.");
  await lebensmittelLaden();
}

// ---------------------------------------------------------------------------
// Bereich "Einstellungen": eine kurze Liste, jeder Punkt öffnet seine Seite
// ---------------------------------------------------------------------------

const MAKRO_FELDER = ["kohlenhydrate", "eiweiss", "fett"];
const GRENZEN_FELDER = ["zucker", "ballaststoffe"]; // die beiden Tageswerte in Gramm
let einstellungenStand = null; // was die App zuletzt zu den Einstellungen geliefert hat

/** Holt den neuesten Stand und schreibt ihn grau hinter die fünf Punkte. Ergebnis: ob das geklappt hat. */
async function staendeLaden() {
  const einstellungen = await api("GET", "/api/einstellungen");
  const mahlzeiten = await api("GET", "/api/mahlzeiten");
  const schluessel = await api("GET", "/api/schluessel");
  const backup = await api("GET", "/api/backup");
  const gewicht = await gewichtStandLaden();
  if (!gewicht || ![einstellungen, mahlzeiten, schluessel, backup].every((antwort) => antwort.ok)) return false;
  einstellungenStand = einstellungen.inhalt;
  const { kalorienziel } = einstellungenStand;
  $("es-ziel").textContent = kalorienziel ? `${kalorienziel} kcal` : "Noch kein Ziel";
  $("es-mahlzeiten").textContent = String(mahlzeiten.inhalt.mahlzeiten.length);
  schluesselZeigen(schluessel.inhalt);
  backupZeigen(backup.inhalt);
  return true;
}

/** voraus: Der Bereich ist noch gar nicht zu sehen und wird nur schon gefüllt. */
async function einstellungenLaden({ voraus = false } = {}) {
  const geklappt = await staendeLaden();
  if (voraus || zustand.seite !== "einstellungen") return;
  if (!geklappt) zeigeMeldung("Die Einstellungen konnten nicht geladen werden.", true);
  else if (!AM_HANDY.matches) await nebenanZeigen();
}

// ----- Die Unterseiten: am Handy über den ganzen Bildschirm, am Rechner neben der Liste -----

// Zu jedem Punkt der Liste: seine Seite und womit sie gefüllt wird (Ergebnis: ob das geklappt hat).
const UNTERSEITEN = {
  ziele: { seite: "dialog-ziele", fuellen: zieleFuellen },
  mahlzeiten: { seite: "dialog-mahlzeiten", fuellen: mahlzeitenFuellen },
  gewicht: { seite: "dialog-gewicht", fuellen: gewichtFuellen },
  foto: { seite: "dialog-schluessel", fuellen: schluesselFuellen },
  daten: { seite: "dialog-daten", fuellen: datenFuellen },
};
let unterseite = "ziele"; // welche am Rechner neben der Liste steht

/** Wird ein Punkt der Liste angetippt. */
async function unterseiteOeffnen(name) {
  const { seite, fuellen } = UNTERSEITEN[name];
  if (AM_HANDY.matches) {
    if (await fuellen()) fensterOeffnen($(seite));
    return;
  }
  const bisher = nebenan();
  if (bisher === $(seite)) return;
  if (bisher && getippt(bisher) && !(await verwerfenFragen())) return;
  nebenanWegstellen();
  unterseite = name;
  await nebenanZeigen();
}

/** Die Seite, die am Rechner gerade neben der Liste steht, oder null. */
function nebenan() {
  return $("es-daneben").querySelector("dialog");
}

/** Stellt die gewählte Seite neben die Liste, mit dem neuesten Stand. Was darin schon getippt ist, bleibt stehen. */
async function nebenanZeigen() {
  const gewaehlt = unterseite;
  for (const punkt of document.querySelectorAll(".es-punkt")) {
    if (punkt.dataset.unterseite === gewaehlt) punkt.setAttribute("aria-current", "true");
    else punkt.removeAttribute("aria-current");
  }
  const { seite, fuellen } = UNTERSEITEN[gewaehlt];
  const fenster = $(seite);
  if (nebenan() === fenster && getippt(fenster)) return;
  if (!(await fuellen())) return;
  if (gewaehlt !== unterseite || zustand.seite !== "einstellungen" || AM_HANDY.matches) return; // inzwischen anders entschieden
  if (nebenan() !== fenster) nebenanHinstellen(fenster);
  beimOeffnen.set(fenster, eingabenIn(fenster));
}

function nebenanHinstellen(fenster) {
  nebenanWegstellen();
  $("es-daneben").append(fenster);
  fenster.classList.add("daneben");
  fenster.open = true; // kein eigenes Fenster, nur sichtbar
}

/** Stellt die Seite zurück an ihren Platz. Von dort öffnet sie auch der Bereich "Tag" (Mahlzeiten bearbeiten). */
function nebenanWegstellen() {
  const fenster = nebenan();
  if (!fenster) return;
  fenster.close();
  fenster.classList.remove("daneben");
  $("dialog-name").before(fenster);
}

/** Das Fenster wurde schmaler oder breiter, oder ein Tablet wurde gedreht. Was getippt ist, geht dabei mit. */
async function unterseiteUmstellen() {
  if (zustand.seite !== "einstellungen") return;
  $("dialog-raeder").close(); // sonst läge die Fläche über einer Seite, die gerade umzieht
  if (AM_HANDY.matches) {
    const fenster = nebenan();
    const mitnehmen = fenster && getippt(fenster);
    nebenanWegstellen();
    if (mitnehmen) fenster.showModal();
    return;
  }
  const offene = Object.entries(UNTERSEITEN).find(([, { seite }]) => $(seite) === oberstesFenster());
  if (offene) {
    unterseite = offene[0];
    const fenster = $(offene[1].seite);
    fenster.close();
    nebenanHinstellen(fenster);
  }
  await nebenanZeigen();
}

/** Nach dem Speichern: Am Handy geht die Seite zu, am Rechner bleibt sie neben der Liste stehen. */
async function unterseiteGespeichert(fenster, text) {
  if (fenster === nebenan()) beimOeffnen.set(fenster, eingabenIn(fenster)); // jetzt ist nichts mehr offen
  else fenster.close();
  zeigeMeldung(text);
  await einstellungenLaden();
  if (zeigtTag()) await tagLaden(); // Die Tagesziele lassen sich auch von "Tag" aus öffnen.
  await vorausladen(); // damit "Tag" und "Nährwerte" es schon kennen
}

// ----- Seite "Tagesziele" -----

/** Das Kalorienziel aus einem Feld, sobald dort eine ganze Zahl steht, sonst null. "2.300" gilt auch. */
function kcalAus(feld) {
  const text = $(feld).value.trim().replace(/^([1-9][0-9]?)\.([0-9]{3})$/, "$1$2");
  return /^[1-9][0-9]{0,4}$/.test(text) ? Number(text) : null;
}

/** So viel Gramm sind es bei diesem Anteil. Das ist die Vorschau beim Tippen, verbindlich rechnet rechnen.js. */
function grammAus(kcal, prozent, feld) {
  const makro = einstellungenStand.makros.find((eines) => eines.feld === feld);
  return Math.round((kcal * prozent) / 100 / makro.kcal_pro_gramm);
}

async function zieleFuellen() {
  if (!(await staendeLaden())) {
    zeigeMeldung("Die Tagesziele konnten nicht geladen werden.", true);
    return false;
  }
  fehlerLeeren($("tz-formular"));
  $("tz-kcal").value = einstellungenStand.kalorienziel || "";
  for (const feld of MAKRO_FELDER) $(`tz-${feld}`).value = einstellungenStand.anteile[feld];
  for (const feld of GRENZEN_FELDER) $(`tz-${feld}`).value = einstellungenStand.grenzen[feld];
  // Nach Prozent oder nach Körpergewicht: was gilt, mit welchen Faktoren und welchen übernommenen Zielen
  const { modus, gramm, faktoren } = einstellungenStand.koerpergewicht;
  for (const knopf of $("tz-formular").elements.modus) knopf.checked = knopf.value === modus;
  $("tz-faktor-fett").value = faktoren.fett;
  $("tz-faktor-eiweiss").value = faktoren.eiweiss;
  $("tz-gramm-ziel-fett").value = gramm ? gramm.fett : "";
  $("tz-gramm-ziel-eiweiss").value = gramm ? gramm.eiweiss : "";
  tzEmpfehlung = null;
  zieleAnsehen();
  await empfehlungAnsehen();
  return true;
}

/** Der Prozentwert eines Makros, "tz" auf der Seite und "rd" auf den Rädern. */
function prozentAus(seite, feld) {
  const text = $(`${seite}-${feld}`).value;
  return /^[0-9]{1,3}$/.test(text) ? Number(text) : 0;
}

/** Der Satz unter der Verteilung. Der grüne Knopf oben rechts geht nur bei genau 100 %. */
function summeZeigen(seite, summe) {
  let text = "Zusammen 100 %";
  if (summe < 100) text = `Noch ${100 - summe} % zu verteilen`;
  else if (summe > 100) text = `${summe - 100} % zu viel`;
  textSetzen($(`${seite}-summe`), text);
  $(`${seite}-summe`).classList.toggle("passt", summe === 100);
  for (const knopf of $(`${seite}-formular`).querySelectorAll('[type="submit"]')) knopf.disabled = summe !== 100;
}

/** Bei jeder Änderung: Prozent und Gramm hinter jedem Makro und darunter, ob alles verteilt ist. */
function zieleAnsehen() {
  const kcal = kcalAus("tz-kcal");
  let summe = 0;
  for (const feld of MAKRO_FELDER) {
    const prozent = prozentAus("tz", feld);
    summe += prozent;
    $(`tz-wert-${feld}`).textContent = prozent;
    $(`tz-gramm-${feld}`).textContent = kcal === null ? "" : `${grammAus(kcal, prozent, feld)} g`;
  }
  summeZeigen("tz", summe);
  // Nach Körpergewicht zählt nicht die Summe der Prozente, sondern ob Ziele übernommen sind (siehe speichernSperren).
  const nachGewicht = nachKoerpergewicht();
  $("tz-formular").dataset.modus = nachGewicht ? "gewicht" : "prozent";
  if (nachGewicht) {
    speichernSperren();
    sicher(empfehlungAnsehen)();
  }
}

beimAbsenden($("tz-formular"), async () => {
  const daten = {};
  for (const feld of ["kcal", ...MAKRO_FELDER, ...GRENZEN_FELDER]) daten[feld] = $(`tz-${feld}`).value.trim();
  daten.modus = nachKoerpergewicht() ? "gewicht" : "prozent";
  if (nachKoerpergewicht()) {
    // Die Faktoren und die übernommenen Ziele gehören nur in diesem Modus dazu. Sonst bleiben sie, wie sie sind.
    for (const feld of ["faktor-fett", "faktor-eiweiss", "gramm-ziel-fett", "gramm-ziel-eiweiss"]) {
      daten[$(`tz-${feld}`).name] = $(`tz-${feld}`).value.trim();
    }
  }
  const antwort = await api("PUT", "/api/tagesziele", daten);
  if (antwort.ok) await unterseiteGespeichert($("dialog-ziele"), "Tagesziele gespeichert. Sie gelten ab heute.");
  else fehlerZeigen($("tz-formular"), antwort.inhalt);
});

// ----- Fläche "Makro-Verteilung": drei Räder nebeneinander, wie beim Wecker auf dem iPhone -----
//
// Gedreht werden die Räder von der App selbst. Das Einrasten, das der Browser dafür mitbringt, springt am
// iPhone nur von einer Zahl zur nächsten und rollt nicht aus.

const RAD_WERTE = Array.from({ length: 21 }, (_, stelle) => stelle * 5); // 0, 5, 10 ... 100
const RAD_ZAHL = 36; // So viele Pixel weit dreht der Finger von einer Zahl zur nächsten.
const RAD_AUSLAUF_MS = 260; // Losgelassen rollt ein Rad so weit, wie es im selben Tempo in dieser Zeit käme.
const RAD_SCHWUNG_AB = 0.2; // Langsamer als so viele Pixel je Millisekunde rollt es nicht aus, sondern rastet nur ein.
const RAD_RASTEN_MS = 200; // so lange dauert das Einrasten ohne Schwung

const begrenzen = (wert, von, bis) => Math.min(bis, Math.max(von, wert));

/** Macht aus dem Kasten eines Makros ein Rad. */
function radBauen(feld) {
  const kasten = $(`rd-rad-${feld}`);
  const eingabe = $(`rd-${feld}`); // Hier steht immer die Zahl, die gerade in der Mitte ist.
  let werte = [];
  let zahlen = []; // zu jedem Wert das Element, das ihn zeigt
  let lage = 0; // was in der Mitte steht: 0 ist der erste Wert, 1 der zweite, 0,5 genau dazwischen
  let zug = null; // solange der Finger aufliegt
  let bild = 0; // der nächste Schritt beim Ausrollen, sonst 0

  const imRad = (stelle) => begrenzen(Math.round(stelle), 0, werte.length - 1);

  /** Die Zahlen sitzen auf einer Walze: Nach oben und unten werden sie flacher, blasser und rücken zusammen. */
  const zeichnen = () => {
    const halb = kasten.clientHeight / 2;
    zahlen.forEach((element, stelle) => {
      const abstand = stelle - lage;
      const winkel = (abstand * RAD_ZAHL) / halb;
      element.hidden = Math.abs(winkel) > 1.45; // auf der Rückseite der Walze
      if (element.hidden) return;
      const vorn = Math.cos(winkel);
      const gross = 1 + 0.14 * Math.max(0, 1 - Math.abs(abstand)); // in der Mitte etwas größer
      element.style.transform = `translateY(${halb * Math.sin(winkel)}px) scale(${gross}, ${gross * vorn})`;
      element.style.opacity = vorn ** 1.3;
      element.classList.toggle("gewaehlt", stelle === imRad(lage));
    });
  };

  const drehen = (neu) => {
    lage = neu;
    zeichnen();
    const wert = String(werte[imRad(lage)]);
    if (eingabe.value === wert) return;
    eingabe.value = wert;
    eingabe.dispatchEvent(new Event("input", { bubbles: true })); // damit Gramm und Summe mitziehen
  };

  const anhalten = () => {
    cancelAnimationFrame(bild);
    bild = 0;
    zug = null;
  };

  /** Dreht weiter bis zu einer Zahl und hält genau dort. tempo: Zahlen je Millisekunde, als der Finger losließ. */
  const rollen = (ziel, tempo) => {
    const weg = ziel - lage;
    // So geht es im Tempo des Fingers los und wird gleichmäßig langsamer.
    const dauer = tempo ? begrenzen((3 * weg) / tempo, RAD_RASTEN_MS, 3 * RAD_AUSLAUF_MS) : RAD_RASTEN_MS;
    const beginn = performance.now();
    const weiter = (jetzt) => {
      const rest = 1 - begrenzen((jetzt - beginn) / dauer, 0, 1);
      bild = rest > 0 ? requestAnimationFrame(weiter) : 0;
      drehen(ziel - weg * rest ** 3);
    };
    bild = requestAnimationFrame(weiter);
  };

  kasten.addEventListener("pointerdown", (ereignis) => {
    if (zug || ereignis.button !== 0) return;
    const rollte = bild !== 0;
    anhalten();
    zug = { finger: ereignis.pointerId, von: ereignis.clientY, lage, rollte, bewegt: false, spur: [] };
    kasten.setPointerCapture(ereignis.pointerId);
  });

  kasten.addEventListener("pointermove", (ereignis) => {
    if (!zug || ereignis.pointerId !== zug.finger) return;
    const weg = ereignis.clientY - zug.von;
    if (Math.abs(weg) > 6) zug.bewegt = true;
    zug.spur = [...zug.spur.slice(-7), { zeit: ereignis.timeStamp, ort: ereignis.clientY }];
    const soll = zug.lage - weg / RAD_ZAHL;
    const amRand = begrenzen(soll, 0, werte.length - 1);
    drehen(amRand + (soll - amRand) / 3); // über das Ende hinaus folgt das Rad nur noch zäh
  });

  const loslassen = (ereignis) => {
    if (!zug || ereignis.pointerId !== zug.finger) return;
    const { spur, bewegt, rollte } = zug;
    zug = null;
    if (!bewegt && !rollte && ereignis.type === "pointerup") {
      // Nur angetippt: Die Zahl unter dem Finger kommt in die Mitte.
      const { top, height } = kasten.getBoundingClientRect();
      const winkel = Math.asin(begrenzen(((ereignis.clientY - top) * 2) / height - 1, -1, 1));
      rollen(imRad(lage + (winkel * height) / 2 / RAD_ZAHL), 0);
      return;
    }
    // Wer langsam dreht, landet bei der Zahl, die er sieht. Nach unten gewischt kommen die kleineren Zahlen.
    const wisch = ereignis.type === "pointerup" ? schwung(spur, ereignis.timeStamp) : 0;
    const tempo = Math.abs(wisch) < RAD_SCHWUNG_AB ? 0 : -wisch / RAD_ZAHL;
    rollen(imRad(lage + tempo * RAD_AUSLAUF_MS), tempo);
  };
  kasten.addEventListener("pointerup", loslassen);
  kasten.addEventListener("pointercancel", loslassen);

  kasten.addEventListener("keydown", (ereignis) => {
    const richtung = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1 }[ereignis.key];
    if (!richtung) return;
    ereignis.preventDefault();
    anhalten();
    drehen(imRad(imRad(lage) + richtung));
  });

  /** Stellt das Rad auf einen Wert. Ist er kein Vielfaches von 5, kommt er zusätzlich ins Rad. */
  const einstellen = (wert) => {
    anhalten();
    werte = [...new Set([...RAD_WERTE, wert])].sort((a, b) => a - b);
    zahlen = werte.map((einer) => el("span", { text: String(einer) }));
    kasten.replaceChildren(...zahlen);
    drehen(werte.indexOf(wert));
  };

  /** Dreht zu einem Wert, den es im Rad schon gibt. */
  const drehenZu = (wert) => {
    if (werte.includes(wert)) drehen(werte.indexOf(wert));
  };

  return { einstellen, drehenZu, zeichnen, anhalten };
}

const raeder = Object.fromEntries(MAKRO_FELDER.map((feld) => [feld, radBauen(feld)]));

/** Bei jeder neuen Zahl: die Gramm über den Rädern und darunter, ob alles verteilt ist. */
function raederAnsehen() {
  const kcal = kcalAus("tz-kcal");
  let summe = 0;
  for (const feld of MAKRO_FELDER) {
    const prozent = prozentAus("rd", feld);
    const gramm = kcal === null ? "– g" : `${grammAus(kcal, prozent, feld)} g`;
    summe += prozent;
    textSetzen($(`rd-gramm-${feld}`), gramm);
    $(`rd-rad-${feld}`).setAttribute("aria-valuenow", prozent);
    $(`rd-rad-${feld}`).setAttribute("aria-valuetext", `${prozent} %, ${gramm}`);
  }
  summeZeigen("rd", summe);
}

/** Wird ein Makro angetippt. Die Räder stehen auf den Werten, die gerade auf der Seite stehen. */
function raederOeffnen() {
  // Ist die Tastatur noch offen, geht sie jetzt zu. Die Fläche kommt gleich ganz unten hoch.
  document.activeElement.blur();
  sichtAnwenden(0, 0);
  for (const feld of MAKRO_FELDER) $(`rd-${feld}`).value = prozentAus("tz", feld);
  raederAnsehen();
  fensterOeffnen($("dialog-raeder"));
  for (const feld of MAKRO_FELDER) raeder[feld].einstellen(prozentAus("tz", feld));
}

beimAbsenden($("rd-formular"), () => {
  for (const feld of MAKRO_FELDER) $(`tz-${feld}`).value = $(`rd-${feld}`).value;
  $("dialog-raeder").close();
  $("tz-formular").dispatchEvent(new Event("input", { bubbles: true })); // zählt wie getippt, gespeichert ist es noch nicht
});

// ----- Seite "Foto-Erkennung": der Schlüssel für Claude -----

let schluesselDa = false;

/** Zeigt, ob ein Schlüssel gespeichert ist. Zu sehen sind davon nur die letzten vier Zeichen. */
function schluesselZeigen({ vorhanden, ende }) {
  schluesselDa = vorhanden;
  $("es-foto").textContent = vorhanden ? "Eingerichtet" : "Nicht eingerichtet";
  $("sl-da").hidden = !vorhanden;
  $("sl-verdeckt").textContent = vorhanden ? `sk-ant-••••••••${ende}` : "";
  $("sl-loeschen").hidden = !vorhanden;
  $("sl-feld-titel").textContent = vorhanden ? "Ersetzen" : "Schlüssel";
  $("sl-schluessel").placeholder = vorhanden ? "Neuen einfügen" : "Hier einfügen";
  schluesselAnsehen();
}

/** Ist schon einer da, gibt es erst etwas zu speichern, wenn ein neuer im Feld steht. */
function schluesselAnsehen() {
  const nichtsZuTun = schluesselDa && $("sl-schluessel").value === "";
  for (const knopf of $("sl-formular").querySelectorAll('[type="submit"]')) knopf.hidden = nichtsZuTun;
}

async function schluesselFuellen() {
  fehlerLeeren($("sl-formular"));
  $("sl-formular").reset();
  schluesselZeigen((await api("GET", "/api/schluessel")).inhalt);
  return true;
}

beimAbsenden($("sl-formular"), async () => {
  const antwort = await api("PUT", "/api/schluessel", { schluessel: $("sl-schluessel").value });
  if (!antwort.ok) {
    fehlerZeigen($("sl-formular"), antwort.inhalt);
    return;
  }
  fehlerLeeren($("sl-formular"));
  $("sl-formular").reset();
  schluesselZeigen(antwort.inhalt);
  await unterseiteGespeichert($("dialog-schluessel"), "Schlüssel gespeichert.");
});

async function schluesselLoeschen() {
  const ja = await fragen(
    "Schlüssel löschen?",
    "Er wird von diesem Gerät gelöscht. Fotos lesen kann die App erst wieder mit einem neuen Schlüssel.",
    "Löschen"
  );
  if (!ja) return;
  schluesselZeigen((await api("DELETE", "/api/schluessel")).inhalt);
  zeigeMeldung("Schlüssel gelöscht.");
}

// ----- Seite "Daten und Backup" -----

function datenFuellen() {
  backupFehler("");
  return staendeLaden();
}

/** Zeigt in den Einstellungen, wann zuletzt gesichert wurde, und erinnert auf der Seite "Tag" daran. */
function backupZeigen({ letztes, faellig, tage }) {
  const wann = { 0: "Zuletzt heute", 1: "Zuletzt gestern" }[tage] || `Vor ${tage} Tagen`;
  $("es-backup").textContent = letztes ? wann : "Noch kein Backup";
  $("bk-stand").textContent = letztes ? DATUM_OHNE_WOCHENTAG.format(new Date(letztes)) : "Noch keines";
  $("erinnerung").hidden = !faellig;
  $("erinnerung-text").textContent =
    tage === null ? "Du hast noch kein Backup gespeichert." : `Dein letztes Backup ist ${tage} Tage alt.`;
}

/** Hat das Gerät zugesagt, die Daten nicht von selbst zu löschen? */
function dauerhaftZeigen({ zugesagt }) {
  $("bk-dauerhaft").textContent =
    "Dieser Browser sagt nicht zu, die Daten dauerhaft aufzuheben. Speichere deshalb regelmäßig ein Backup.";
  $("bk-dauerhaft").hidden = zugesagt !== false;
}

function backupFehler(text) {
  $("bk-fehler").textContent = text;
  $("bk-fehler").hidden = !text;
}

/** Ohne Teilen-Menü (am Rechner) wird die Datei heruntergeladen. */
function herunterladen(datei) {
  const adresse = URL.createObjectURL(datei);
  const verweis = el("a", { href: adresse, download: datei.name });
  document.body.append(verweis);
  verweis.click();
  verweis.remove();
  setTimeout(() => URL.revokeObjectURL(adresse), 60000);
}

let backupLaeuft = false; // solange das Teilen-Menü offen ist, öffnet sich kein zweites

/** Baut die Backup-Datei und öffnet das Teilen-Menü. Dort lässt sie sich in iCloud Drive ablegen. */
async function backupSpeichern() {
  if (backupLaeuft) return;
  backupLaeuft = true;
  try {
    await backupTeilen();
  } finally {
    backupLaeuft = false;
  }
}

async function backupTeilen() {
  backupFehler("");
  const antwort = await api("POST", "/api/backup/erstellen");
  if (!antwort.ok) {
    zeigeMeldung(antwort.inhalt.fehler, true);
    return;
  }
  const { name, text, erstellt } = antwort.inhalt;
  // Manche Geräte teilen keine Dateien mit der Endung .json. Dann geht dieselbe Datei als .txt.
  const dateien = [
    new File([text], name, { type: "application/json" }),
    new File([text], name.replace(/json$/, "txt"), { type: "text/plain" }),
  ];
  const teilbar = MIT_FINGER && navigator.canShare && dateien.find((datei) => navigator.canShare({ files: [datei] }));
  if (teilbar) {
    try {
      await navigator.share({ files: [teilbar] });
    } catch (fehler) {
      if (fehler.name !== "AbortError") {
        console.error(fehler);
        zeigeMeldung("Das Teilen-Menü ließ sich nicht öffnen. Bitte tippe noch einmal.", true);
      }
      return; // abgebrochen: Das zählt nicht als Backup.
    }
  } else {
    herunterladen(dateien[0]);
  }
  backupZeigen((await api("POST", "/api/backup/gespeichert", { erstellt })).inhalt);
  zeigeMeldung("Backup gespeichert.");
}

const wieViele = (anzahl, eines, viele) => (anzahl === 1 ? `1 ${eines}` : `${anzahl} ${viele}`);
/** Was in einem Backup oder in der App steht. Gewichtseinträge stehen nur dabei, wenn es welche gibt. */
function inhaltText({ lebensmittel, eintraege, gewichte }) {
  if (!gewichte) return `${lebensmittel} Lebensmittel und ${eintraegeText(eintraege)}`;
  return `${lebensmittel} Lebensmittel, ${eintraegeText(eintraege)} und ${wieViele(gewichte, "Gewichtseintrag", "Gewichtseinträge")}`;
}

/** Lädt eine Backup-Datei. Vorher wird sie geprüft, und die App fragt nach. */
async function backupLaden(datei) {
  backupFehler("");
  const imStart = $("dialog-start").open;
  const melden = (text) => (imStart ? fehlerZeigen($("st-formular"), { fehler: text }) : backupFehler(text));
  const text = await datei.text();
  const ansicht = await api("POST", "/api/backup/ansehen", { text });
  if (!ansicht.ok) {
    melden(ansicht.inhalt.fehler);
    return;
  }
  const { erstellt, backup, jetzt } = ansicht.inhalt;
  const vom = `Das Backup vom ${DATUM_LANG.format(new Date(erstellt))} enthält ${inhaltText(backup)}.`;
  const ja = await fragen(
    "Backup laden?",
    jetzt.lebensmittel + jetzt.eintraege + jetzt.gewichte > 0
      ? `${vom} Es ersetzt alles, was jetzt in der App steht: ${inhaltText(jetzt)}, dazu Mahlzeiten und Ziele.`
      : `${vom} Auch deine Mahlzeiten und Ziele kommen daraus.`,
    "Backup laden"
  );
  if (!ja) return;
  const antwort = await api("POST", "/api/backup/laden", { text });
  if (antwort.ok) neuLaden("Backup geladen.");
  else melden(antwort.inhalt.fehler);
}

// ---------------------------------------------------------------------------
// Beim ersten Öffnen: auf den Home-Bildschirm legen, Ziel und Verteilung eingeben
// ---------------------------------------------------------------------------

/** Wartet, bis ein Fenster wieder zu ist. */
const geschlossen = (fenster) =>
  new Promise((weiter) => {
    fenster.addEventListener("close", weiter, { once: true });
  });

/**
 * In Safari selbst hat die App einen anderen Speicher als über das Symbol auf dem Home-Bildschirm.
 * Damit nichts am falschen Ort landet, zeigt sie dort zuerst, wie man sie installiert.
 */
async function installierenZeigen() {
  if (!AM_IPHONE || ALS_APP) return;
  $("dialog-installieren").showModal();
  await geschlossen($("dialog-installieren"));
}

/** Zählt beim ersten Öffnen die drei Prozentwerte zusammen und zeigt, was sie in Gramm ergeben. */
function startwerteAnsehen() {
  const kcal = kcalAus("st-kcal");
  const werte = MAKRO_FELDER.map((feld) => {
    const text = $(`st-${feld}`).value.trim();
    const prozent = /^[0-9]{1,3}$/.test(text) && Number(text) <= 100 ? Number(text) : null;
    $(`st-gramm-${feld}`).textContent =
      kcal === null || prozent === null ? "" : `ergibt ${grammAus(kcal, prozent, feld)} g am Tag`;
    return prozent;
  });
  const summe = werte.includes(null) ? null : werte.reduce((bisher, wert) => bisher + wert, 0);

  let text = "Bitte in alle drei Felder eine ganze Zahl von 0 bis 100 eintragen.";
  if (summe === 100) text = "Zusammen: 100 %. Das passt.";
  else if (summe !== null && summe < 100) text = `Zusammen: ${summe} %. Es fehlen ${100 - summe} %.`;
  else if (summe !== null) text = `Zusammen: ${summe} %. Das sind ${summe - 100} % zu viel.`;
  $("st-summe").textContent = text;
  $("st-summe").classList.toggle("passt", summe === 100);
  $("st-speichern").disabled = summe !== 100;
}

/** Fragt beim allerersten Öffnen nach Kalorienziel und Verteilung. */
async function ersteinrichtung() {
  const { ok, inhalt } = await api("GET", "/api/einrichten");
  if (!ok) zeigeMeldung("Die App kommt gerade nicht an ihren Speicher. Bitte schließ sie und öffne sie noch einmal.", true);
  if (!ok || inhalt.fertig) return;
  for (const makro of einstellungenStand.makros) $(`st-${makro.feld}`).value = makro.prozent;
  startwerteAnsehen();
  fensterOeffnen($("dialog-start"), $("st-kcal"));
  await geschlossen($("dialog-start"));
  await anzeigen();
  await vorausladen();
}

beimAbsenden($("st-formular"), async () => {
  const daten = { kcal: $("st-kcal").value };
  for (const feld of MAKRO_FELDER) daten[feld] = $(`st-${feld}`).value;
  const antwort = await api("POST", "/api/einrichten", daten);
  if (antwort.ok) {
    $("dialog-start").close();
    return;
  }
  fehlerZeigen($("st-formular"), antwort.inhalt);
  if ((antwort.inhalt.felder || {}).summe && !antwort.inhalt.felder.kcal) insFeld($("st-kohlenhydrate"));
});

async function einrichtenSpaeter() {
  const antwort = await api("POST", "/api/einrichten", { spaeter: true });
  if (antwort.ok) $("dialog-start").close();
  else fehlerZeigen($("st-formular"), antwort.inhalt);
}

// ---------------------------------------------------------------------------
// Wieder geöffnet: neuer Tag, aktuelle Daten, neue Version
// ---------------------------------------------------------------------------

let aktiverTag = heute(); // der Tag, an dem die App zuletzt zu sehen war
let letzterTakt = Date.now(); // wann zuletzt nachgesehen wurde (siehe ganz unten)
let zuletztAufgewacht = 0;
let tagWartet = false; // Ein neuer Tag hat begonnen, aber eine Eingabe ist noch offen.
let fassungWartet = false; // Es gibt eine neue Version, aber eine Eingabe ist noch offen.

/** Die Adresse, die zu dem gehört, was gerade zu sehen ist. */
function adresseVonHier() {
  return zeigtTag() ? `#${zustand.seite}/${zustand.datum}` : `#${zustand.seite}`;
}

/** Solange eine Eingabe offen ist, wird nichts neu geladen, was sie überschreiben könnte. */
function eingabeLaeuft() {
  if (oberstesFenster()) return true;
  return zustand.seite === "einstellungen" && Boolean(nebenan()) && getippt(nebenan());
}

/** Die App ist wieder zu sehen, zum Beispiel nach einer Nacht im Hintergrund. */
async function aufgewacht() {
  if (Date.now() - zuletztAufgewacht < 1500) return; // manche Geräte melden es doppelt
  zuletztAufgewacht = Date.now();
  letzterTakt = Date.now();
  if (heute() !== aktiverTag) {
    aktiverTag = heute();
    tagWartet = true;
  }
  if (eingabeLaeuft()) {
    if ($("dialog-hinzufuegen").open) hzTagZeigen();
  } else {
    if (tagWartet) aufHeute();
    await anzeigen();
    await vorausladen();
  }
  fassungPruefen();
  await nachholen();
}

/**
 * Füllt auch die Bereiche, die gerade nicht zu sehen sind. So stehen „Lebensmittel“ und
 * „Einstellungen“ beim Antippen sofort da.
 */
async function vorausladen() {
  try {
    if (!zeigtTag()) await tagLaden(true);
    if (zustand.seite !== "lebensmittel") await lebensmittelLaden(true);
    if (zustand.seite !== "einstellungen") await einstellungenLaden({ voraus: true });
  } catch (fehler) {
    // Dann wird der Bereich eben erst beim Antippen gefüllt.
  }
}

/** Zeigt ab jetzt den heutigen Tag. Der Bereich (zum Beispiel „Lebensmittel“) bleibt. */
function aufHeute() {
  tagWartet = false;
  zustand.datum = heute();
  if (zeigtTag()) adresseSetzen(adresseVonHier());
}

/** Holt nach, was wegen einer offenen Eingabe warten musste: den neuen Tag und die neue Version. */
async function nachholen() {
  if (!(tagWartet || fassungWartet) || eingabeLaeuft() || unterwegs > 0) return;
  if (tagWartet) {
    aufHeute();
    if (!fassungWartet) {
      await anzeigen();
      zeigeMeldung("Ein neuer Tag hat begonnen.");
    }
  }
  if (fassungWartet) fassungUebernehmen();
}

// ----- Neue Versionen -----
//
// Die Dateien der App liegen auf dem Gerät. Darum kümmert sich sw.js im Hintergrund: Es holt eine
// neue Version aus dem Internet und legt sie bereit. Übernommen wird sie, sobald keine Eingabe
// offen ist. Deine Daten liegen woanders und bleiben dabei, wie sie sind.

let dienst = null; // die Verbindung zu sw.js

async function dienstStarten() {
  if (!("serviceWorker" in navigator)) return;
  let vonHierGesteuert = Boolean(navigator.serviceWorker.controller);
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    // Beim allerersten Öffnen übernimmt sw.js nur die Seite, die schon da ist. Danach heißt es: neue Version.
    if (vonHierGesteuert) {
      fassungWartet = true;
      sicher(nachholen)();
    }
    vonHierGesteuert = true;
  });
  dienst = await navigator.serviceWorker.register("sw.js", { updateViaCache: "none" });
  const bereit = () => {
    if (!dienst.waiting || !navigator.serviceWorker.controller) return;
    fassungWartet = true;
    sicher(nachholen)();
  };
  const beobachten = () => {
    const neuer = dienst.installing;
    if (neuer) neuer.addEventListener("statechange", bereit);
  };
  dienst.addEventListener("updatefound", beobachten);
  beobachten();
  bereit();
  await navigator.serviceWorker.ready;
  await versionZeigen();
}

/** Fragt im Internet nach, ob es eine neuere Version gibt. Ohne Internet passiert nichts. */
function fassungPruefen() {
  if (dienst) dienst.update().catch(() => {});
}

/** Lässt die bereitliegende Version übernehmen. Ist das geschehen, wird die Seite neu geladen. */
function fassungUebernehmen() {
  if (dienst && dienst.waiting) dienst.waiting.postMessage("uebernehmen");
  else neuLaden();
}

/** Ganz unten in den Einstellungen steht, welche Version gerade läuft. */
async function versionZeigen() {
  const name = (await caches.keys()).find((eines) => eines.startsWith("ernaehrung-"));
  $("es-version").textContent = name ? `Version ${name.replace("ernaehrung-", "")}` : "";
}

const WEITER = "ernaehrung-weiter";

/** Lädt die Seite neu und bleibt dabei, wo sie gerade ist. `meldung` erscheint danach. */
function neuLaden(meldung = "") {
  fassungWartet = false;
  merkzettel.schreiben("sessionStorage", WEITER, { tag: heute(), meldung });
  location.reload();
}

/**
 * Womit die App beginnt. Das Symbol auf dem Home-Bildschirm merkt sich die Adresse, unter der
 * es angelegt wurde, manchmal samt Datum. Beim Öffnen gilt aber immer der heutige Tag.
 */
function startOrt() {
  const weiter = merkzettel.lesen("sessionStorage", WEITER);
  merkzettel.loeschen("sessionStorage", WEITER);
  if (weiter && weiter.meldung) zeigeMeldung(weiter.meldung);
  if (weiter && weiter.tag === heute()) return; // eben selbst neu geladen
  if (ALS_APP && location.hash) adresseSetzen(location.pathname);
}

// ---------------------------------------------------------------------------
// Angefangene Eingaben merken
// ---------------------------------------------------------------------------
//
// Das iPhone beendet Apps im Hintergrund, wenn es Speicher braucht, und lädt sie beim
// nächsten Öffnen neu. Damit dabei nichts verloren geht, merkt sich das Gerät, welches
// Fenster offen war und was darin stand. Nach dem Speichern oder Abbrechen ist der
// Merkzettel leer. Ein Foto wird nie gemerkt.

const ENTWURF = "ernaehrung-entwurf";
const ENTWURF_HOECHSTENS = 36 * 60 * 60 * 1000; // älter wird nicht wieder geöffnet
let entwurfUhr = null;
let entwurfWartet = true; // Beim Start ist noch nachzusehen, ob es einen gibt.
let entwurfWirdGeholt = false;
let eingabeAngefangen = false; // Wurde in einem offenen Fenster schon etwas getippt oder gewählt?

function entwurfMerken() {
  clearTimeout(entwurfUhr);
  if (entwurfWartet) return;
  // Was am Rechner neben der Liste der Einstellungen steht, zählt nur, wenn darin etwas getippt ist.
  const fenster = [...document.querySelectorAll("dialog[open]:not([data-ohne-entwurf])")].filter(
    (eines) => !eines.classList.contains("daneben") || (zustand.seite === "einstellungen" && getippt(eines))
  );
  if (fenster.length === 0) eingabeAngefangen = false;
  if (!eingabeAngefangen) {
    merkzettel.loeschen("localStorage", ENTWURF); // auch ein leeres Fenster ist es nicht wert
    return;
  }
  const felder = {};
  for (const eines of fenster) {
    felder[eines.id] = {};
    for (const eingabe of eines.querySelectorAll("input")) {
      if (eingabe.type === "file" || (eingabe.type === "radio" && !eingabe.checked)) continue;
      felder[eines.id][eingabe.name || eingabe.id] = wertVon(eingabe);
    }
  }
  merkzettel.schreiben("localStorage", ENTWURF, {
    zeit: Date.now(),
    heute: hzGeoeffnetAm && $("dialog-hinzufuegen").open ? hzGeoeffnetAm : heute(),
    seite: zustand.seite,
    datum: zustand.datum,
    unterseite,
    felder,
    hzMahlzeit: hzMahlzeit && hzMahlzeit.id,
    hzLebensmittel: hzLebensmittel && hzLebensmittel.id,
    lmBearbeiteId,
    lmFuerMahlzeit,
    fotoLaeuft,
    mgEintrag: mgEintrag && mgEintrag.id,
    nmMahlzeit: nmMahlzeit && nmMahlzeit.id,
  });
}

/** Nach dem Start: Öffnet das Fenster wieder, in dem zuletzt etwas angefangen war. */
async function entwurfHolen() {
  if (!entwurfWartet || entwurfWirdGeholt || eingabeLaeuft()) return;
  entwurfWirdGeholt = true;
  try {
    await entwurfAufnehmen();
  } finally {
    entwurfWirdGeholt = false;
  }
}

async function entwurfAufnehmen() {
  const entwurf = merkzettel.lesen("localStorage", ENTWURF);
  if (!entwurf || Date.now() - entwurf.zeit > ENTWURF_HOECHSTENS) {
    entwurfWartet = false;
    entwurfMerken(); // räumt einen alten Merkzettel weg
    return;
  }
  // Dieselbe Ansicht wie vorher, denn das Fenster gehört zu diesem Tag.
  zustand.seite = entwurf.seite;
  zustand.datum = istDatum(entwurf.datum) ? entwurf.datum : heute();
  if (entwurf.unterseite in UNTERSEITEN) unterseite = entwurf.unterseite;
  adresseSetzen(adresseVonHier());
  await anzeigen();
  if (entwurf.heute !== heute()) tagWartet = true; // danach geht es mit dem neuen Tag weiter
  eingabeAngefangen = true;
  try {
    await entwurfOeffnen(entwurf);
  } finally {
    entwurfWartet = false;
    entwurfMerken();
  }
}

async function entwurfOeffnen(entwurf) {
  const felder = entwurf.felder || {};
  const fuellen = (fenster, namen) => {
    for (const name of namen) {
      const wert = (felder[fenster] || {})[name];
      const eingabe = $(fenster).querySelector(`input[name="${name}"]:not([type="radio"])`);
      if (eingabe && wert !== undefined) eingabe.value = wert;
    }
  };
  const lebensmittelMit = async (nummer) => {
    const antwort = await api("GET", "/api/lebensmittel?suche=");
    return (antwort.inhalt.lebensmittel || []).find((eines) => eines.id === nummer) || null;
  };

  if (felder["dialog-ziele"]) {
    await unterseiteOeffnen("ziele");
    fuellen("dialog-ziele", ["kcal", ...MAKRO_FELDER, ...GRENZEN_FELDER, "faktor_fett", "faktor_eiweiss", "gramm_fett", "gramm_eiweiss"]);
    // Ein Merkzettel aus einer älteren Version kennt diese Wahl noch nicht. Dann bleibt gewählt, was gespeichert ist.
    const gemerkt = felder["dialog-ziele"].modus;
    if (gemerkt === "prozent" || gemerkt === "gewicht") {
      for (const knopf of $("tz-formular").elements.modus) knopf.checked = knopf.value === gemerkt;
    }
    zieleAnsehen();
    if (felder["dialog-raeder"]) {
      raederOeffnen();
      for (const feld of MAKRO_FELDER) raeder[feld].drehenZu(Number(felder["dialog-raeder"][feld]));
    }
  }
  const hzZuletzt = tagStand && tagStand.mahlzeiten.find((mahlzeit) => mahlzeit.id === entwurf.hzMahlzeit);
  if (felder["dialog-hinzufuegen"] && hzZuletzt) {
    hinzufuegenOeffnen(hzZuletzt);
    hzGeoeffnetAm = entwurf.heute;
    hzTagZeigen();
    const gewaehlt = entwurf.hzLebensmittel ? await lebensmittelMit(entwurf.hzLebensmittel) : null;
    if (gewaehlt) {
      hzSchritt(gewaehlt);
      fuellen("dialog-hinzufuegen", ["menge"]);
    } else if (felder["dialog-hinzufuegen"]["hz-suche"]) {
      $("hz-suche").value = felder["dialog-hinzufuegen"]["hz-suche"];
      await hzSuchen();
    }
  }
  if (felder["dialog-lebensmittel"]) {
    const bearbeitet = entwurf.lmBearbeiteId ? await lebensmittelMit(entwurf.lmBearbeiteId) : null;
    if (!entwurf.lmBearbeiteId || bearbeitet) {
      lebensmittelFenster(bearbeitet, entwurf.lmFuerMahlzeit);
      fuellen("dialog-lebensmittel", ["name", ...SPALTEN.map((spalte) => spalte.feld)]);
      const basis = felder["dialog-lebensmittel"].basis;
      for (const knopf of $("lm-formular").elements.basis) knopf.checked = knopf.value === basis;
      basisTitelSetzen();
      if (entwurf.fotoLaeuft) {
        fotoStand(
          "Das iPhone hat die App zwischendurch neu geladen, dabei ging das Foto verloren. Bitte nimm es noch einmal auf.",
          "achtung"
        );
      }
    }
  }
  if (felder["dialog-menge"] && tagStand) {
    const eintrag = tagStand.mahlzeiten
      .flatMap((mahlzeit) => mahlzeit.eintraege)
      .find((einer) => einer.id === entwurf.mgEintrag);
    if (eintrag) {
      mengeOeffnen(eintrag);
      fuellen("dialog-menge", ["menge"]);
      await mengeAnsehen();
    }
  }
  if (felder["dialog-mahlzeiten"]) await mahlzeitenOeffnen();
  if (felder["dialog-name"] && $("dialog-mahlzeiten").open) {
    const mahlzeit = mzListe.find((eine) => eine.id === entwurf.nmMahlzeit) || null;
    if (mahlzeit || !entwurf.nmMahlzeit) {
      nameOeffnen(mahlzeit);
      fuellen("dialog-name", ["name"]);
    }
  }
}

// ---------------------------------------------------------------------------
// Bildschirmtastatur: Feld und Speichern-Knopf bleiben sichtbar
// ---------------------------------------------------------------------------
//
// Am iPhone legt sich die Tastatur einfach über die Seite. Darum misst die App, welcher Teil
// frei bleibt, und gibt ihn an stil.css weiter: Die Fenster stehen dann genau dort.

const TASTATUR = "ernaehrung-tastatur"; // so hoch war die Zahlentastatur auf diesem Gerät zuletzt
let tastaturUhr = null; // läuft, solange die Tastatur erwartet wird, aber noch nicht da ist

/** oben, unten: wie viele Pixel am oberen und unteren Rand gerade nicht zu sehen sind. */
function sichtAnwenden(oben, unten) {
  const wurzel = document.documentElement;
  const warOffen = wurzel.classList.contains("tastatur");
  // Weniger ist keine Tastatur, sondern zum Beispiel eine Leiste des Browsers. Es zählt beides zusammen:
  // Für ein Feld weit unten schiebt das iPhone alles nach oben. Dann fehlt oben etwas und unten nicht.
  const offen = oben + unten > 120;
  if (!offen && !warOffen) return; // Alles bleibt, wie es ist. Beim Scrollen kommt das ständig vor.
  wurzel.classList.toggle("tastatur", offen);
  wurzel.style.setProperty("--sicht-oben", offen ? `${Math.round(oben)}px` : "0px");
  wurzel.style.setProperty("--sicht-unten", offen ? `${Math.round(unten)}px` : "0px");
  if (offen) feldFreihalten();
  // Nach dem Schließen lässt iOS die feste Leiste manchmal zu hoch stehen. Das rückt sie zurecht.
  else if (warOffen) window.scrollTo(window.scrollX, window.scrollY);
}

function sichtMessen() {
  const sicht = window.visualViewport;
  if (!sicht || sicht.scale > 1.05) {
    sichtAnwenden(0, 0); // mit zwei Fingern vergrößert: Dann bleibt alles, wo es ist.
    return;
  }
  // Eine Tastatur macht den sichtbaren Teil niedriger. Zieht man die Seite über ihren Rand hinaus, wird er nur
  // verschoben und gleitet danach zurück: Dabei darf sich nichts ändern, sonst ruckelt es.
  const verdeckt = Math.max(0, document.documentElement.clientHeight - sicht.height);
  const oben = Math.min(verdeckt, Math.max(0, sicht.offsetTop));
  const unten = verdeckt - oben;
  if (verdeckt > 120) {
    clearTimeout(tastaturUhr);
    tastaturUhr = null;
    const feld = document.activeElement;
    if (feld && feld.inputMode === "decimal") merkzettel.schreiben("localStorage", TASTATUR, Math.round(verdeckt));
  } else if (tastaturUhr) {
    return; // Sie ist noch unterwegs.
  }
  sichtAnwenden(oben, unten);
}

/**
 * Gleich geht die Tastatur auf. Die Fläche steht dann von Anfang an dort, wo sie hingehört. Stünde sie
 * erst ganz unten, würde das iPhone die Seite dahinter hochschieben, um das Feld zu zeigen.
 */
function tastaturErwarten() {
  if (!MIT_FINGER || !window.visualViewport || document.documentElement.classList.contains("tastatur")) return;
  clearTimeout(tastaturUhr);
  tastaturUhr = setTimeout(() => {
    tastaturUhr = null;
    sichtMessen(); // Kam keine, etwa weil eine echte Tastatur angeschlossen ist, rückt alles zurück.
  }, 900);
  const hoehe = merkzettel.lesen("localStorage", TASTATUR) || document.documentElement.clientHeight * 0.4;
  sichtAnwenden(0, hoehe);
}

/**
 * Nach dem Speichern eines neuen Lebensmittels geht es mit der Menge weiter, und dort soll die Tastatur
 * gleich offen sein. Das iPhone öffnet sie aber nur, wenn direkt beim Antippen ein Feld aktiv wird. Bis
 * das Feld für die Menge da ist, hält sie deshalb ein unsichtbares offen.
 */
function tastaturHalten() {
  if (MIT_FINGER) $("lm-tastatur").focus({ preventScroll: true });
}

/** Rückt das Feld, in das gerade getippt wird, in den freien Bereich zwischen oberer Leiste und Tastatur. */
function feldFreihalten() {
  const feld = document.activeElement;
  if (!feld || feld.tagName !== "INPUT" || feld.classList.contains("tastatur-halter")) return;
  if (!document.documentElement.classList.contains("tastatur")) return;
  const inhalt = feld.closest(".fensterinhalt");
  if (inhalt) {
    const zeile = (feld.closest(".feld, .hz-suchfeld") || feld).getBoundingClientRect();
    const rahmen = inhalt.getBoundingClientRect();
    if (feld.type === "search") {
      inhalt.scrollTop += zeile.top - rahmen.top; // ganz nach oben, damit darunter Platz für die Treffer ist
      return;
    }
    const luft = Math.max(0, Math.min(56, (rahmen.height - zeile.height) / 2)); // so ist auch die nächste Zeile zu sehen
    if (zeile.bottom + luft > rahmen.bottom) inhalt.scrollTop += zeile.bottom + luft - rahmen.bottom;
    else if (zeile.top - luft < rahmen.top) inhalt.scrollTop -= rahmen.top + luft - zeile.top;
    return;
  }
  if (feld.closest("dialog")) return; // Die Fläche für die Menge sitzt schon über der Tastatur.
  const platz = feld.getBoundingClientRect();
  const verdeckt = parseFloat(document.documentElement.style.getPropertyValue("--sicht-unten")) || 0;
  const unten = document.documentElement.clientHeight - verdeckt - 10;
  if (platz.bottom > unten) window.scrollBy(0, platz.bottom - unten);
}

// ---------------------------------------------------------------------------
// Körpergewicht: eintragen, Verlauf ansehen, Einträge ändern und entfernen
// ---------------------------------------------------------------------------

let gewichtStand = null; // der letzte Eintrag und ob für heute schon einer da ist (siehe "/api/gewicht")

/** Holt den neuesten Stand und schreibt ihn hinter den Punkt "Gewicht" in den Einstellungen. Ergebnis: ob das geklappt hat. */
async function gewichtStandLaden() {
  const antwort = await api("GET", "/api/gewicht");
  if (!antwort.ok) return false;
  gewichtStand = antwort.inhalt;
  const { letzter } = gewichtStand;
  $("es-gewicht").textContent = letzter ? `${letzter.kg} kg` : "Noch kein Eintrag";
  return true;
}

/** Nach jeder Änderung am Gewicht zeigt alles, was davon abhängt, den neuen Stand. */
async function gewichtGeaendert() {
  await gewichtStandLaden();
  if ($("dialog-gewicht").open) await gewichtLaden();
  if ($("dialog-ziele").open) await empfehlungAnsehen();
  await tagLaden(true); // Unter "Tag" steht die Zeile "Gewicht eintragen" nur, solange für heute nichts eingetragen ist.
}

// ----- Fläche: Gewicht eintragen oder ändern -----

let wgBisher = null; // der Tag des Eintrags, der geändert wird. null: Es ist ein neuer.
let wgAnfrage = 0; // laufende Nummer: Nur die neueste Anfrage darf den Hinweis ändern.

/** Öffnet die Fläche: für heute mit dem letzten Wert, oder mit einem Eintrag zum Ändern. Der Wert ist markiert. */
function wiegenOeffnen(eintrag = null) {
  const letzter = gewichtStand && gewichtStand.letzter;
  wgBisher = eintrag ? eintrag.datum : null;
  $("wg-titel").textContent = eintrag ? "Gewicht ändern" : "Gewicht eintragen";
  fehlerLeeren($("wg-formular"));
  $("wg-kg").value = eintrag ? eintrag.kg : letzter ? letzter.kg : "";
  $("wg-datum").max = heute(); // Ein Tag in der Zukunft lässt sich nicht wählen.
  $("wg-datum").value = eintrag ? eintrag.datum : heute();
  $("wg-hinweis").hidden = true;
  wgAnfrage += 1;
  tastaturErwarten();
  fensterOeffnen($("dialog-wiegen"));
  insFeld($("wg-kg")); // wie bei der Menge: Die Tastatur geht sofort auf, und die erste Ziffer ersetzt den Wert.
  sicher(wiegenAnsehen)();
}

/** Je Tag gibt es einen Eintrag. Steht für den gewählten Tag schon einer da, sagt die Fläche das: Speichern ändert ihn. */
async function wiegenAnsehen() {
  const datum = $("wg-datum").value;
  const nummer = ++wgAnfrage;
  let text = "";
  if (istDatum(datum) && datum !== wgBisher) {
    const antwort = await api("GET", `/api/gewicht/${datum}`);
    if (nummer !== wgAnfrage) return;
    if (antwort.ok && antwort.inhalt.kg !== null) {
      text = `Für diesen Tag stehen schon ${antwort.inhalt.kg} kg da. Speichern ändert den Eintrag.`;
    }
  }
  textSetzen($("wg-hinweis"), text);
  $("wg-hinweis").hidden = text === "";
}

beimAbsenden($("wg-formular"), async () => {
  const datum = $("wg-datum").value;
  if (!istDatum(datum)) {
    fehlerZeigen($("wg-formular"), { felder: { datum: "Bitte ein Datum wählen." } });
    return;
  }
  const antwort = await api("PUT", `/api/gewicht/${datum}`, { kg: $("wg-kg").value, bisher: wgBisher });
  if (!antwort.ok) {
    fehlerZeigen($("wg-formular"), antwort.inhalt);
    return;
  }
  $("dialog-wiegen").close();
  // Auf der Seite "Gewicht" sieht man den neuen Eintrag sofort. Sonst sagt es eine kurze Meldung.
  if (!$("dialog-gewicht").open && !$("dialog-ziele").open) zeigeMeldung("Gewicht gespeichert.");
  await gewichtGeaendert();
});

// ----- Seite "Gewicht": Zeitraum, drei Zahlen, Diagramm und die Liste der Einträge -----

const ZEITRAUM = "ernaehrung-gewicht-zeitraum"; // welcher Zeitraum zuletzt gewählt war, nur auf diesem Gerät
const ZEITRAEUME = ["1M", "3M", "6M", "1J", "alles"];
const DATUM_ABLESEN = new Intl.DateTimeFormat("de-DE", { weekday: "short", day: "numeric", month: "short", year: "numeric" });
let gwVerlauf = null; // was die App zuletzt zum Verlauf geliefert hat
let gwGewaehlt = null; // welcher Punkt im Diagramm gerade abgelesen wird: seine Stelle in gwVerlauf.punkte
let gwAnfrage = 0; // laufende Nummer: Nur die neueste Anfrage darf die Seite ändern.

function gewaehlterZeitraum() {
  const gemerkt = merkzettel.lesen("localStorage", ZEITRAUM);
  return ZEITRAEUME.includes(gemerkt) ? gemerkt : "3M";
}

/** Holt den Verlauf für den gewählten Zeitraum und zeigt ihn. Ergebnis: ob das geklappt hat. */
async function gewichtLaden() {
  const nummer = ++gwAnfrage;
  const antwort = await api("GET", `/api/gewicht/verlauf/${gewaehlterZeitraum()}`);
  if (nummer !== gwAnfrage) return true; // eine neuere Anfrage ist schon unterwegs
  if (!antwort.ok) return false;
  gwVerlauf = antwort.inhalt;
  gwGewaehlt = null;
  gewichtZeigen();
  return true;
}

/** Füllt die Seite, bevor sie aufgeht. */
async function gewichtFuellen() {
  const geklappt = (await gewichtStandLaden()) && (await gewichtLaden());
  if (!geklappt) zeigeMeldung("Das Gewicht konnte nicht geladen werden.", true);
  return geklappt;
}

function gewichtZeigen() {
  const { zeitraum, start, aktuell, unterschied, punkte, eintraege } = gwVerlauf;
  for (const knopf of $("gw-zeitraum").children) {
    knopf.setAttribute("aria-pressed", String(knopf.dataset.zeitraum === zeitraum));
  }
  // Start, Aktuell und Unterschied: alle in derselben Farbe. Mehr oder weniger wird nicht gewertet.
  const zahl = (feld, text) => {
    $(feld).replaceChildren(...(text === null ? ["–"] : [text, el("span", { klasse: "gw-kg-klein", text: " kg" })]));
  };
  zahl("gw-start", start && start.kg);
  zahl("gw-aktuell", aktuell && aktuell.kg);
  zahl("gw-unterschied", unterschied);

  let leer = "";
  if (eintraege.length === 0) leer = "Noch kein Gewicht eingetragen. Das Plus oben rechts trägt das erste ein.";
  else if (punkte.length === 0) leer = "In diesem Zeitraum gibt es keine Einträge.";
  textSetzen($("gw-leer"), leer);
  $("gw-leer").hidden = leer === "";
  $("gw-bild").hidden = leer !== "";
  $("gw-ablesen").hidden = leer !== "";
  ablesenZeigen();
  diagrammZeichnen();

  $("gw-block-eintraege").hidden = eintraege.length === 0;
  $("gw-eintraege").hidden = eintraege.length === 0;
  $("gw-eintraege").replaceChildren(el("ul", { klasse: "zeilen" }, ...eintraege.map(gewichtZeile)));
  wisch = null; // Die Zeilen sind neu, und alle sind zu.
  offeneZeile = null;
}

/** Ein Eintrag: Tag und Gewicht. Antippen öffnet die Fläche zum Ändern. Nach links gewischt kommt "Entfernen" zum Vorschein. */
function gewichtZeile(eintrag) {
  const knopf = el(
    "button",
    { type: "button", klasse: "zeilenkopf eintrag", "aria-haspopup": "dialog", onclick: () => wiegenOeffnen(eintrag) },
    el("span", { klasse: "gw-tag", text: datumLang(eintrag.datum) }),
    el("span", { klasse: "gw-kg", text: `${eintrag.kg} kg` })
  );
  const weg = el(
    "button",
    {
      type: "button",
      klasse: "wisch-weg",
      tabindex: "-1",
      "aria-label": `Gewicht vom ${datumLang(eintrag.datum)} entfernen`,
      onclick: () => sicher(gewichtEntfernen)(eintrag, zeile),
    },
    el("span", { text: "Entfernen" })
  );
  const zeile = el("li", { klasse: "zeile" }, el("div", { klasse: "wisch" }, knopf, weg));
  return zeile;
}

/** Entfernt den Eintrag ohne Rückfrage. Dafür lässt er sich gleich danach zurückholen, wie bei den Einträgen unter "Tag". */
async function gewichtEntfernen(eintrag, zeile) {
  const kachel = $("gw-eintraege");
  const hoehe = kachel.offsetHeight;
  const platz = [...zeile.parentElement.children].indexOf(zeile);
  const zurueckholen = () => {
    zeile.inert = false;
    zeile.firstElementChild.classList.remove("weit");
    zeileSchieben(zeile.firstElementChild, 0);
  };
  zeile.inert = true; // Ein zweites Antippen zählt nicht mehr.
  offeneZeile = null;
  zeileSchieben(zeile.firstElementChild, "-100%");
  let antwort;
  try {
    const hinaus = new Promise((weiter) => setTimeout(weiter, OHNE_BEWEGUNG.matches ? 0 : GLEITEN_MS));
    [antwort] = await Promise.all([api("DELETE", `/api/gewicht/${eintrag.datum}`), hinaus]);
  } catch (fehler) {
    zurueckholen();
    throw fehler;
  }
  if (!antwort.ok) {
    zurueckholen();
    zeigeMeldung(antwort.inhalt.fehler || "Das hat nicht geklappt.", true);
    return;
  }
  await gewichtGeaendert();
  if (!zeile.isConnected && !kachel.hidden) lueckeSchliessen(zeile, platz, kachel, hoehe - kachel.offsetHeight);
  const text = `Gewicht vom ${DATUM_OHNE_WOCHENTAG.format(ausText(eintrag.datum))} entfernt.`;
  rueckgaengigAnbieten(text, "/api/gewicht/zuruecklegen", { eintrag: antwort.inhalt.eintrag }, gewichtGeaendert);
}

// ----- Das Diagramm -----
//
// Die Tageswerte sind blasse Punkte, der Durchschnitt aus 7 Tagen ist die grüne Linie. Was wo steht, rechnet
// rechnen.js aus (gewichtsVerlauf). Hier wird es nur auf die Breite des Bildschirms übertragen und gezeichnet.

const BILD_NETZ = "http://www.w3.org/2000/svg";
const BILD_HOCH = 210; // so hoch ist das Diagramm in Pixeln
const BILD_RAND = { links: 38, rechts: 10, oben: 10, unten: 26 }; // Platz für die Zahlen links und die Daten unten
let gwMasse = null; // wie das Diagramm zuletzt gezeichnet wurde: seine Breite und wie aus Tag und Gewicht ein Ort wird

function bildteil(art, eigenschaften, ...kinder) {
  const teil = document.createElementNS(BILD_NETZ, art);
  for (const [name, wert] of Object.entries(eigenschaften || {})) {
    if (name === "text") teil.textContent = wert;
    else teil.setAttribute(name, wert);
  }
  teil.append(...kinder);
  return teil;
}

function diagrammZeichnen() {
  const halter = $("gw-bild");
  const breit = Math.round(halter.clientWidth);
  if (!gwVerlauf || gwVerlauf.punkte.length === 0 || breit < 120) {
    halter.replaceChildren(); // nichts zu zeigen, oder die Seite ist noch nicht zu sehen
    gwMasse = null;
    return;
  }
  const { punkte, linien, achse, zeiten, tage } = gwVerlauf;
  const [links, rechts, oben, unten] = [BILD_RAND.links, breit - BILD_RAND.rechts, BILD_RAND.oben, BILD_HOCH - BILD_RAND.unten];
  const spanne = Math.max(1, tage[1] - tage[0]);
  const auf = (zahl) => Math.round(zahl * 10) / 10;
  const x = (tag) => auf(links + ((tag - tage[0]) / spanne) * (rechts - links));
  const y = (kg) => auf(unten - ((kg - achse.von) / (achse.bis - achse.von)) * (unten - oben));
  gwMasse = { breit, x, y, tagBei: (ort) => tage[0] + ((ort - links) / (rechts - links)) * spanne, oben, unten };

  const netz = bildteil("g", { class: "gw-netz" });
  for (const strich of achse.striche) {
    netz.append(
      bildteil("line", { x1: links, x2: rechts, y1: y(strich.kg), y2: y(strich.kg) }),
      bildteil("text", { x: links - 8, y: y(strich.kg), dy: "0.35em", "text-anchor": "end", text: strich.text })
    );
  }
  const daten = []; // die Daten unter der Zeitachse, von links nach rechts
  for (const strich of zeiten) {
    const ort = x(strich.tag);
    // Ganz am Rand steht das Datum nicht mittig unter seinem Strich, sonst ragte es hinaus.
    let anker = "middle";
    if (ort < links + 28) anker = "start";
    else if (ort > rechts - 28) anker = "end";
    const text = bildteil("text", { x: ort, y: BILD_HOCH - 6, "text-anchor": anker, text: strich.text });
    daten.push({ text, ort, anker });
    netz.append(bildteil("line", { x1: ort, x2: ort, y1: unten, y2: unten + 4 }), text);
  }

  const radius = punkte.length > 250 ? 1.5 : 2.2;
  const tageswerte = bildteil("g", { class: "gw-punkte" }, ...punkte.map((punkt) => bildteil("circle", { cx: x(punkt.tag), cy: y(punkt.kg), r: radius })));
  // Die Linie verbindet nur, was höchstens 7 Tage auseinanderliegt. Ein einzelner Eintrag ist ein einzelner Punkt.
  const schnitt = bildteil("g", { class: "gw-schnitt" });
  for (const stueck of linien) {
    if (stueck.length === 1) {
      schnitt.append(bildteil("circle", { class: "gw-einzeln", cx: x(punkte[stueck[0]].tag), cy: y(punkte[stueck[0]].schnitt), r: 3.5 }));
    } else {
      const weg = stueck.map((stelle, nummer) => `${nummer ? "L" : "M"}${x(punkte[stelle].tag)} ${y(punkte[stelle].schnitt)}`).join("");
      schnitt.append(bildteil("path", { class: "gw-linie", d: weg }));
    }
  }
  const zeiger = bildteil(
    "g",
    { class: "gw-zeiger", id: "gw-zeiger", visibility: "hidden" },
    bildteil("line", { y1: oben, y2: unten }),
    bildteil("circle", { class: "gw-zeiger-tag", r: 4.5 }),
    bildteil("circle", { class: "gw-zeiger-schnitt", r: 4.5 })
  );
  const von = DATUM_OHNE_WOCHENTAG.format(ausText(punkte[0].datum));
  const bis = DATUM_OHNE_WOCHENTAG.format(ausText(punkte[punkte.length - 1].datum));
  const bild = bildteil(
    "svg",
    { viewBox: `0 0 ${breit} ${BILD_HOCH}`, width: breit, height: BILD_HOCH, role: "img", "aria-label": `Gewicht vom ${von} bis ${bis}. Die einzelnen Werte stehen in der Liste darunter.` },
    netz,
    tageswerte,
    schnitt,
    zeiger
  );
  halter.replaceChildren(bild);
  datenLichten(daten); // erst jetzt: Wie breit ein Datum ist, steht erst fest, wenn es auf der Seite steht.
  zeigerSetzen();
}

const DATEN_ABSTAND = 8; // so viele Pixel bleiben zwischen zwei Daten unter der Zeitachse mindestens frei

/**
 * Zwei Daten unter der Zeitachse dürfen nicht ineinanderlaufen. Wie viel Platz sie brauchen, hängt von der Breite des
 * Bildschirms und von der Schrift ab, darum wird hier nachgemessen. Wo ein Datum wegbleibt, bleibt sein Strich stehen.
 */
function datenLichten(daten) {
  for (const eines of daten) eines.breite = eines.text.getComputedTextLength();
  // Passen sie nicht nebeneinander, bleibt nur jedes zweite stehen, vom neuesten aus gezählt. So bleiben die Abstände gleich.
  const passen = (links, rechts) => rechts.ort - links.ort - (links.breite + rechts.breite) / 2 >= DATEN_ABSTAND;
  let stehen = daten;
  while (stehen.some((eines, stelle) => stelle > 0 && !passen(stehen[stelle - 1], eines))) {
    const letzte = stehen.length - 1;
    stehen = stehen.filter((_, stelle) => (letzte - stelle) % 2 === 0);
  }
  // Ganz am Rand steht ein Datum nicht mittig unter seinem Strich und rückt dem Nachbarn entgegen. Kommt es ihm dabei
  // zu nahe, bleibt es weg.
  const beginn = (eines) => eines.ort - { start: 0, middle: eines.breite / 2, end: eines.breite }[eines.anker];
  const zuNah = (links, rechts) => beginn(rechts) - (beginn(links) + links.breite) < DATEN_ABSTAND;
  if (stehen.length > 1 && stehen[0].anker === "start" && zuNah(stehen[0], stehen[1])) stehen = stehen.slice(1);
  const letzte = stehen.length - 1;
  if (letzte > 0 && stehen[letzte].anker === "end" && zuNah(stehen[letzte - 1], stehen[letzte])) stehen = stehen.slice(0, -1);
  for (const eines of daten) {
    if (!stehen.includes(eines)) eines.text.remove();
  }
}

/** Stellt den Strich und die beiden hervorgehobenen Punkte auf den Eintrag, der gerade abgelesen wird. */
function zeigerSetzen() {
  const zeiger = $("gw-zeiger");
  if (!zeiger || !gwMasse) return;
  const punkt = gwGewaehlt === null ? null : gwVerlauf.punkte[gwGewaehlt];
  zeiger.setAttribute("visibility", punkt ? "visible" : "hidden");
  if (!punkt) return;
  const [strich, tag, schnitt] = zeiger.children;
  const ort = gwMasse.x(punkt.tag);
  strich.setAttribute("x1", ort);
  strich.setAttribute("x2", ort);
  tag.setAttribute("cx", ort);
  tag.setAttribute("cy", gwMasse.y(punkt.kg));
  schnitt.setAttribute("cx", ort);
  schnitt.setAttribute("cy", gwMasse.y(punkt.schnitt));
}

/**
 * Die Zeile über dem Diagramm. Solange nichts angetippt ist, erklärt sie Punkte und Linie. Sonst stehen dort das
 * Datum und die beiden Werte des angetippten Tages, mit denselben Zeichen davor.
 */
function ablesenZeigen() {
  const punkt = gwVerlauf && gwGewaehlt !== null ? gwVerlauf.punkte[gwGewaehlt] : null;
  const zeichenFuer = (art) => el("span", { klasse: `gw-zeichen ${art}`, "aria-hidden": "true" });
  const teile = punkt
    ? [
        el("span", { klasse: "gw-ablesen-tag", text: DATUM_ABLESEN.format(ausText(punkt.datum)) }),
        el("span", {}, zeichenFuer("tageswert"), el("b", { text: `${punkt.kg_text} kg` })),
        el("span", {}, zeichenFuer("schnitt"), el("span", { klasse: "nur-vorlesen", text: "Durchschnitt aus 7 Tagen: " }), `${punkt.schnitt_text} kg`),
      ]
    : [el("span", {}, zeichenFuer("tageswert"), "Tageswert"), el("span", {}, zeichenFuer("schnitt"), "Durchschnitt aus 7 Tagen")];
  $("gw-ablesen").replaceChildren(...teile);
}

/** Der Eintrag, der dieser Stelle auf dem Bildschirm am nächsten liegt: seine Stelle in der Liste der Punkte. */
function punktBei(ort) {
  const { punkte } = gwVerlauf;
  const tag = gwMasse.tagBei(ort - $("gw-bild").getBoundingClientRect().left);
  let [von, bis] = [0, punkte.length - 1];
  while (bis - von > 1) {
    const mitte = Math.floor((von + bis) / 2);
    if (punkte[mitte].tag < tag) von = mitte;
    else bis = mitte;
  }
  return Math.abs(punkte[von].tag - tag) <= Math.abs(punkte[bis].tag - tag) ? von : bis;
}

// Tippen oder Ziehen auf dem Diagramm zeigt Datum und Wert. Nach oben und unten scrollt die Seite dabei wie immer
// (siehe touch-action in stil.css).
let gwLiegtAuf = false;

function diagrammAblesen(ereignis) {
  if (!gwMasse || !ereignis.isPrimary) return;
  const stelle = punktBei(ereignis.clientX);
  if (stelle === gwGewaehlt) return;
  gwGewaehlt = stelle;
  zeigerSetzen();
  ablesenZeigen();
}

$("gw-bild").addEventListener("pointerdown", (ereignis) => {
  gwLiegtAuf = true;
  diagrammAblesen(ereignis);
});
$("gw-bild").addEventListener("pointermove", (ereignis) => {
  if (gwLiegtAuf || ereignis.pointerType === "mouse") diagrammAblesen(ereignis);
});
for (const art of ["pointerup", "pointercancel", "pointerleave"]) {
  $("gw-bild").addEventListener(art, () => {
    gwLiegtAuf = false;
  });
}

// Wird die Seite breiter oder schmaler (oder geht sie gerade erst auf), passt sich das Diagramm an.
if (window.ResizeObserver) {
  new ResizeObserver(() => {
    if (!gwMasse || gwMasse.breit !== Math.round($("gw-bild").clientWidth)) diagrammZeichnen();
  }).observe($("gw-bild"));
}

for (const knopf of $("gw-zeitraum").children) {
  knopf.addEventListener(
    "click",
    sicher(async () => {
      merkzettel.schreiben("localStorage", ZEITRAUM, knopf.dataset.zeitraum);
      await gewichtLaden();
    })
  );
}
$("gw-neu").addEventListener("click", () => wiegenOeffnen());
$("gewicht-eintragen").addEventListener("click", () => wiegenOeffnen());
for (const art of ["input", "change"]) $("wg-datum").addEventListener(art, sicher(wiegenAnsehen));

// ----- Seite "Tagesziele": die Makros nach Körpergewicht -----
//
// Fett und Eiweiß sind Gewicht mal Faktor, die Kohlenhydrate bekommen, was vom Kalorienziel bleibt. Die Empfehlung
// rechnet rechnen.js aus. Zum Ziel wird sie erst mit "Übernehmen" und danach "Speichern".

let tzEmpfehlung = null; // was die App zuletzt zur Empfehlung geliefert hat
let tzAnfrage = 0; // laufende Nummer: Nur die neueste Anfrage darf die Seite ändern.

const nachKoerpergewicht = () => auswahlWert($("tz-formular"), "modus") === "gewicht";

/** Fragt die Empfehlung für das ab, was gerade in den Feldern steht, und zeigt sie. */
async function empfehlungAnsehen() {
  const nummer = ++tzAnfrage;
  const antwort = await api("POST", "/api/makro-empfehlung", {
    kcal: wertVon($("tz-kcal")),
    faktor_fett: wertVon($("tz-faktor-fett")),
    faktor_eiweiss: wertVon($("tz-faktor-eiweiss")),
    gramm_fett: $("tz-gramm-ziel-fett").value,
    gramm_eiweiss: $("tz-gramm-ziel-eiweiss").value,
  });
  if (nummer !== tzAnfrage || !antwort.ok) return;
  tzEmpfehlung = antwort.inhalt;
  empfehlungZeigen();
}

function empfehlungZeigen() {
  const { grundlage, empfehlung, ziel, neu, hinweis, kcal, faktoren_lesbar: lesbar } = tzEmpfehlung;
  $("tz-formular").dataset.gewicht = grundlage ? "mit" : "ohne";
  if (grundlage) {
    // Gerechnet wird mit dem Durchschnitt der letzten 7 Tage. Gibt es dort keinen Eintrag, zählt der letzte.
    const art = grundlage.art === "durchschnitt" ? "Durchschnitt der letzten 7 Tage" : `Letzter Eintrag vom ${DATUM_KURZ.format(ausText(grundlage.datum))}`;
    textSetzen($("tz-kg"), grundlage.kg);
    textSetzen($("tz-kg-art"), art);
  }
  for (const feld of MAKRO_FELDER) {
    const gramm = empfehlung ? empfehlung[feld] : null;
    textSetzen($(`tz-empf-${feld}`), gramm === null ? "–" : gramm);
    $(`tz-empf-${feld}`).nextElementSibling.hidden = gramm === null; // Hinter einem Strich steht keine Einheit.
    textSetzen($(`tz-empf-anteil-${feld}`), empfehlung && empfehlung.anteile ? `${empfehlung.anteile[feld]} %` : "");
  }
  // Der Satz unter der Empfehlung: was gerade gilt und ob sich etwas übernehmen lässt.
  let text = "Übernommen.";
  if (!lesbar) text = "Bitte für beide Faktoren eine Zahl von 0,1 bis 5 eingeben.";
  else if (kcal === null) text = "Trag oben ein Kalorienziel ein.";
  else if (hinweis) text = hinweis;
  else if (!ziel) text = "Noch nicht übernommen.";
  else if (neu) text = `Neue Empfehlung verfügbar. Bisher: ${ziel.kohlenhydrate === null ? "–" : ziel.kohlenhydrate} g Kohlenhydrate, ${ziel.eiweiss} g Eiweiß, ${ziel.fett} g Fett.`;
  textSetzen($("tz-empf-stand"), grundlage ? text : "");
  $("tz-uebernehmen").disabled = !(empfehlung && empfehlung.reicht && (!ziel || neu));
  speichernSperren();
}

/** Der grüne Knopf oben rechts: nach Prozent nur bei genau 100 %, nach Körpergewicht nur mit übernommenen Zielen, die zum Kalorienziel passen. */
function speichernSperren() {
  if (!nachKoerpergewicht()) return; // Das regelt dort summeZeigen.
  const geht = Boolean(tzEmpfehlung && tzEmpfehlung.ziel && tzEmpfehlung.ziel.reicht && tzEmpfehlung.faktoren_lesbar);
  for (const knopf of $("tz-formular").querySelectorAll('[type="submit"]')) knopf.disabled = !geht;
}

$("tz-uebernehmen").addEventListener("click", () => {
  const { empfehlung } = tzEmpfehlung || {};
  if (!empfehlung || !empfehlung.reicht) return;
  $("tz-gramm-ziel-fett").value = empfehlung.fett;
  $("tz-gramm-ziel-eiweiss").value = empfehlung.eiweiss;
  // Das zählt als Eingabe: Die Seite fragt nach, bevor sie ohne Speichern zugeht.
  $("tz-gramm-ziel-fett").dispatchEvent(new Event("input", { bubbles: true }));
});
$("tz-wiegen").addEventListener("click", () => wiegenOeffnen());

// ---------------------------------------------------------------------------
// Knöpfe verbinden und starten
// ---------------------------------------------------------------------------

for (const bereich of BEREICHE) {
  const reiter = $(`reiter-${bereich}`);
  // Mit dem Finger wechselt der Bereich schon beim Aufsetzen, so wie in anderen iPhone-Apps, und
  // nicht erst beim Loslassen. Maus, Tastatur und Vorleseprogramme melden sich über "click".
  reiter.addEventListener("pointerdown", (ereignis) => {
    if (ereignis.pointerType === "touch" && ereignis.isPrimary && zustand.seite !== bereich) geheZu(bereich);
  });
  reiter.addEventListener("click", () => geheZu(bereich));
}
for (const punkt of document.querySelectorAll(".es-punkt")) {
  punkt.addEventListener("click", () => sicher(unterseiteOeffnen)(punkt.dataset.unterseite));
}
AM_HANDY.addEventListener("change", sicher(unterseiteUmstellen));
$("tz-formular").addEventListener("input", zieleAnsehen);
for (const zeile of document.querySelectorAll(".rad-zeile")) zeile.addEventListener("click", raederOeffnen);
$("rd-formular").addEventListener("input", raederAnsehen);
$("dialog-raeder").addEventListener("close", () => Object.values(raeder).forEach((rad) => rad.anhalten()));
// Beim Drehen des Geräts werden die Räder flacher oder höher.
window.addEventListener("resize", () => {
  if ($("dialog-raeder").open) Object.values(raeder).forEach((rad) => rad.zeichnen());
});
$("st-formular").addEventListener("input", startwerteAnsehen);
$("sl-schluessel").addEventListener("input", schluesselAnsehen);
$("dialog-schluessel").addEventListener("close", () => $("sl-formular").reset()); // Der Schlüssel bleibt nirgends stehen.
$("st-spaeter").addEventListener("click", sicher(einrichtenSpaeter));
$("dialog-start").addEventListener("cancel", (ereignis) => ereignis.preventDefault()); // Esc-Taste am Rechner

$("sl-loeschen").addEventListener("click", sicher(schluesselLoeschen));

// Backup: speichern aus den Einstellungen oder über die Erinnerung, laden auch bei der Ersteinrichtung
$("bk-speichern").addEventListener("click", sicher(backupSpeichern));
$("erinnerung-speichern").addEventListener("click", sicher(backupSpeichern));
for (const [knopf, eingabe] of [
  ["bk-laden", "bk-datei"],
  ["st-backup", "st-datei"],
]) {
  $(knopf).addEventListener("click", () => $(eingabe).click());
  $(eingabe).addEventListener("change", () => {
    const datei = $(eingabe).files && $(eingabe).files[0];
    $(eingabe).value = ""; // damit dieselbe Datei noch einmal gewählt werden kann
    if (datei) sicher(backupLaden)(datei);
  });
}

// Der runde Plus-Knopf am Handy legt im Bereich "Lebensmittel" ein neues Lebensmittel an.
$("plus").addEventListener("click", () => {
  if (zustand.seite === "lebensmittel") lebensmittelFenster(null);
});

// Die eigenen Mahlzeiten bearbeiten
$("mahlzeiten-bearbeiten").addEventListener("click", sicher(mahlzeitenOeffnen));
$("mz-neu").addEventListener("click", () => nameOeffnen(null));
$("nm-entfernen").addEventListener("click", sicher(() => mahlzeitEntfernen(nmMahlzeit)));
$("mz-liste").addEventListener("pointerdown", mahlzeitZiehen);
// Am Griff und an den Rädern scrollt nichts mit, und langes Halten markiert keinen Text.
for (const bereich of [$("mz-liste"), $("rd-raeder")]) {
  bereich.addEventListener(
    "touchstart",
    (ereignis) => {
      if (ereignis.target.closest(".mz-griff, .rad")) ereignis.preventDefault();
    },
    { passive: false }
  );
}
for (const punkt of $("ef-formular").elements.eintraege) {
  punkt.addEventListener("change", efAuswahlZeigen);
}

// Blättern: Der Bereich bleibt, "Tag" oder "Nährwerte".
$("tag-zurueck").addEventListener("click", () => geheZu(zustand.seite, verschieben(zustand.datum, -1)));
$("tag-vor").addEventListener("click", () => geheZu(zustand.seite, verschieben(zustand.datum, 1)));
$("tag-heute").addEventListener("click", () => geheZu(zustand.seite, heute()));
$("tag-kopieren").addEventListener("click", () => kopierenOeffnen());

// Das Menü zu den drei Punkten geht zu, sobald darin etwas gewählt oder daneben getippt wird. Es ist
// zuerst dran (true), damit es schon weg ist, wenn sich das gewählte Fenster öffnet.
$("mahlzeiten-menue").addEventListener("click", menueOeffnen);
$("dialog-menue").addEventListener(
  "click",
  (ereignis) => {
    if (ereignis.target === $("dialog-menue") || ereignis.target.closest("button")) $("dialog-menue").close();
  },
  true
);
$("dialog-menue").addEventListener("close", () => $("mahlzeiten-menue").setAttribute("aria-expanded", "false"));
window.addEventListener("resize", () => $("dialog-menue").close()); // die Punkte stehen dann woanders

$("mg-menge").addEventListener("input", sicher(mengeAnsehen));

// Wird eine Mahlzeit oder ein Eintrag angetippt, ist die Stelle kurz dunkler. Beginnt der Finger stattdessen zu
// scrollen, passiert das nicht: In stil.css erscheint der Ton erst einen Augenblick nach dem Aufsetzen.
// Dasselbe gilt für die Einträge auf der Seite "Gewicht".
for (const liste of [$("mahlzeiten"), $("gw-eintraege")]) {
  liste.addEventListener("pointerdown", (ereignis) => {
    const stelle = ereignis.target.closest(".mahlzeit-kopf, .eintrag");
    if (stelle && !offeneZeile) stelle.classList.add("angetippt"); // Ist eine Zeile offen, geht sie nur zu.
  });
}
for (const [art, nachher] of [["pointerup", 160], ["pointercancel", 0]]) {
  document.addEventListener(art, () => {
    const stelle = document.querySelector(".angetippt");
    if (stelle) setTimeout(() => stelle.classList.remove("angetippt"), nachher);
  });
}

// Eine Zeile zur Seite wischen, und die Seite festhalten, wenn es nichts zu scrollen gibt. Nur das Bewegen darf das
// Scrollen aufhalten, darum hört es auch nur auf der Seite selbst zu und nicht in den Fenstern.
document.addEventListener("touchstart", wischBeginnen, { passive: true });
document.querySelector(".app").addEventListener("touchmove", wischBewegen, { passive: false });
document.addEventListener("touchend", wischBeenden);
document.addEventListener("touchcancel", () => {
  wischAbbrechen();
  antippenGilt = true;
});
const seiteGescrollt = () => {
  zuletztGescrollt = performance.now();
  if (wisch || offeneZeile) wischAbbrechen();
};
window.addEventListener("scroll", seiteGescrollt, { passive: true });
// Dasselbe auf der Seite "Gewicht": Dort lassen sich die Einträge der Liste genauso zur Seite wischen.
const gwInhalt = $("dialog-gewicht").querySelector(".fensterinhalt");
gwInhalt.addEventListener("touchmove", wischBewegen, { passive: false });
gwInhalt.addEventListener("scroll", seiteGescrollt, { passive: true });
document.addEventListener(
  "click",
  (ereignis) => {
    if (antippenGilt || !ereignis.isTrusted) return;
    ereignis.preventDefault();
    ereignis.stopPropagation();
  },
  true
);

$("gestern-uebernehmen").addEventListener(
  "click",
  sicher(async () => {
    const zeile = $("gestern-uebernehmen");
    zeile.disabled = true; // doppeltes Antippen zählt nur einmal
    try {
      await gesternUebernehmen();
    } finally {
      zeile.disabled = false;
    }
  })
);

// Antippen des Datums öffnet den Kalender des Geräts. Mit dem Finger wird das Datumsfeld selbst
// getroffen: Es liegt dann unsichtbar über dem Datum. Den Befehl showPicker() übergeht Safari am
// iPhone nämlich, ohne einen Fehler zu melden (https://bugs.webkit.org/show_bug.cgi?id=261703).
if (MIT_FINGER) {
  $("datumswahl").classList.add("direkt");
  $("datum-wahl").removeAttribute("aria-hidden");
  $("datum-wahl").removeAttribute("tabindex");
  $("datum-knopf").setAttribute("aria-hidden", "true");
  $("datum-knopf").tabIndex = -1;
}
$("datum-knopf").addEventListener("click", () => {
  const eingabe = $("datum-wahl");
  try {
    eingabe.showPicker();
  } catch (fehler) {
    // Ältere Browser kennen das nicht: Dann wird das Datumsfeld selbst sichtbar.
    eingabe.classList.add("sichtbar");
    eingabe.removeAttribute("aria-hidden");
    eingabe.removeAttribute("tabindex");
    eingabe.setAttribute("aria-label", "Datum auswählen");
    eingabe.focus();
  }
});
for (const art of ["input", "change"]) {
  $("datum-wahl").addEventListener(art, () => {
    const wahl = $("datum-wahl").value;
    if (istDatum(wahl) && wahl !== zustand.datum) geheZu(zustand.seite, wahl);
  });
}

$("lm-neu").addEventListener("click", () => lebensmittelFenster(null));
$("lm-suche").addEventListener("input", () => {
  clearTimeout(lmUhr);
  lmUhr = setTimeout(sicher(lebensmittelLaden), 150);
});
for (const knopf of $("lm-formular").elements.basis) {
  knopf.addEventListener("change", basisTitelSetzen);
}

// Sicherheitsfrage: "Abbrechen" und die Eingabetaste auf dem Ja-Knopf
$("fr-nein").addEventListener("click", () => $("dialog-frage").close("nein"));
$("fr-formular").addEventListener("submit", (ereignis) => {
  ereignis.preventDefault();
  $("dialog-frage").close("ja");
});

// "Abbrechen" in allen anderen Fenstern
for (const knopf of document.querySelectorAll("[data-schliessen]")) {
  knopf.addEventListener("click", () => knopf.closest("dialog").close());
}

// Der Pfeil oder das × links oben
for (const knopf of document.querySelectorAll("[data-zurueck]")) {
  knopf.addEventListener("click", () => sicher(zurueck)(knopf.closest("dialog")));
}
$("hz-zurueck").addEventListener("click", () => sicher(zurueck)($("dialog-hinzufuegen")));

for (const fenster of document.querySelectorAll("dialog.seite, dialog.flaeche")) {
  // Die Esc-Taste. (Auch eine geschlossene Kamera meldet "cancel", das gehört dann zu ihrem Feld.)
  fenster.addEventListener("cancel", (ereignis) => {
    if (ereignis.target !== fenster || fenster.id === "dialog-start") return;
    ereignis.preventDefault();
    sicher(zurueck)(fenster);
  });
}

// Eine Fläche geht auch zu, wenn man daneben tippt.
for (const fenster of document.querySelectorAll("dialog.flaeche")) {
  fenster.addEventListener("click", (ereignis) => {
    if (ereignis.target === fenster && AM_HANDY.matches) sicher(zurueck)(fenster);
  });
}

for (const fenster of document.querySelectorAll("dialog.ziehbar")) ziehbarMachen(fenster);

// Beim Wischen auf einer Fläche oder dem kleinen Menü bleibt die Seite dahinter stehen.
for (const fenster of document.querySelectorAll("dialog.flaeche, dialog.menue")) {
  fenster.addEventListener(
    "touchmove",
    (ereignis) => {
      const inhalt = ereignis.target.closest(".fensterinhalt");
      if (!inhalt || inhalt.scrollHeight <= inhalt.clientHeight + 1) ereignis.preventDefault();
    },
    { passive: false }
  );
}
$("hz-schritt-menge").addEventListener("click", (ereignis) => {
  if (ereignis.target === $("hz-schritt-menge") && AM_HANDY.matches) sicher(zurueck)($("dialog-hinzufuegen"));
});

// Nur wenn jemand im Browser die Adresse von Hand ändert.
window.addEventListener("hashchange", () => {
  if (location.hash !== adresseVonHier() && !oberstesFenster()) sicher(anzeigen)();
});

// Zurück in der App: neuer Tag, neuester Stand, neue Version. Beim Verlassen: Eingaben merken.
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") {
    sicher(aufgewacht)();
    return;
  }
  $("dialog-menue").close();
  entwurfMerken();
});
window.addEventListener("pageshow", (ereignis) => {
  if (ereignis.persisted) sicher(aufgewacht)();
});
window.addEventListener("online", fassungPruefen);
window.addEventListener("pagehide", entwurfMerken);

// Angefangene Eingaben: Nach jeder Änderung und wenn ein Fenster zugeht, stimmt der Merkzettel wieder.
for (const art of ["input", "change"]) {
  document.addEventListener(art, (ereignis) => {
    if (ereignis.target.closest && ereignis.target.closest("dialog")) eingabeAngefangen = true;
    clearTimeout(entwurfUhr);
    entwurfUhr = setTimeout(entwurfMerken, 300);
  });
}
for (const fenster of document.querySelectorAll("dialog")) {
  fenster.addEventListener("close", () => {
    if (zahl && fenster.contains(zahl.feld)) zahlAbschliessen();
    entwurfMerken();
  });
}

// Bildschirmtastatur
if (window.visualViewport) {
  window.visualViewport.addEventListener("resize", sichtMessen);
  window.visualViewport.addEventListener("scroll", sichtMessen);
}
document.addEventListener("focusin", () => requestAnimationFrame(feldFreihalten));

// Alle paar Sekunden: Hat ein neuer Tag begonnen? Ist etwas nachzuholen?
const NACHSEHEN_ALLE_MS = 3000;
let takte = 0;
setInterval(() => {
  if (document.visibilityState !== "visible") return;
  // Eine lange Lücke heißt: Das Gerät hat geschlafen, und die App ist gerade wieder aufgewacht.
  const geschlafen = Date.now() - letzterTakt > 60000;
  letzterTakt = Date.now();
  if (geschlafen) {
    sicher(aufgewacht)();
    return;
  }
  aktiverTag = heute(); // wer die App über Mitternacht benutzt, bleibt beim gezeigten Tag
  takte += 1;
  if (takte % 1200 === 0) fassungPruefen(); // etwa einmal in der Stunde
  entwurfMerken(); // ist kein Fenster mehr offen, wird der Merkzettel spätestens jetzt leer
  // Ohne aktives Feld ist keine Tastatur offen. Hat das Gerät das nicht gemeldet, kommt die Leiste so trotzdem zurück.
  const feld = document.activeElement;
  if (!feld || feld.tagName !== "INPUT") sichtMessen();
  sicher(nachholen)();
  if (!oberstesFenster()) kopfZeigen(); // nach Mitternacht wird aus "Heute" von selbst "Gestern"
}, NACHSEHEN_ALLE_MS);

sichtMessen();
startOrt();
sicher(async () => {
  await anzeigen();
  await vorausladen();
  await installierenZeigen();
  await ersteinrichtung();
  await entwurfHolen();
  dauerhaftZeigen((await api("POST", "/api/dauerhaft")).inhalt);
})();
dienstStarten().catch((fehler) => console.error(fehler)); // ohne ihn läuft die App auch, nur nicht ohne Internet
