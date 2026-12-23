import express from 'express';
import path from 'path';
import { createServer as createViteServer } from 'vite';

import generateHandler from './api/generate.ts';
import planificationsHandler from './api/planifications.ts';
import examsHandler from './api/exams.ts';
import ibCriteriaHandler from './api/ib-criteria.ts';
import modRequestsHandler from './api/modification-requests.ts';
import templateHandler from './api/template.ts';
import usersHandler from './api/users.ts';
import onlineEvaluationsHandler from './api/online-evaluations.ts';
import imageProxyHandler from './api/image-proxy.ts';
import studentBookletsHandler from './api/student-booklets.ts';

async function startServer() {
  const app = express();
  const PORT = parseInt(process.env.PORT || '3000', 10);

  // Body parsers
  app.use(express.json({ limit: '50mb' }));
  app.use(express.urlencoded({ extended: true, limit: '50mb' }));

  // API Routes
  app.all('/api/generate', (req, res) => generateHandler(req as any, res as any));
  app.all('/api/planifications', (req, res) => planificationsHandler(req as any, res as any));
  app.all('/api/exams', (req, res) => examsHandler(req as any, res as any));
  app.all('/api/ib-criteria', (req, res) => ibCriteriaHandler(req as any, res as any));
  app.all('/api/modification-requests', (req, res) => modRequestsHandler(req as any, res as any));
  app.all('/api/template', (req, res) => templateHandler(req as any, res as any));
  app.all('/api/users', (req, res) => usersHandler(req as any, res as any));
  app.all('/api/online-evaluations', (req, res) => onlineEvaluationsHandler(req as any, res as any));
  app.all('/api/image-proxy', (req, res) => imageProxyHandler(req as any, res as any));
  app.all('/api/student-booklets', (req, res) => studentBookletsHandler(req as any, res as any));

  app.get('/api/health', (req, res) => {
    res.json({ status: 'ok', time: new Date().toISOString() });
  });

  // Database offline error middleware
  app.use((err: any, req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (
      err.name === 'MongooseError' ||
      err.name === 'MongoNetworkError' ||
      err.name === 'MongoServerSelectionError' ||
      err.message?.includes('buffering timed out') ||
      err.message?.includes('ECONNREFUSED')
    ) {
      console.warn('[AI Studio] Database offline — returning mock empty response');
      if (req.method === 'GET') {
        return res.json(req.path.endsWith('s') || req.path.endsWith('s/') ? [] : {});
      }
      return res.status(503).json({ error: 'Service temporarily unavailable (database offline)' });
    }
    console.error('[Server Error]', err);
    res.status(500).json({ error: 'Internal Server Error', message: err?.message || String(err) });
  });

  // Vite middleware for dev or static files for prod
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(
      express.static(distPath, {
        setHeaders: (res, filePath) => {
          if (filePath.endsWith('.html')) {
            res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
          } else if (filePath.includes(`${path.sep}assets${path.sep}`)) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          }
        },
      })
    );
    app.get('*all', (req, res) => {
      if (
        req.path.startsWith('/assets/') ||
        req.path.startsWith('/api/') ||
        /\.[a-z0-9]+$/i.test(req.path)
      ) {
        return res.status(404).end();
      }
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on http://0.0.0.0:${PORT}`);
  });

  const handleShutdown = () => {
    server.close(() => {
      process.exit(0);
    });
  };
  process.on('SIGTERM', handleShutdown);
  process.on('SIGINT', handleShutdown);
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
});
