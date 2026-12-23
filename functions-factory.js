'use strict';
/** Cloud Function for the factory app (/api/f/*). Separate from `api`, so neither deployment changes the other's settings. */
process.env.TZ = 'Asia/Kolkata';
process.env.ERP_STORE = 'firestore';

const { onRequest } = require('firebase-functions/v2/https');
const { onSchedule } = require('firebase-functions/v2/scheduler');

exports.factory = onRequest({ region: 'asia-south1', memory: '512MiB', timeoutSeconds: 90, maxInstances: 4, concurrency: 40, invoker: 'public' }, (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (!url.pathname.startsWith('/api/f/')) { res.writeHead(404, { 'Content-Type': 'application/json' }); return res.end('{"error":"Not found"}'); }
  return require('./server/factory').handle(req, res, url.pathname, Object.fromEntries(url.searchParams));
});

// Reads the Google Sheet every 5 minutes, so alerts come even when nobody has the app open.
exports.factorysheet = onSchedule({ schedule: 'every 5 minutes', region: 'asia-south1', timeZone: 'Asia/Kolkata', memory: '512MiB', timeoutSeconds: 90, maxInstances: 1 }, () => require('./server/factory').tick());
