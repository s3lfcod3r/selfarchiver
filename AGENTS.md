# AGENTS.md — selfarchiver

Kurze Orientierung für KI-Assistenten. **Diese Datei zuerst lesen, nicht die große README.**
Zum Finden: `rg -n "BEGRIFF"`. Große Dateien nur zeilenweise lesen (`sed -n`).

## Was ist das?
Archiviert E-Mails aus IMAP-Postfächern: Ordner auswählbar, Regeln mit eigenem Zeitplan, auf Wunsch Löschen nach dem Archivieren. Ein Container, Port 3000.

## Aufbau
- `server/`: Node + TypeScript, Fastify, SQLite mit Volltextsuche (`better-sqlite3`), `imapflow`, `node-cron`. API unter `server/src/api/`, Archiv-Logik in `archive.ts`.
- `web/`: React + Vite + Tailwind, wird vom Server mit ausgeliefert.
- Mails liegen als `.eml` im Datenordner `/data`, die Angaben dazu in SQLite.
- `unraid/`: Vorlage für Unraid.

## Ablauf bei jeder Änderung
1. Stand holen (`git fetch`, `git status -sb`). „behind“ heißt: erst nachholen, dann ändern.
2. Kleinste nötige Änderung, danach die Tests unten.
3. Neue Versionsnummer, überall gleich: `package.json`, Badge in `README.md`, `APP_VERSION` in `web/src/components/Layout.tsx` (wurde schon vergessen). Oben in `CHANGELOG.md` eine Zeile 🇬🇧 und eine 🇩🇪.
4. Hochladen nur, wenn der Besitzer es ausdrücklich sagt. Das Container-Image baut GitHub nach dem Push auf `main`, nie lokal für den Betrieb.

## Testen
- `npm ci`, `npm run typecheck`, `npm run build`. Node 22 nehmen: für neuere Fassungen fehlt `better-sqlite3`.
- Eigene Tests gibt es noch nicht. Änderungen am Archivieren oder Löschen deshalb in einem Wegwerf-Container mit erfundenen Mails nachstellen, frisch und auf einem alten Bestand.

## Regeln und Fallen
- **Löschen nach dem Archivieren ist die gefährlichste Stelle.** Gelöscht wird nur, was nachweislich mit gleichem Inhalt im Archiv liegt. Gleiche Message-ID reicht nicht.
- Die Anmeldung prüft die Route (`req.routeOptions.url`), nicht die rohe Adresse. Sonst lässt sie sich mit `/%61pi/` umgehen.
- Ein gespeichertes IMAP-Passwort gilt nur für denselben Server, Port und Benutzer.
- `APP_SECRET` nie ändern: gespeicherte Zugänge wären danach unlesbar.
- Nie ins Repo: Passwörter, Schlüssel, Tokens, `.env`, Datenbanken, echte Nutzerdaten, private Adressen.
