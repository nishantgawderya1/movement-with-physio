'use strict';

const Joi = require('joi');

const sendOTPSchema = Joi.object({
  phone: Joi.string()
    .pattern(/^\+?[1-9]\d{7,14}$/)
    .required()
    .messages({
      'string.pattern.base': 'Phone must be a valid international number',
    }),
});

const verifyOTPSchema = Joi.object({
  phone: sendOTPSchema.extract('phone'),
  code: Joi.string().length(6).pattern(/^\d+$/).required().messages({
    'string.length': 'OTP must be exactly 6 digits',
    'string.pattern.base': 'OTP must be numeric',
  }),
});

const initMeSchema = Joi.object({
  role: Joi.string().valid('patient', 'therapist').required(),
  name: Joi.string().trim().max(120).allow('', null),
  onboardingCompleted: Joi.boolean(),
}).required();

module.exports = { sendOTPSchema, verifyOTPSchema, initMeSchema };
