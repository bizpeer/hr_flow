import { createExportDocsService } from './server.js';

const port = Number(process.env.EXPORT_DOCS_PORT || 4310);
const host = process.env.EXPORT_DOCS_HOST || '127.0.0.1';

const { server } = createExportDocsService({
  sharedSecret: process.env.EXPORT_DOCS_SHARED_SECRET || undefined,
});

server.listen(port, host, () => {
  process.stdout.write(`HR Flow Export Docs Webservice listening on http://${host}:${port}\n`);
});
