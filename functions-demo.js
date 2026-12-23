'use strict';
/**
 * The public demo: sample data in memory, pick a role, no password. Deployed by scripts/deploy-demo.sh to its own site.
 * It never connects to Firestore, so nothing done here can reach real records. The live system is functions.js.
 */
process.env.TZ = 'Asia/Kolkata';
process.env.ERP_STORE = 'json';
process.env.ERP_DATA_DIR = require('path').join(require('os').tmpdir(), 'raajply-demo');
process.env.ERP_NO_BACKUP = '1';
process.env.ERP_SECRET = 'raajply-public-demo'; // not a secret: anyone may enter the demo without a password

const { onRequest } = require('firebase-functions/v2/https');
let handler = null;
// One instance, so everyone in the demo sees the same data. It starts fresh after a quiet spell.
exports.demo = onRequest({ region: 'asia-south1', memory: '512MiB', timeoutSeconds: 60, maxInstances: 1, concurrency: 80, invoker: 'public' }, (req, res) => {
  if (!handler) handler = require('./server/server').createHandler();
  return handler(req, res);
});
