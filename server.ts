import express from 'express';
import path from 'path';
import dotenv from 'dotenv';
import {
  createApiSafetyMiddleware,
  createHeavyEndpointRateLimiter,
  resolveSafeServerBind,
} from './server/middleware/safety.ts';
import { createAnalyticsRouter } from './server/routes/analytics.ts';
import { createMediaRouter } from './server/routes/media.ts';
import { createPrivateDocsRouter } from './server/routes/privateDocs.ts';
import { createRunsRouter } from './server/routes/runs.ts';
import { createSocialGatesRouter } from './server/routes/socialGates.ts';
import { createStateRouter } from './server/routes/state.ts';
import { createStudioOpsRouter } from './server/routes/studioOps.ts';
import { createTreasuryRouter } from './server/routes/treasury.ts';
import { createTrendsAndIdeasRouter } from './server/routes/trendsAndIdeas.ts';
import { createWorkflowsRouter } from './server/routes/workflows.ts';

dotenv.config();

const PORT = Number(process.env.PORT) || 3000;

async function startServer() {
  const app = express();
  const captureRawBody = (req: express.Request, _res: express.Response, buf: Buffer) => {
    (req as express.Request & { rawBody?: string }).rawBody = buf.toString('utf8');
  };
  app.use(express.json({ limit: '25mb', verify: captureRawBody }));
  app.use(express.urlencoded({ extended: true, limit: '2mb', verify: captureRawBody }));
  app.use(createApiSafetyMiddleware());
  app.use(createHeavyEndpointRateLimiter());

  app.use(createStateRouter());
  app.use(createRunsRouter());
  app.use(createMediaRouter());
  app.use(createSocialGatesRouter());
  app.use(createAnalyticsRouter());
  app.use(createTreasuryRouter());
  app.use(createTrendsAndIdeasRouter());
  app.use(createWorkflowsRouter());
  app.use(createPrivateDocsRouter());
  app.use(createStudioOpsRouter());

  // Vite dev middleware or static production build
  if (process.env.NODE_ENV !== 'production') {
    // Serve a clean no-op /@vite/client shim so HMR WebSocket never attempts to connect in AI Studio preview
    app.get('/@vite/client', (_req, res) => {
      res.type('application/javascript').send(`
const sheetsMap = new Map();
export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    document.head.appendChild(style);
    sheetsMap.set(id, style);
  } else {
    style.textContent = content;
  }
}
export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style) {
    document.head.removeChild(style);
    sheetsMap.delete(id);
  }
}
export function injectQuery(url) { return url; }
export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    decline() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}
export class ErrorOverlay extends HTMLElement {}
`);
    });

    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const { host } = resolveSafeServerBind(process.env);
  app.listen(PORT, host, () => {
    console.log(`ZeroRun Studio server listening on http://${host}:${PORT}`);
  });
}

startServer();
