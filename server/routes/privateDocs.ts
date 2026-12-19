import { Router } from 'express';
import { readdirSync, readFileSync, statSync, unlinkSync, writeFileSync } from 'fs';
import path from 'path';

export function createPrivateDocsRouter(): Router {
  const router = Router();

  // Generic Private Local PDFs (stored in gitignored .data/private-docs)
  const PRIVATE_DOCS_DIR = path.resolve(process.cwd(), '.data', 'private-docs');
  const SAFE_PDF_FILENAME_RE = /^[a-zA-Z0-9._-]+\.pdf$/;

  const resolveSafePrivatePdf = (rawFilename: string): string | null => {
    if (!rawFilename || rawFilename !== path.basename(rawFilename)) return null;
    if (rawFilename.includes('..') || !SAFE_PDF_FILENAME_RE.test(rawFilename)) return null;
    const resolved = path.resolve(PRIVATE_DOCS_DIR, rawFilename);
    if (!resolved.startsWith(PRIVATE_DOCS_DIR + path.sep)) return null;
    return resolved;
  };

  router.get('/api/private-docs', (_req, res) => {
    try {
      let names: string[] = [];
      try {
        names = readdirSync(PRIVATE_DOCS_DIR);
      } catch {
        res.json({ files: [] });
        return;
      }
      const files = names
        .filter((name) => SAFE_PDF_FILENAME_RE.test(name) && !name.includes('..'))
        .map((filename) => {
          const resolved = resolveSafePrivatePdf(filename);
          if (!resolved) return null;
          try {
            const st = statSync(resolved);
            if (!st.isFile()) return null;
            return {
              filename,
              sizeBytes: st.size,
              updatedAt: st.mtime.toISOString(),
            };
          } catch {
            return null;
          }
        })
        .filter((item): item is { filename: string; sizeBytes: number; updatedAt: string } => Boolean(item))
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
      res.setHeader('Cache-Control', 'no-store');
      res.json({ files });
    } catch {
      res.status(500).json({ error: 'Unable to list local private PDFs.' });
    }
  });

  router.get('/api/private-docs/:filename', (req, res) => {
    const filename = req.params.filename;
    const resolved = resolveSafePrivatePdf(filename);
    if (!resolved) {
      res.status(400).json({ error: 'Invalid PDF filename.' });
      return;
    }
    try {
      const st = statSync(resolved);
      if (!st.isFile()) {
        res.status(404).json({ error: 'PDF file not found.' });
        return;
      }
      const bytes = readFileSync(resolved);
      const isDownload = req.query.download === '1';
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader(
        'Content-Disposition',
        `${isDownload ? 'attachment' : 'inline'}; filename="${filename}"`
      );
      res.send(bytes);
    } catch {
      res.status(404).json({ error: 'PDF file not found.' });
    }
  });

  router.delete('/api/private-docs/:filename', (req, res) => {
    const filename = req.params.filename;
    const resolved = resolveSafePrivatePdf(filename);
    if (!resolved) {
      res.status(400).json({ error: 'Invalid PDF filename.' });
      return;
    }
    try {
      const st = statSync(resolved);
      if (!st.isFile()) {
        res.status(404).json({ error: 'PDF file not found.' });
        return;
      }
      unlinkSync(resolved);
      res.json({ ok: true, deleted: filename });
    } catch {
      res.status(404).json({ error: 'PDF file not found.' });
    }
  });

  // Generic Private Local Roadmap Client Mock-Up (stored only in gitignored .data/private-docs)
  const PRIVATE_MOCKUP_FILE = path.resolve(PRIVATE_DOCS_DIR, 'personal-mockup.json');
  const SAFE_MEDIA_FILENAME_RE = /^[a-zA-Z0-9._-]+\.(jpg|jpeg|png|webp)$/i;

  const resolveSafePrivateMedia = (rawFilename: string): string | null => {
    if (!rawFilename || rawFilename !== path.basename(rawFilename)) return null;
    if (rawFilename.includes('..') || !SAFE_MEDIA_FILENAME_RE.test(rawFilename)) return null;
    const resolved = path.resolve(PRIVATE_DOCS_DIR, rawFilename);
    if (!resolved.startsWith(PRIVATE_DOCS_DIR + path.sep)) return null;
    return resolved;
  };

  router.get('/api/private-roadmap-mockup', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      const st = statSync(PRIVATE_MOCKUP_FILE);
      if (!st.isFile()) {
        res.json({ available: false });
        return;
      }
      const parsed = JSON.parse(readFileSync(PRIVATE_MOCKUP_FILE, 'utf-8')) as Record<string, unknown>;
      res.json({ available: true, data: parsed });
    } catch {
      res.json({ available: false });
    }
  });

  router.put('/api/private-roadmap-mockup', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const body = req.body as { data?: unknown };
    if (!body || typeof body.data !== 'object' || body.data === null || Array.isArray(body.data)) {
      res.status(400).json({ error: 'Valid mockup data object is required.' });
      return;
    }
    const serialized = JSON.stringify(body.data, null, 2);
    if (serialized.length > 512 * 1024) {
      res.status(413).json({ error: 'Mockup payload exceeds size limit.' });
      return;
    }
    try {
      writeFileSync(PRIVATE_MOCKUP_FILE, serialized, 'utf-8');
      res.json({ ok: true, data: body.data });
    } catch {
      res.status(500).json({ error: 'Unable to save local mockup state.' });
    }
  });

  router.get('/api/private-roadmap-mockup/media/:filename', (req, res) => {
    const filename = req.params.filename;
    const resolved = resolveSafePrivateMedia(filename);
    if (!resolved) {
      res.status(400).json({ error: 'Invalid media filename.' });
      return;
    }
    try {
      const st = statSync(resolved);
      if (!st.isFile()) {
        res.status(404).json({ error: 'Media asset not found.' });
        return;
      }
      const ext = path.extname(filename).toLowerCase();
      const mime =
        ext === '.png'
          ? 'image/png'
          : ext === '.webp'
            ? 'image/webp'
            : 'image/jpeg';
      res.setHeader('Content-Type', mime);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'no-store');
      res.send(readFileSync(resolved));
    } catch {
      res.status(404).json({ error: 'Media asset not found.' });
    }
  });

  return router;
}
