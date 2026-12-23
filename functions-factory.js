'use strict';
/** Cloud Function for the factory app (/api/f/*). Separate from `api`, so neither deployment changes the other's settings. */
process.env.TZ = 'Asia/Kolkata';
process.env.ERP_STORE = 'firestore';

const { onRequest } = require('firebase-functions/v2/https');

exports.factory = onRequest({ region: 'asia-south1', memory: '512MiB', timeoutSeconds: 90, maxInstances: 4, concurrency: 40, invoker: 'public' }, (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (!url.pathname.startsWith('/api/f/')) { res.writeHead(404, { 'Content-Type': 'application/json' }); return res.end('{"error":"Not found"}'); }
  return require('./server/factory').handle(req, res, url.pathname, Object.fromEntries(url.searchParams));
});
