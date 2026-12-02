import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PUBLIC_DIR = path.resolve(__dirname, 'public');

const MIME_TYPES = Object.freeze({
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
});

function getMimeType(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  return MIME_TYPES[ext] || 'application/octet-stream';
}

function sendResponse(res, statusCode, headers, body, isHead = false) {
  res.writeHead(statusCode, {
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    ...headers,
  });
  if (isHead || body === undefined || body === null) {
    res.end();
    return;
  }
  res.end(body);
}

async function statSafe(targetPath) {
  try {
    return await fs.stat(targetPath);
  } catch {
    return null;
  }
}

export function createAppServer({ publicDir = PUBLIC_DIR } = {}) {
  const resolvedPublicDir = path.resolve(publicDir);

  return http.createServer(async (req, res) => {
    try {
      const method = (req.method || 'GET').toUpperCase();
      const isHead = method === 'HEAD';

      if (method !== 'GET' && method !== 'HEAD') {
        sendResponse(
          res,
          405,
          { 'Content-Type': 'application/json; charset=utf-8', Allow: 'GET, HEAD' },
          JSON.stringify({ ok: false, error: 'Method Not Allowed' }),
          isHead,
        );
        return;
      }

      const reqUrl = new URL(req.url || '/', `http://${req.headers.host || '127.0.0.1'}`);

      let pathname;
      try {
        pathname = decodeURIComponent(reqUrl.pathname);
      } catch {
        sendResponse(
          res,
          400,
          { 'Content-Type': 'text/plain; charset=utf-8' },
          'Bad Request: Invalid URL encoding',
          isHead,
        );
        return;
      }

      if (pathname === '/api/health') {
        const payload = JSON.stringify({
          ok: true,
          service: 'integrated-lab-workbench',
          uptimeSec: Math.floor(process.uptime()),
        });
        sendResponse(
          res,
          200,
          { 'Content-Type': 'application/json; charset=utf-8' },
          payload,
          isHead,
        );
        return;
      }

      if (pathname.startsWith('/api/')) {
        sendResponse(
          res,
          404,
          { 'Content-Type': 'application/json; charset=utf-8' },
          JSON.stringify({ ok: false, error: 'API endpoint not found' }),
          isHead,
        );
        return;
      }

      if (pathname.includes('\0')) {
        sendResponse(res, 400, { 'Content-Type': 'text/plain; charset=utf-8' }, 'Bad Request', isHead);
        return;
      }

      const relativePath = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
      let filePath = path.resolve(resolvedPublicDir, relativePath);

      const insidePublic =
        filePath === resolvedPublicDir || filePath.startsWith(resolvedPublicDir + path.sep);
      if (!insidePublic) {
        sendResponse(res, 403, { 'Content-Type': 'text/plain; charset=utf-8' }, 'Forbidden', isHead);
        return;
      }

      let stats = await statSafe(filePath);
      if (stats?.isDirectory()) {
        filePath = path.join(filePath, 'index.html');
        stats = await statSafe(filePath);
      }

      if (!stats || !stats.isFile()) {
        const ext = path.extname(pathname).toLowerCase();
        const shouldSpaFallback = !ext || ext === '.html';

        if (shouldSpaFallback) {
          const fallbackPath = path.join(resolvedPublicDir, 'index.html');
          const fallbackStats = await statSafe(fallbackPath);
          if (fallbackStats?.isFile()) {
            const html = await fs.readFile(fallbackPath);
            sendResponse(
              res,
              200,
              { 'Content-Type': 'text/html; charset=utf-8', 'Content-Length': html.byteLength },
              html,
              isHead,
            );
            return;
          }
        }

        sendResponse(res, 404, { 'Content-Type': 'text/plain; charset=utf-8' }, 'Not Found', isHead);
        return;
      }

      const content = await fs.readFile(filePath);
      sendResponse(
        res,
        200,
        {
          'Content-Type': getMimeType(filePath),
          'Content-Length': content.byteLength,
        },
        content,
        isHead,
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Internal Server Error';
      sendResponse(
        res,
        500,
        { 'Content-Type': 'text/plain; charset=utf-8' },
        `Internal Server Error: ${message}`,
      );
    }
  });
}

function isDirectRun() {
  if (!process.argv[1]) return false;
  const entry = path.resolve(process.argv[1]);
  return entry.toLowerCase() === __filename.toLowerCase();
}

if (isDirectRun()) {
  const host = process.env.HOST || '127.0.0.1';
  const port = Number(process.env.PORT) || 4173;
  const server = createAppServer();

  server.listen(port, host, () => {
    const addr = server.address();
    const actualPort = typeof addr === 'object' && addr ? addr.port : port;
    console.log(`[综合 Lab 练习站] 本地服务已启动: http://${host}:${actualPort}`);
    console.log('[综合 Lab 练习站] 健康检查: /api/health  |  按 Ctrl+C 退出');
  });

  let shuttingDown = false;
  const shutdown = (signal) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`\n[综合 Lab 练习站] 收到 ${signal}，正在优雅关闭服务...`);
    const forceTimer = setTimeout(() => process.exit(0), 2000);
    forceTimer.unref();
    server.close(() => {
      clearTimeout(forceTimer);
      process.exit(0);
    });
    if (typeof server.closeAllConnections === 'function') {
      server.closeAllConnections();
    }
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}
