import type http from 'node:http';
import { onRequest } from 'firebase-functions/v2/https';

let cachedHandlerPromise: Promise<
  (req: http.IncomingMessage, res: http.ServerResponse) => Promise<void>
> | null = null;

function getHandler() {
  if (!cachedHandlerPromise) {
    cachedHandlerPromise = (async () => {
      const [{ createFirebaseExportBackend }, { createExportDocsService }] = await Promise.all([
        import('./firebase-adapter.js'),
        import('./server.js'),
      ]);
      const backend = createFirebaseExportBackend();
      const svc = createExportDocsService({
        backend,
        allowedOrigins: [
          'https://hr-flow-chj.pages.dev',
          'https://hr-flow.pages.dev',
          'https://work-flow.trade',
          'http://localhost:5173',
          'http://127.0.0.1:5173',
        ],
      });
      return svc.handleRequest;
    })();
  }
  return cachedHandlerPromise;
}

export const exportDocs = onRequest(
  {
    region: 'asia-northeast3',
    memory: '512MiB',
    timeoutSeconds: 120,
    maxInstances: 10,
    invoker: 'public',
  },
  async (req, res) => {
    const handler = await getHandler();
    await handler(req, res);
  },
);
