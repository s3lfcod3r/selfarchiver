import { createReadStream } from 'node:fs';
import { readFile, unlink } from 'node:fs/promises';
import { resolve, sep } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { simpleParser } from 'mailparser';
import { env } from '../env.js';
import {
    deleteArchivedEmail,
    deleteEmailsInFolder,
    distinctFolders,
    emailsInFolder,
    getEmail,
    queryEmails,
} from '../repos/emails.js';

function safeArchivePath(emlPath: string): string | null {
    const abs = resolve(env.archiveDir, emlPath);
    if (abs !== env.archiveDir && !abs.startsWith(env.archiveDir + sep)) return null;
    return abs;
}

/**
 * Content-Disposition for a download with an arbitrary (mail-supplied) file
 * name: an ASCII fallback plus the RFC 5987 UTF-8 form, so names with umlauts
 * or other non-ASCII characters neither break the header nor inject into it.
 */
function contentDisposition(name: string): string {
    const clean = name.replace(/[\r\n]/g, ' ').trim() || 'attachment';
    const ascii = clean.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
    const encoded = encodeURIComponent(clean).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
    return `attachment; filename="${ascii}"; filename*=UTF-8''${encoded}`;
}

/** REST endpoints for browsing, searching and downloading archived emails. */

const MAX_LIMIT = 200;

export function registerArchiveRoutes(app: FastifyInstance): void {
    app.get('/api/emails', async (req) => {
        const q = req.query as {
            search?: string;
            sourceId?: string;
            folder?: string;
            from?: string;
            to?: string;
            limit?: string;
            offset?: string;
        };
        const limit = Math.min(Number(q.limit ?? 50) || 50, MAX_LIMIT);
        const offset = Math.max(Number(q.offset ?? 0) || 0, 0);
        const result = queryEmails({
            search: q.search,
            sourceId: q.sourceId,
            folder: q.folder,
            sentFrom: q.from ? Number(q.from) || undefined : undefined,
            sentTo: q.to ? Number(q.to) || undefined : undefined,
            limit,
            offset,
        });
        return { ...result, limit, offset };
    });

    app.get('/api/emails/folders', async (req) => {
        const { sourceId } = req.query as { sourceId?: string };
        return { folders: distinctFolders(sourceId) };
    });

    app.get('/api/emails/:id', async (req, reply) => {
        const { id } = req.params as { id: string };
        const email = getEmail(id);
        if (!email) return reply.code(404).send({ error: 'Email not found' });
        return { email };
    });

    app.get('/api/emails/:id/download', async (req, reply) => {
        const { id } = req.params as { id: string };
        const email = getEmail(id);
        if (!email) return reply.code(404).send({ error: 'Email not found' });

        const absPath = safeArchivePath(email.emlPath);
        if (!absPath) return reply.code(400).send({ error: 'Invalid archive path' });

        const fileName = `${(email.subject ?? 'email').replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 60)}.eml`;
        reply.header('Content-Type', 'message/rfc822');
        reply.header('Content-Disposition', `attachment; filename="${fileName}"`);
        return reply.send(createReadStream(absPath));
    });

    // Parsed content of one archived email (headers + text/HTML body), for the viewer.
    app.get('/api/emails/:id/content', async (req, reply) => {
        const { id } = req.params as { id: string };
        const email = getEmail(id);
        if (!email) return reply.code(404).send({ error: 'Email not found' });
        const absPath = safeArchivePath(email.emlPath);
        if (!absPath) return reply.code(400).send({ error: 'Invalid archive path' });

        try {
            const parsed = await simpleParser(await readFile(absPath));
            const atts = (parsed.attachments ?? []).filter((a) => a.filename || a.contentDisposition === 'attachment');
            return {
                subject: parsed.subject ?? email.subject,
                from: parsed.from?.text ?? email.fromAddr,
                to: Array.isArray(parsed.to) ? parsed.to.map((a) => a.text).join(', ') : (parsed.to?.text ?? email.toAddr),
                date: parsed.date ? parsed.date.getTime() : email.sentAt,
                text: parsed.text ?? null,
                html: typeof parsed.html === 'string' ? parsed.html : null,
                attachments: atts.map((a, i) => ({
                    index: i,
                    filename: a.filename ?? `attachment-${i + 1}`,
                    size: typeof a.size === 'number' ? a.size : null,
                    contentType: a.contentType ?? null,
                })),
            };
        } catch (err) {
            req.log.error({ err, id }, 'failed to read archived email');
            return reply.code(500).send({ error: 'Failed to read email' });
        }
    });

    // Download a single attachment (decoded from the stored .eml).
    app.get('/api/emails/:id/attachment/:index', async (req, reply) => {
        const { id, index } = req.params as { id: string; index: string };
        const email = getEmail(id);
        if (!email) return reply.code(404).send({ error: 'Email not found' });
        const absPath = safeArchivePath(email.emlPath);
        if (!absPath) return reply.code(400).send({ error: 'Invalid archive path' });
        try {
            const parsed = await simpleParser(await readFile(absPath));
            const atts = (parsed.attachments ?? []).filter((a) => a.filename || a.contentDisposition === 'attachment');
            const att = atts[Number(index)];
            if (!att || !att.content) return reply.code(404).send({ error: 'Attachment not found' });
            reply.header('Content-Type', att.contentType || 'application/octet-stream');
            reply.header('Content-Disposition', contentDisposition(att.filename ?? `attachment-${Number(index) + 1}`));
            return reply.send(att.content);
        } catch (err) {
            req.log.error({ err, id, index }, 'failed to read attachment');
            return reply.code(500).send({ error: 'Failed to read attachment' });
        }
    });

    // Delete a single archived email (row + .eml file).
    app.delete('/api/emails/:id', async (req, reply) => {
        const { id } = req.params as { id: string };
        const email = getEmail(id);
        if (!email) return reply.code(404).send({ error: 'Email not found' });
        const absPath = safeArchivePath(email.emlPath);
        if (absPath) await unlink(absPath).catch(() => undefined);
        deleteArchivedEmail(id);
        return { ok: true };
    });

    // Delete every archived email in a folder (optionally scoped to one mailbox).
    // Requires the client to send the number of emails it expects to delete
    // (expectedCount). If that no longer matches the current server-side count
    // — e.g. a run archived more mail since the UI last loaded — we refuse with
    // 409 instead of silently deleting a different set than the user confirmed.
    app.post('/api/emails/delete-folder', async (req, reply) => {
        const { folder, sourceId, expectedCount } = (req.body ?? {}) as {
            folder?: string;
            sourceId?: string;
            expectedCount?: number;
        };
        if (!folder) return reply.code(400).send({ error: 'folder required' });
        if (typeof expectedCount !== 'number' || !Number.isInteger(expectedCount) || expectedCount < 0) {
            return reply.code(400).send({ error: 'expectedCount (non-negative integer) required' });
        }

        const emails = emailsInFolder(folder, sourceId);
        if (emails.length !== expectedCount) {
            return reply.code(409).send({
                error: 'Folder contents changed since you last loaded them; reload and try again.',
                expectedCount,
                actualCount: emails.length,
            });
        }

        for (const e of emails) {
            const absPath = safeArchivePath(e.emlPath);
            if (absPath) await unlink(absPath).catch(() => undefined);
        }
        const deleted = deleteEmailsInFolder(folder, sourceId);
        return { deleted };
    });
}
