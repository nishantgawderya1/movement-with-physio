'use strict';

const { Router } = require('express');
const { createController } = require('./video.controller');
const { getIceConfig } = require('./iceConfig.controller');
const videoCallController = require('./videoCall.controller');
const authMiddleware = require('../../core/middleware/authMiddleware');
const socketAuthMiddleware = require('../../core/middleware/socketAuthMiddleware');
const validate = require('../../core/middleware/validate');
const videoValidation = require('./video.validation');
const PluginBase = require('../../core/plugins/PluginBase');
const auditLog = require('../../core/middleware/auditLog');
const logger = require('../../core/utils/logger');
const { gateJoinCall } = require('./video.service');

class VideoPlugin extends PluginBase {
  get name() { return 'video'; }
  get version() { return '1.0.0'; }

  async register(app, container) {
    const controller = createController(container);
    const videoService = require('./video.service')(container);
    const router = Router();

    // REST Routes
    router.post('/calls', authMiddleware, auditLog('CREATE_VIDEO_CALL', 'video'), validate(videoValidation.createCall), controller.createCall);
    // Phase 2: enriched call view — participant-checked, includes canJoin,
    // otherParty, assessmentMode. Replaces the legacy thin getCall (legacy
    // version pre-Phase-2 returned a populated mongoose doc without
    // participant enforcement; nothing in the live mobile apps depended
    // on the old shape so we're upgrading in-place).
    router.get('/calls/:callId', authMiddleware, validate(videoValidation.getCall, { source: 'params' }), videoCallController.getCall);
    router.post('/calls/:callId/end', authMiddleware, auditLog('END_VIDEO_CALL', 'video'), controller.endCall);

    // Metered ICE config endpoint — returns short-lived TURN credentials.
    router.get('/ice-config', authMiddleware, getIceConfig);

    // Phase 2: call lifecycle — join records the participant and returns
    // ICE config inline; leave finalizes state and triggers the PDF job.
    router.post('/calls/:callId/join', authMiddleware, auditLog('JOIN_VIDEO_CALL', 'video'), videoCallController.joinCall);
    router.post('/calls/:callId/leave', authMiddleware, auditLog('LEAVE_VIDEO_CALL', 'video'), videoCallController.leaveCall);

    app.use('/api/v1/video', router);

    // Socket.IO Handlers
    const io = app.get('io');
    if (io) {
      this.setupSocketHandlers(io, videoService, container.auth);
    }
  }

  setupSocketHandlers(io, videoService, authProvider) {
    const videoNamespace = io.of('/video');

    // Namespace middleware does NOT cascade from root io.use() — see
    // chat/index.js:64. Without this, socket.data.user is undefined and
    // every connection silently bails at the `if (!userId) return;` below.
    videoNamespace.use(socketAuthMiddleware(authProvider));

    videoNamespace.on('connection', (socket) => {
      // The namespace middleware resolved the role and Mongo id before
      // 'connect'. Install the listeners synchronously for fast clients.
      const { mongoId } = socket.data.user;
      socket.join('user:' + mongoId);

      socket.on('join_call', async (payload, acknowledge) => {
        const callId = payload?.callId;
        try {
          if (typeof callId !== 'string' || !/^[a-f0-9]{24}$/.test(callId)) {
            throw Object.assign(new Error('Invalid call id'), { code: 'BAD_CALL_ID' });
          }
          await gateJoinCall(callId, mongoId);
          if (!socket.connected) return;
          const room = 'call:' + callId;
          await socket.join(room);
          const peers = await videoNamespace.in(room).fetchSockets();
          const peerPresent = peers.some((peer) => peer.data.user.mongoId !== mongoId);
          socket.to(room).emit('user_joined', { callId, userId: mongoId });
          if (typeof acknowledge === 'function') acknowledge({ ok: true, peerPresent });
        } catch (err) {
          const error = {
            ok: false, callId,
            code: err.statusCode ? err.code : 'JOIN_FAILED',
            message: err.statusCode ? err.message : 'Could not join call',
          };
          if (typeof acknowledge === 'function') acknowledge(error);
          else socket.emit('error', error);
        }
      });

      for (const [event, field] of [['offer', 'offer'], ['answer', 'answer'], ['ice_candidate', 'candidate']]) {
        socket.on(event, (payload) => {
          const callId = payload?.callId;
          if (typeof callId !== 'string' || !socket.rooms.has('call:' + callId)) return;
          socket.to('call:' + callId).emit(event, {
            callId, from: mongoId, to: payload.to, [field]: payload[field],
          });
        });
      }

      socket.on('end_call', async (payload) => {
        const callId = payload?.callId;
        if (typeof callId !== 'string' || !socket.rooms.has('call:' + callId)) return;
        try {
          await videoService.endCall(callId, mongoId);
        } catch (error) {
          logger.warn({ event: 'VIDEO_END_FAILED', callId, code: error.code });
          socket.emit('error', { code: 'END_FAILED', callId, message: 'Could not end call' });
        }
      });

      // A transport interruption is recoverable. Let a reconnecting peer
      // rejoin without ending the appointment for both participants.
      socket.on('disconnecting', () => {
        for (const room of socket.rooms) {
          if (room.startsWith('call:')) {
            socket.to(room).emit('user_left', { callId: room.slice(5), userId: mongoId });
          }
        }
      });
    });
  }
}

module.exports = VideoPlugin;
