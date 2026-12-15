# Scia

Registra i tragitti in auto e in moto: mappa con traccia colorata per velocità, statistiche, tratti salvati e record personali.
App web senza server: giri e tratti restano sul dispositivo (IndexedDB). Per mappa, limiti e traffico vengono richieste a OpenFreeMap, Overpass e, se attivato, TomTom le zone in cui ti trovi.

## Pubblicare su GitHub Pages
1. Crea un repository pubblico `scia` e carica tutti i file di questa cartella nella radice.
2. Settings → Pages → Deploy from a branch → `main`, cartella `/ (root)`.
3. Apri `https://<utente>.github.io/scia/` in Safari sul telefono, poi Condividi → Aggiungi alla schermata Home.

## Limiti da conoscere
- Un'app web non registra il GPS a schermo bloccato o in secondo piano. L'app tiene acceso lo schermo durante il giro.
- Il GPS dà circa una posizione al secondo: i tempi sui tratti sono interpolati, con errore tipico di qualche decimo.
- Piega e accelerazioni sono stime dal GPS, non misure di un sensore.
- Sui tratti su strada i passaggi oltre il limite impostato (tolleranza 3 km/h, 2 s) non valgono per il record, e il tempo si vede solo a fine giro.

- Limiti e autovelox fissi vengono da OpenStreetMap: possono mancare o non essere aggiornati, e non comprendono le postazioni mobili. Le zone lette restano in memoria 30 giorni; massimo 90 richieste al giorno.
- Gli avvisi autovelox si spengono nelle zone fuori dall'Italia.
- Incidenti e lavori in tempo reale richiedono una chiave gratuita TomTom, da inserire in Garage. Non va mai scritta nel codice.

## Sviluppo
Nessuna build. In locale: `python3 -m http.server` e poi `http://localhost:8000`. Test: `npm test`.
Quando modifichi i file, aumenta la versione `V` in `sw.js` e `VER` in `js/app.js`.

Traffico © TomTom. Mappe: OpenFreeMap, © OpenMapTiles, dati © OpenStreetMap. MapLibre GL JS (licenza in `vendor/`). Carattere Overpass (SIL OFL 1.1).
