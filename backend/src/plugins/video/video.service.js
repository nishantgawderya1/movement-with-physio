'use strict';

const { computeCanJoin } = require('./videoCall.controller');
const mongoose = require('mongoose');
const VideoCall = require('../../models/VideoCall.model');
const ApiError = require('../../core/utils/ApiError');
const logger = require('../../core/utils/logger');
const { NOTIFICATION_TYPES } = require('../../core/utils/constants');
const { addJob } = require('../../core/jobs/jobQueue');

/**
 * Authorization primitive for the socket `join_call` handler. Loads the
 * VideoCall and verifies `mongoId` is in its participants. Extracted as
 * a pure async function so the gate is unit-testable without standing up
 * a Socket.IO server.
 *
 * Throws with a `statusCode` and `code` so the caller can translate to
 * either an HTTP response or a socket `error` emit uniformly.
 *
 * @param {string} callId
 * @param {string} mongoId - caller's Mongo User._id (string)
 * @returns {Promise<{ call: VideoCall }>}
 * @throws { statusCode: 400 | 403 | 404 | 409, code: string }
 */
async function gateJoinCall(callId, mongoId) {
  if (!mongoose.isValidObjectId(callId)) {
    throw Object.assign(new Error('Invalid call id'), { statusCode: 400, code: 'BAD_CALL_ID' });
  }
  const call = await VideoCall.findById(callId).select('participants scheduledAt status').lean();
  if (!call) {
    throw Object.assign(new Error('Video call not found'), { statusCode: 404, code: 'CALL_NOT_FOUND' });
  }
  const isParticipant = call.participants.some((p) => String(p) === String(mongoId));
  if (!isParticipant) {
    throw Object.assign(new Error('Not a participant'), { statusCode: 403, code: 'NOT_PARTICIPANT' });
  }
  if (!computeCanJoin(call)) {
    throw new ApiError(409, 'Cannot join call right now', { code: 'CALL_NOT_JOINABLE' });
  }
  return { call };
}

class VideoService {
  constructor(container) {
    this.videoProvider = container.video;
    this.messaging = container.messaging;
    this.notification = container.notification;
  }

  /**
   * Create a new video call.
   * @param {string} initiatorId
   * @param {string[]} participantIds
   * @param {string} [roomId]
   * @returns {Promise<VideoCall>}
   */
  async createCall(initiatorId, participantIds, roomId = null) {
    const participants = [...new Set([...participantIds, initiatorId])];
    
    const call = await VideoCall.create({
      participants,
      initiatedBy: initiatorId,
      roomId,
      status: 'initiated',
    });

    // Notify other participants via push (queued)
    const otherParticipants = participantIds.filter(p => p.toString() !== initiatorId.toString());
    for (const participantId of otherParticipants) {
      await addJob('send_notification', {
        userId: participantId,
        title: 'Incoming Video Call',
        body: 'You have an incoming video call',
        type: NOTIFICATION_TYPES.VIDEO_CALL,
        data: { callId: call._id.toString() },
      });
    }

    return call;
  }

  /**
   * Get call details.
   * @param {string} callId
   * @returns {Promise<VideoCall>}
   */
  async getCall(callId) {
    const call = await VideoCall.findById(callId).populate('participants', 'name role');
    if (!call) {
      throw new ApiError(404, 'Video call not found', { code: 'CALL_NOT_FOUND' });
    }
    return call;
  }

  /**
   * Ends a video call.
   *
   * @param {string|ObjectId} callId
   * @param {string|null} endedByUserId - When non-null, the caller is
   *   treated as an external (user-initiated) request and must be a
   *   participant of the call; throws 403 NOT_PARTICIPANT otherwise.
   *   When null, the caller is treated as internal (lifecycle
   *   reconciliation, scheduled cleanup, etc.) and the participant
   *   check is bypassed by contract. Internal callers MUST verify
   *   their own authority before invoking this with null.
   * @returns {Promise<VideoCall|null>}
   */
  async endCall(callId, endedByUserId = null) {
    const call = await VideoCall.findById(callId);
    if (!call || call.status === 'ended') return call;

    // Defense in depth — REST controller and socket handler both gate
    // via loadCallForParticipant / socket.rooms membership before
    // reaching here. This is the backstop for any future caller that
    // forgets. The call doc is already loaded, so the check is in-memory
    // at zero extra DB cost. Internal callers (endedByUserId === null)
    // bypass by contract; see JSDoc above.
    if (endedByUserId) {
      const isParticipant = call.participants.some(
        (p) => String(p) === String(endedByUserId)
      );
      if (!isParticipant) {
        throw Object.assign(new Error('Not a participant'), {
          statusCode: 403,
          code: 'NOT_PARTICIPANT',
        });
      }
    }

    call.status = 'ended';
    call.endedAt = new Date();
    if (call.startedAt) {
      call.durationSeconds = Math.floor((call.endedAt - call.startedAt) / 1000);
    }
    // Sync joinState so HTTP /leave and socket end_call agree
    if (endedByUserId) {
      const key = endedByUserId.toString();
      const existing = call.joinState?.get?.(key) || {};
      call.joinState.set(key, { joinedAt: existing.joinedAt || null, leftAt: new Date() });
    }
    await call.save();
    this.messaging.emitToRoomOnNamespace('/video', `call:${callId}`, 'call_ended', { callId, endedBy: endedByUserId });
    return call;
  }
}

module.exports = (container) => new VideoService(container);
module.exports.gateJoinCall = gateJoinCall;
