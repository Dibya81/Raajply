'use strict';
/** Cloud Functions entry: the same API as the local server, with data in Firestore. */
process.env.TZ = 'Asia/Kolkata'; // dates on entries and invoices are Indian dates (Google's servers run on UTC)
process.env.ERP_STORE = 'firestore';

const { onRequest } = require('firebase-functions/v2/https');
let handler = null;

exports.api = onRequest({ region: 'asia-south1', memory: '512MiB', timeoutSeconds: 60, maxInstances: 4, concurrency: 40, invoker: 'public' }, (req, res) => {
  // The factory app has its own function with its own login settings (functions-factory.js), so it never answers here
  if (!handler) handler = require('./server/server').createHandler({ factory: false });
  return handler(req, res);
});
