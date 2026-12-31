/*
 * Dieses kleine Programm läuft im Hintergrund. Es legt alle Dateien der App auf dem Gerät ab,
 * damit sie auch ohne Internet startet, und holt neue Versionen.
 *
 * Die Zeilen mit Version und Dateien schreibt werkzeug/bauen.py. Nicht von Hand ändern.
 */

const FASSUNG = "2026-12-31-aedbfe";
// Jede Datei mit ihrer Prüfsumme. Passt eine Datei nicht dazu (zum Beispiel, weil das Internet erst
// einen Teil der neuen Version ausliefert), wird nichts übernommen, und es bleibt bei der alten.
const DATEIEN = {
  "./": "sha256-yeSAqQhoRFkhepnuntBuFinbK7TeJQO5tdPVztViTcU=",
  "stil.css": "sha256-pGvhyNqKTyq+W/zKg4fNe+7KH1UePMgvJSmR8hywoes=",
  "app.js": "sha256-GKYW/my4A1BBCvefjvmKBhKtjRS30V+QO/Qtyo4/0co=",
  "anfragen.js": "sha256-tu3BCpG30wUECeWYrBC+16uuCM5tTDVfsZABRvh59Yg=",
  "rechnen.js": "sha256-VeXKvKQlRJZrtBSV19PpMlSMtMbJ9QlNPni2vBrqeXU=",
  "speicher.js": "sha256-//4TUT9raee9P11RuF+494Th5zvv+oBJS3b08Q5OIto=",
  "backup.js": "sha256-QG04IGR5DNYPxlqE7+S4ffunlbM8sGb6J3wFZ7GK12c=",
  "erkennung.js": "sha256-Juyy07dEccefiJge5ePu8M2En8djCeT2c4sgs4RjWkA=",
  "schrift/manrope.woff2": "sha256-jC3vAkwb8xqs82JK48TXASabTsPcdlwEgwg58NNrLZ4=",
  "ernaehrung.webmanifest": "sha256-x+w3Q8H5gcv3H4xjFJq/D47V1ggi12Co6qiFnrMAVQI=",
  "symbol.ico": "sha256-L0hJNny9A2Rc1+xdsEtWk5+6xNji+0TyM9yrMgKu5cg=",
  "symbol-180.png": "sha256-9kTCXlR1K3/YSEY3IMJyVVomvNhgdSTvWHuLreWLEXQ=",
  "symbol-192.png": "sha256-0cix1Wv19nw0RLCc3DS/E5y4UzxHeL6dD/NHrwJR+bc=",
  "symbol-512.png": "sha256-iAwY6xRegK2z9sMg0zr3aYsGZAoHpAxWR/jQe7QtFOQ="
};

const NAME = "ernaehrung-";
const LAGER = NAME + FASSUNG;

/** Holt alle Dateien dieser Version frisch aus dem Internet. Fehlt eine, wird nichts behalten. */
async function dateienHolen() {
  const lager = await caches.open(LAGER);
  try {
    await Promise.all(
      Object.entries(DATEIEN).map(async ([pfad, pruefsumme]) => {
        const antwort = await fetch(pfad, { cache: "reload", integrity: pruefsumme });
        if (!antwort.ok) throw new Error(`${pfad}: ${antwort.status}`);
        await lager.put(pfad, antwort);
      })
    );
  } catch (fehler) {
    await caches.delete(LAGER);
    throw fehler;
  }
}

self.addEventListener("install", (ereignis) => ereignis.waitUntil(dateienHolen()));

// Ab jetzt gilt diese Version: Die Dateien älterer Versionen kommen weg. Deine Daten liegen
// woanders (siehe speicher.js) und werden hier nie angefasst.
self.addEventListener("activate", (ereignis) =>
  ereignis.waitUntil(
    (async () => {
      for (const name of await caches.keys()) {
        if (name.startsWith(NAME) && name !== LAGER) await caches.delete(name);
      }
      await self.clients.claim();
    })()
  )
);

// Die Seite sagt Bescheid, sobald keine Eingabe mehr offen ist (siehe app.js).
self.addEventListener("message", (ereignis) => {
  if (ereignis.data === "uebernehmen") self.skipWaiting();
});

self.addEventListener("fetch", (ereignis) => {
  const { request: anfrage } = ereignis;
  const ordner = new URL("./", self.location.href);
  const adresse = new URL(anfrage.url);
  // Nur eigene Dateien. Anfragen an Claude gehen hier nie durch.
  if (anfrage.method !== "GET" || !adresse.href.startsWith(ordner.href)) return;
  const pfad = anfrage.mode === "navigate" ? "./" : adresse.pathname.slice(ordner.pathname.length) || "./";
  if (!(pfad in DATEIEN)) return;
  ereignis.respondWith(
    (async () => (await (await caches.open(LAGER)).match(pfad)) || fetch(anfrage))()
  );
});
