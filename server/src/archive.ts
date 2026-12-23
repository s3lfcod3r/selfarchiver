import { createHash } from 'node:crypto';
import { mkdir, open } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { simpleParser } from 'mailparser';
import { env } from './env.js';
import { emailByDedupeKey, insertEmail } from './repos/emails.js';
import type { EnvelopeSummary } from './imap.js';

/**
 * Turns a raw message into a stored .eml file plus a searchable metadata row.
 * Archiving is idempotent: a stable dedupe key prevents the same message from
 * being stored twice across runs.
 */

export interface ArchiveResult {
    archived: boolean;
    reason?: 'duplicate';
    id?: string;
}

// The folder is part of the key on purpose: the same Message-ID can live in two
// folders (e.g. a Gmail label + All Mail). Scoping per folder means every folder
// copy gets its own archived row + .eml, so an `archive_delete` rule never
// removes a folder's copy on the strength of a different folder's archive.
//
// When the Message-ID already exists in this folder but with DIFFERENT content,
// the key additionally includes a hash of the content. Without that, the UNIQUE
// dedupe_key column would make INSERT OR IGNORE drop the new mail and the caller
// (an archive_delete rule) would delete the source even though its content was
// never archived. With the content-hash suffix both copies get their own row —
// and a re-run of the same mail still finds its own row (same content hash), so
// nothing is ever archived twice.
function dedupeKey(sourceId: string, folder: string, messageId: string | null, raw: Buffer, contentHash?: string): string {
    const basis =
        messageId && messageId.length > 0
            ? contentHash
                ? `${messageId}:${contentHash}`
                : messageId
            : createHash('sha256').update(raw).digest('hex');
    return createHash('sha256').update(`${sourceId}:${folder}:${basis}`).digest('hex');
}

function safeSegment(value: string): string {
    return value.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 80);
}

export async function archiveMessage(params: {
    sourceId: string;
    ruleId: string | null;
    runId: string | null;
    folder: string;
    envelope: EnvelopeSummary;
    raw: Buffer;
}): Promise<ArchiveResult> {
    const { sourceId, ruleId, runId, folder, envelope, raw } = params;
    const contentHash = createHash('sha256').update(raw).digest('hex');
    // Fast path: this exact content is already archived (re-run of the same mail).
    let key = dedupeKey(sourceId, folder, envelope.messageId, raw, contentHash);
    if (emailByDedupeKey(key)) {
        return { archived: false, reason: 'duplicate' };
    }
    // Slow path: the Message-ID exists but possibly with other content. Then the
    // plain key is taken and the stored copy's content is verified before anything
    // is reported as a duplicate — an INSERT OR IGNORE drop alone must never be
    // treated as "already archived".
    if (envelope.messageId && envelope.messageId.length > 0) {
        const plainKey = dedupeKey(sourceId, folder, envelope.messageId, raw);
        if (plainKey !== key) {
            const existing = emailByDedupeKey(plainKey);
            if (existing) {
                if (await storedContentMatches(existing.emlPath, raw)) {
                    return { archived: false, reason: 'duplicate' };
                }
                // Different content under the same Message-ID: archive it under
                // its own content-hashed key instead of dropping it.
                key = dedupeKey(sourceId, folder, envelope.messageId, raw, contentHash);
            }
        }
    }

    const parsed = await simpleParser(raw);
    const attachmentNames = (parsed.attachments ?? [])
        .filter((a) => a.contentDisposition === 'attachment' || a.filename)
        .map((a) => a.filename ?? 'attachment');
    const bodyText = parsed.text ?? stripHtml(parsed.html || '') ?? '';

    let sentAt = envelope.date ?? (parsed.date ? parsed.date.getTime() : null);
    if (sentAt != null && !Number.isFinite(sentAt)) sentAt = null;
    const dateForPath = sentAt ? new Date(sentAt) : new Date();
    const year = String(dateForPath.getUTCFullYear());
    const month = String(dateForPath.getUTCMonth() + 1).padStart(2, '0');

    const relDir = join(sourceId, year, month);
    // The file name carries the key (content-hash variant on collision), so a
    // Message-ID collision can never overwrite an existing copy.
    const fileName = `${safeSegment(folder)}_${envelope.uid}_${key.slice(0, 12)}.eml`;
    const relPath = join(relDir, fileName);

    // Write the .eml to disk FIRST and fsync it, so the file is durably on disk
    // before any DB row claims the message is archived. This is the crash-safe
    // ordering: a crash between the two steps can only leave an orphan file (which
    // is harmless and gets reused on the next run via the identical path), never a
    // DB row without its file — which would let an `archive_delete` rule delete the
    // source mail even though the archived copy is missing.
    // The resolved path must stay inside the archive dir (the DB rows are trusted,
    // but the .eml filename is derived from a mail-supplied folder name).
    const absPath = resolve(env.archiveDir, relPath);
    if (absPath !== env.archiveDir && !absPath.startsWith(env.archiveDir + '/')) {
        throw new Error('Refusing to write outside the archive directory');
    }
    await mkdir(join(env.archiveDir, relDir), { recursive: true });
    const handle = await open(absPath, 'w');
    try {
        await handle.writeFile(raw);
        await handle.sync(); // fsync: force the bytes to durable storage
    } finally {
        await handle.close();
    }

    // Now commit the metadata row. This is the atomic dedupe point: a null result
    // means a concurrent run already archived this message. The file we just wrote
    // has the same deterministic path/content as the winner's file, so we simply
    // leave it in place.
    const id = insertEmail({
        sourceId,
        ruleId,
        runId,
        messageId: envelope.messageId,
        folder,
        subject: envelope.subject,
        fromAddr: envelope.from,
        toAddr: envelope.to,
        sentAt,
        size: envelope.size ?? raw.byteLength,
        hasAttachments: attachmentNames.length > 0,
        attachmentNames,
        emlPath: relPath,
        dedupeKey: key,
        bodyText,
    });
    if (id === null) {
        // A concurrent run archived this exact message first. That is only a
        // real duplicate when the stored content matches; otherwise keep
        // archiving (different key) instead of reporting a false duplicate.
        const row = emailByDedupeKey(key);
        if (row && (await storedContentMatches(row.emlPath, raw))) {
            return { archived: false, reason: 'duplicate' };
        }
        throw new Error('Dedupe conflict with different content');
    }

    return { archived: true, id };
}

/**
 * Confirms that the archived copy at `emlPath` has the same content as `raw`.
 * Only a byte-identical copy counts as a real duplicate. If the stored file is
 * missing or unreadable we treat it as NOT matching: the caller then archives
 * the message again instead of deleting the source on the strength of a row
 * whose file is gone.
 */
async function storedContentMatches(emlPath: string, raw: Buffer): Promise<boolean> {
    try {
        const { readFile } = await import('node:fs/promises');
        const stored = await readFile(join(env.archiveDir, emlPath));
        if (stored.length !== raw.length) return false;
        return createHash('sha256').update(stored).digest('hex') === createHash('sha256').update(raw).digest('hex');
    } catch {
        return false;
    }
}

function stripHtml(html: string): string {
    return html
        .replace(/<style[\s\S]*?<\/style>/gi, ' ')
        .replace(/<script[\s\S]*?<\/script>/gi, ' ')
        .replace(/<[^>]+>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}