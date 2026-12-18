const mongoose = require('mongoose');
const { uri, connect } = require('./secondary');
const db = uri ? connect() : mongoose.connection;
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
