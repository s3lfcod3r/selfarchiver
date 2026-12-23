# 📰 Changelog

Newest version first.
Neueste Version zuerst.

---

## 1.0.3 · December 2026
- 🇬🇧 Duplicate handling fixed for real: when the same Message-ID arrives with different content, the message is archived under its own content-hash-based dedupe key instead of being reported as a duplicate (and deleted by an `archive_delete` rule without ever being stored); a `null` insert result is only reported as duplicate after the stored content was verified. Verified end-to-end against a disposable IMAP test server: 3 mails (2 sharing one Message-ID) → run 1 archives and deletes all 3, run 2 archives and deletes nothing. Dependencies updated (domutils forced to 4.1.2 via override, cron-parser 5 with `CronExpressionParser.parse`, @fastify/static 11), closing the known DoS advisories.
- 🇩🇪 Duplikat-Behandlung endlich richtig: kommt dieselbe Message-ID mit anderem Inhalt, wird die Mail unter einem eigenen, inhaltsbasierten Dedupe-Key archiviert statt als Duplikat gemeldet (und von einer `archive_delete`-Regel gelöscht, ohne je gespeichert worden zu sein); ein `null`-Insert-Ergebnis wird erst nach geprüftem Inhalt als Duplikat gewertet. End-to-End gegen einen Wegwerf-IMAP-Testserver geprüft: 3 Mails (2 mit gleicher Message-ID) → Lauf 1 archiviert und löscht alle 3, Lauf 2 archiviert und löscht nichts. Abhängigkeiten aktualisiert (domutils erzwungen auf 4.1.2 per Override, cron-parser 5 mit `CronExpressionParser.parse`, @fastify/static 11) und damit die bekannten DoS-Advisories geschlossen.

## 1.0.2 · December 2026
- 🇬🇧 Reliability & data-loss fixes: duplicate detection now verifies the stored message content (SHA-256) before an `archive_delete` rule may delete a source mail — a forged or colliding Message-ID can no longer cause deletion of a mail that was never archived; the rule run-lock is released even if creating the run record fails (no more permanent "already running" state); `PUT /api/rules/:id` validates the source (400 instead of a 500); graceful shutdown is hardened (double-signal guard, 10 s hard timeout) and runs orphaned by a crash are marked as errored at startup.
- 🇩🇪 Zuverlässigkeits- & Datenverlust-Fixes: Die Duplikaterkennung prüft jetzt den Inhalt der gespeicherten Mail (SHA-256), bevor eine `archive_delete`-Regel eine Quelldatei löschen darf — eine gefälschte oder kollidierende Message-ID kann kein Mail mehr ungespeichert löschen lassen; der Run-Lock einer Regel wird auch bei fehlgeschlagenem Anlegen des Run-Datensatzes freigegeben (kein dauerhafter "already running"-Zustand mehr); `PUT /api/rules/:id` validiert die Quelle (400 statt 500); Graceful Shutdown abgesichert (Doppel-Signal-Schutz, 10 s Hard-Timeout) und nach einem Absturz verwaiste Runs werden beim Start als fehlerhaft markiert.

## 1.0.1 · December 2026
- 🇬🇧 Security fixes: closed a login bypass via percent-encoded URLs, stored mailbox passwords can no longer be sent to a different server, X-Forwarded-For is only trusted from private-network proxies (new `TRUST_PROXY`) plus a global login limit; safer attachment downloads, hardened container (no-new-privileges, minimal capabilities, no build tools in the image) and updated dependencies.
- 🇩🇪 Sicherheits-Fixes: Login-Umgehung über kodierte Adressen geschlossen, gespeicherte Postfach-Passwörter können nicht mehr an einen anderen Server geschickt werden, X-Forwarded-For wird nur noch von Proxys im privaten Netz akzeptiert (neu `TRUST_PROXY`) plus globale Login-Bremse; sicherere Anhang-Downloads, gehärteter Container (no-new-privileges, minimale Rechte, keine Bau-Werkzeuge im Image) und aktualisierte Abhängigkeiten.

## 1.0.0 · June 2026
- 🇬🇧 First stable release: **selective folder archiving**, **rule-based filters**, **per-rule schedules** and **archive-then-delete retention** in a single container (SQLite + FTS5 + `.eml` files); delete single archived emails or a whole folder.
- 🇩🇪 Erste stabile Version: **gezielte Ordner-Archivierung**, **regelbasierte Filter**, **Zeitplan pro Regel** und **Archivieren-dann-löschen** in einem Container (SQLite + FTS5 + `.eml`-Dateien); einzelne archivierte Mails oder ganze Ordner löschen.
