# 📰 Changelog

Newest version first.
Neueste Version zuerst.

---

## 1.0.1 · December 2026
- 🇬🇧 Security fixes: closed a login bypass via percent-encoded URLs, stored mailbox passwords can no longer be sent to a different server, X-Forwarded-For is only trusted from private-network proxies (new `TRUST_PROXY`) plus a global login limit; safer attachment downloads, hardened container (no-new-privileges, minimal capabilities, no build tools in the image) and updated dependencies.
- 🇩🇪 Sicherheits-Fixes: Login-Umgehung über kodierte Adressen geschlossen, gespeicherte Postfach-Passwörter können nicht mehr an einen anderen Server geschickt werden, X-Forwarded-For wird nur noch von Proxys im privaten Netz akzeptiert (neu `TRUST_PROXY`) plus globale Login-Bremse; sicherere Anhang-Downloads, gehärteter Container (no-new-privileges, minimale Rechte, keine Bau-Werkzeuge im Image) und aktualisierte Abhängigkeiten.

## 1.0.0 · June 2026
- 🇬🇧 First stable release: **selective folder archiving**, **rule-based filters**, **per-rule schedules** and **archive-then-delete retention** in a single container (SQLite + FTS5 + `.eml` files); delete single archived emails or a whole folder.
- 🇩🇪 Erste stabile Version: **gezielte Ordner-Archivierung**, **regelbasierte Filter**, **Zeitplan pro Regel** und **Archivieren-dann-löschen** in einem Container (SQLite + FTS5 + `.eml`-Dateien); einzelne archivierte Mails oder ganze Ordner löschen.
