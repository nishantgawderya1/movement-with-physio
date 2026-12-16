'use strict';

const { container } = require('../../container');
const { resolveSession } = require('../utils/resolveSession');
const apiResponse = require('../utils/apiResponse');
const logger = require('../utils/logger');

// Provisioning is the one endpoint where an authenticated Clerk identity
// need not have an active Mongo profile. Never infer a role from the JWT.
async function requireIdentity(req, res, next) {
  const bearer = req.headers.authorization;
  if (!bearer || !bearer.startsWith('Bearer ')) {
    return apiResponse.error(res, 'Missing Authorization header', 401, req.correlationId);
  }
  try {
    const { id, email } = await container.auth.verifyToken(bearer.slice(7));
    if (!id) throw new Error('Missing identity');
    req.user = { id, email };
  } catch {
    return apiResponse.error(res, 'Unauthorized', 401, req.correlationId);
  }
  return next();
}

function requireAccount({ allowPending = false } = {}) {
  return (req, res, next) => requireIdentity(req, res, async () => {
    try {
      const session = await resolveSession(req.user, { allowPending });
      if (!session) {
        return apiResponse.error(res, 'An active account is required', 403, req.correlationId);
      }
      req.user = session;
    } catch {
      logger.warn({ event: 'AUTH_USER_LOOKUP_FAILED', correlationId: req.correlationId });
      return apiResponse.error(res, 'Account service unavailable', 503, req.correlationId);
    }
    return next();
  });
}

module.exports = requireAccount();
module.exports.requireIdentity = requireIdentity;
module.exports.allowPending = requireAccount({ allowPending: true });
