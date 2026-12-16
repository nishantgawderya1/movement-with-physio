'use strict';

const schema = require('./envSchema');
const { error, value: env } = schema.validate(process.env, { allowUnknown: true, abortEarly: false });

if (error) {
  const missing = error.details.map((d) => '  - ' + d.path.join('.') + ' (' + d.type + ')').join('\n');
  throw new Error(`Environment validation failed:\n${missing}`);
}

module.exports = env;
