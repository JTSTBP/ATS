const mongoose = require('mongoose');
const uri = process.env.SOURCING_MONGO_URI?.trim();
const db = uri ? mongoose.createConnection(uri, { serverSelectionTimeoutMS: 8000, bufferCommands: false }) : mongoose.connection;
if (uri) {
  db.on('error', () => console.error('Sourcing database unavailable. Check SOURCING_MONGO_URI and network access.'));
  db.asPromise().catch(() => {}); // Connection errors are reported above. Never redirect failed writes.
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
