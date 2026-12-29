const mongoose = require('mongoose');
const uri = process.env.SOURCING_MONGO_URI?.trim();
const options = { serverSelectionTimeoutMS: 8000, bufferCommands: false };
const db = uri ? mongoose.createConnection(uri, options) : mongoose.connection;
let retryInitialConnection = async () => {};
if (uri) {
  db.on('error', () => console.error('Sourcing database unavailable. Check SOURCING_MONGO_URI and network access.'));
  // The driver recovers established connections, but an initial failure needs a fresh open.
  let delay = 30000;
  let timer;
  let initialFailure = false;
  let lastAttempt = Date.now();
  const retry = () => {
    timer = setTimeout(reconnect, delay);
    timer.unref();
  };
  async function reconnect() {
    if (!initialFailure || db.readyState !== 0 || Date.now()-lastAttempt < 15000) return;
    clearTimeout(timer);
    lastAttempt = Date.now();
    try { await db.openUri(uri, options); initialFailure = false; }
    catch { delay = Math.min(delay * 2, 300000); retry(); }
  }
  retryInitialConnection = reconnect;
  db.asPromise().catch(() => { initialFailure = true; retry(); }); // Never redirect failed writes to the primary database.
}
module.exports = (name, schema) => {
  if (uri) {
    // Resolve ATS references on the primary connection, including nested job/client populations.
    schema.eachPath((_, field) => {
      const ref = field.options.ref;
      if (['User', 'Job', 'Client'].includes(ref)) field.options.ref = () => mongoose.model(ref);
    });
  }
  return db.model(name, schema);
};
module.exports.retry = retryInitialConnection;
