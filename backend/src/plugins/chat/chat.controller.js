'use strict';

const User = require('../../models/User.model');
const Booking = require('../../models/Booking.model');
const ApiError = require('../../core/utils/ApiError');
const catchAsync = require('../../core/utils/asyncHandler');
const responseHelper = require('../../core/utils/apiResponse');
const { resolveMongoUserId } = require('../../core/utils/resolveMongoUserId');

const createController = (container) => {
  const chatService = container.chat || require('./chat.service')(container);

  const getMyRooms = catchAsync(async (req, res) => {
    const myId = await resolveMongoUserId(req);
    const rooms = await chatService.getUserRooms(myId);
    return responseHelper.success(res, rooms);
  });

  const getRoom = catchAsync(async (req, res) => {
    const myId = await resolveMongoUserId(req);
    const room = await chatService.getRoom(req.params.roomId, myId);
    return responseHelper.success(res, room);
  });

  const deleteRoom = catchAsync(async (req, res) => {
    const myId = await resolveMongoUserId(req);
    await chatService.deleteRoom(req.params.roomId, myId);
    req.app.get('io')?.of('/chat').in(req.params.roomId).socketsLeave(req.params.roomId);
    return responseHelper.success(res, { message: 'Room deleted' });
  });

  const createRoom = catchAsync(async (req, res) => {
    const myId = await resolveMongoUserId(req);
    const { participantIds } = req.body;
    // Always include current user (as a Mongo ObjectId) in participants.
    const participants = [...new Set([...participantIds, myId])];
    if (participants.length !== 2) throw new ApiError(422, 'Select one conversation partner.');
    const target = participants.find((id) => id !== myId);
    // Patients can initiate a consultation with a verified professional.
    // Therapists can initiate only with their own patients.
    const allowed = req.user.role === 'patient'
      ? await User.exists({ _id: target, role: 'therapist', isVerified: true })
      : req.user.role === 'therapist' && await Booking.exists({
        patientId: target, therapistId: myId, status: { $in: ['confirmed', 'completed'] },
      });
    if (!allowed) throw new ApiError(403, 'This conversation is unavailable.');
    const room = await chatService.createRoom(participants);
    return responseHelper.success(res, room, 201);
  });

  const getMessages = catchAsync(async (req, res) => {
    const { roomId } = req.params;
    const { afterSeq, limit } = req.query;
    const myId = await resolveMongoUserId(req);
    await chatService.getRoom(roomId, myId);
    const messages = await chatService.getMessages(roomId, Number(afterSeq) || 0, Number(limit) || 50);
    return responseHelper.success(res, messages);
  });

  const sendMessage = catchAsync(async (req, res) => {
    const myId = await resolveMongoUserId(req);
    const { roomId } = req.params;
    const { text } = req.body;
    const message = await chatService.sendMessage(roomId, myId, text);
    return responseHelper.success(res, message, 201);
  });

  const markRead = catchAsync(async (req, res) => {
    const myId = await resolveMongoUserId(req);
    const { roomId } = req.params;
    await chatService.markRead(roomId, myId);
    return responseHelper.success(res, { message: 'Marked as read' });
  });

  return {
    getMyRooms,
    getRoom,
    deleteRoom,
    createRoom,
    getMessages,
    sendMessage,
    markRead,
  };
};

module.exports = {
  createController,
};
