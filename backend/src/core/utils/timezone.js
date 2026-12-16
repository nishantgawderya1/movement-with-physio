'use strict';

const Joi = require('joi');

module.exports = Joi.string().trim().max(64).custom((zone, helpers) => {
  try {
    new Intl.DateTimeFormat('en', { timeZone: zone });
    return zone;
  } catch {
    return helpers.message('Enter a valid time zone');
  }
}).default('Asia/Kolkata');
