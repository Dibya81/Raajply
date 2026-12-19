'use strict';
/**
 * Starting data for the live system: plywood types, wood species, locations and store items are set up,
 * but every rate, balance, party, vehicle and person is left for Raajply to enter.
 */
const { today } = require('./util');

function blank() {
  const d = require('./seed').generate({ days: 7 });
  const db = Object.fromEntries(Object.entries(d).map(([k, v]) => [k, Array.isArray(v) ? [] : {}]));
  const t = today();
  db.meta = { version: 2, generatedAt: new Date().toISOString(), dataFrom: t, demo: false };
  db.company = { name: 'Raajply', short: 'Raajply', gstin: '', state: 'Karnataka', address: '', phone: '', email: '', pan: '', bank: '', eInvoice: false, demo: false, booksIn: 'Tally', openingBank: 0, openingCash: 0 };
  db.locations = d.locations;
  db.species = d.species.map((s) => ({ ...s, logRate: 0 }));
  db.products = d.products.map((p) => ({ ...p, rate: 0, reorder: 0 }));
  db.storeItems = d.storeItems.map((i) => ({ ...i, rate: 0, reorder: 0 }));
  return db;
}

module.exports = { blank };
