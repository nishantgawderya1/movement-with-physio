'use strict';

const catchAsync = require('../../core/utils/asyncHandler');
const responseHelper = require('../../core/utils/apiResponse');
const { resolveMongoUserId } = require('../../core/utils/resolveMongoUserId');
const Booking = require('../../models/Booking.model');
const ChatRoom = require('../../models/ChatRoom.model');
const ApiError = require('../../core/utils/ApiError');
const { loadCallForParticipant } = require('./videoCall.controller');

const createController = (container) => {
  const videoService = require('./video.service')(container);

  const createCall = catchAsync(async (req, res) => {
    const { participantIds, roomId } = req.body;
    const initiator = await resolveMongoUserId(req);
    const [other] = participantIds;
    const paired = await Booking.exists({
      $or: [
        { patientId: initiator, therapistId: other },
        { therapistId: initiator, patientId: other },
      ],
      status: { $in: ['confirmed', 'completed'] },
    });
    if (!paired) throw new ApiError(403, 'A care relationship is required.');
    if (roomId && !await ChatRoom.exists({
      _id: roomId, isActive: true, participants: { $all: [initiator, other], $size: 2 },
    })) throw new ApiError(403, 'This room does not belong to these participants.');
    const call = await videoService.createCall(initiator, participantIds, roomId);
    return responseHelper.success(res, call, 201);
  });

  const endCall = catchAsync(async (req, res) => {
    const { call, userId } = await loadCallForParticipant(req);
    await videoService.endCall(call._id, userId);
    return responseHelper.success(res, { message: 'Call ended' });
  });

  return {
    createCall,
    endCall,
  };
};

module.exports = {
  createController,
};
