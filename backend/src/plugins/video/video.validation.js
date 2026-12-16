'use strict';

const Joi = require('joi');

const createCall = Joi.object({
  participantIds: Joi.array().items(Joi.string().hex().length(24)).length(1).required(),
  roomId: Joi.string().hex().length(24),
});

const getCall = Joi.object().keys({
  callId: Joi.string().hex().length(24).required(),
});

module.exports = {
  createCall,
  getCall,
};
