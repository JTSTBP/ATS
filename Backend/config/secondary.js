const mongoose = require('mongoose');
const uri = process.env.SOURCING_MONGO_URI?.trim() || process.env.SECONDARY_MONGO_URI?.trim();
let pool;
function connect() {
  if (!uri) throw Error('A dedicated secondary URI is required');
  if (!pool) {
    pool = mongoose.createConnection(uri, {
      ...(process.env.SOURCING_DB_NAME && { dbName: process.env.SOURCING_DB_NAME }),
      serverSelectionTimeoutMS: 8000,
      bufferCommands: false,
    });
    pool.on('error', () => console.error('Secondary database unavailable'));
    pool.asPromise().catch(() => {});
  }
  return pool;
}
function signing() {
  if (!uri || new URL(uri).host === new URL(process.env.MONGO_URI).host)
    throw Error('Distinct secondary host required');
  const db = connect();
  const name = process.env.ESIGN_DB_NAME || 'jobs_territory_esign';
  if (
    !/^[a-zA-Z0-9_-]{1,60}$/.test(name) ||
    [
      db.name,
      process.env.SOURCING_DB_NAME || decodeURIComponent(new URL(uri).pathname.slice(1)) || 'test',
      'admin',
      'local',
      'config',
    ].includes(name)
  )
    throw Error('Invalid signing database');
  return db.useDb(name, { useCache: true });
}
module.exports = { uri, connect, signing };
