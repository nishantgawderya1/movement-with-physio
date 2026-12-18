'use strict';

// Exercise the mounted API and database. External auth, queue, SMS and
// rate-limiting integrations stay local so tests can't bill or message anyone.
jest.mock('../src/core/middleware/rateLimiter', () => {
  const pass = (_req, _res, next) => next();
  return { defaultLimiter: pass, authLimiter: pass };
});
jest.mock('../src/core/jobs/jobQueue', () => ({
  addJob: jest.fn().mockResolvedValue({ id: 'mock' }),
}));
jest.mock('../src/config/redis', () => ({
  getClient: () => ({
    get: async () => null, del: async () => 1, expire: async () => 1, incr: async () => 1,
    set: async () => 'OK', setex: async () => 'OK',
  }),
}));

const request = require('supertest');
const mongoose = require('mongoose');
const { waitForIndexes } = require('../src/config/database');
const Availability = require('../src/models/Availability.model');
const VideoCall = require('../src/models/VideoCall.model');
const { Webhook } = require('svix');
const { connect, close, clearDb } = require('./setup');
const User = require('../src/models/User.model');
const Booking = require('../src/models/Booking.model');
const OTP = require('../src/models/OTP.model');
const AuditLog = require('../src/models/AuditLog.model');
const { container } = require('../src/container');
const createApp = require('../src/app');

const api = '/api/v1';
let app, therapist, patient, outsider;
const primary = (id) => ({
  primaryEmailAddressId: 'primary',
  emailAddresses: [{
    id: 'primary', emailAddress: id + '@example.com', verification: { status: 'verified' },
  }],
});
const as = (method, path, id) => request(app)[method](api + path).set('Authorization', 'Bearer ' + id);

beforeAll(async () => {
  await connect();
  require('../src/core/cache/cacheManager').init(require('../src/config/redis').getClient());
  container.auth = {
    // Deliberately wrong provider role to exercise the database gate.
    verifyToken: async (id) => ({ id, role: 'admin' }),
    getUser: async (id) => primary(id),
  };
  container.sms = { sendSMS: jest.fn() };
  app = createApp(container);
  await app._pluginManager.registerAll(app, container);
  await waitForIndexes();
  createApp.mountFinalHandlers(app);
});
afterAll(close);

beforeEach(async () => {
  await clearDb();
  [therapist, patient, outsider] = await User.create([
    { clerkId: 't', email: 't@example.com', role: 'therapist', isVerified: true },
    { clerkId: 'p', email: 'p@example.com', role: 'patient' },
    { clerkId: 'x', email: 'x@example.com', role: 'patient' },
  ]);
});

async function book(client = patient, when = new Date()) {
  return Booking.create({
    therapistId: therapist._id, patientId: client._id, status: 'confirmed', slotStart: when,
  });
}

function plan() {
  return {
    patientId: String(patient._id),
    exercises: [{ name: 'Movement A', sets: 2, reps: 4 }],
    schedule: { startDate: new Date().toISOString(), duration: '1 week', frequency: 'Daily', timeOfDay: 'Morning' },
  };
}

test('private API responses and signed file errors cannot be cached', async () => {
  await as('get', '/patient/profile', 'p').expect('Cache-Control', 'private, no-store').expect(200);
  await request(app).get('/static/missing.pdf').expect('Cache-Control', 'private, no-store').expect(403);
});

test('instant availability validates the requested state before changing it', async () => {
  const path = '/therapists/me/instant-availability';
  await as('patch', path, 't').send({ availableNow: true }).expect(200);
  await as('patch', path, 't').send({}).expect(422);
  expect((await User.findById(therapist.id)).availableNow).toBe(true);
  await as('patch', path, 't').send({ availableNow: 'false' }).expect(200);
  expect((await User.findById(therapist.id)).availableNow).toBe(false);
});

test('startup refuses missing unique indexes on a late-loaded model without dropping old indexes', async () => {
  const fixture = mongoose.model('IndexFixture', new mongoose.Schema({
    externalId: { type: String, unique: true },
  }, { autoIndex: false }));
  try {
    await fixture.init();
    await fixture.collection.createIndex({ legacy: 1 });
    await expect(waitForIndexes()).rejects.toThrow('Missing or incompatible unique index on IndexFixture');
    await fixture.createIndexes();
    await expect(waitForIndexes()).resolves.toBeUndefined();
    expect((await fixture.listIndexes()).map(index => index.name)).toContain('legacy_1');
  } finally {
    mongoose.deleteModel('IndexFixture');
  }
});

test('signed account-created webhook cannot pick the role before therapist enrollment', async () => {
  const payload = JSON.stringify({
    type: 'user.created', data: { id: 'new', email_addresses: [{ email_address: 'new@example.com' }] },
  });
  const now = new Date();
  const signature = new Webhook(process.env.CLERK_WEBHOOK_SECRET).sign('msg_test', now, payload);
  await request(app).post(api + '/auth/webhook/clerk')
    .set('svix-id', 'msg_test').set('svix-timestamp', String(Math.floor(now.getTime() / 1000)))
    .set('svix-signature', signature).type('json').send(payload).expect(200);
  expect(await User.exists({ clerkId: 'new' })).toBeNull();
  await as('get', '/therapists/me/clients', 'new').expect(403);
  const init = await as('post', '/auth/me/init', 'new').send({ role: 'therapist' }).expect(200);
  expect(init.body.data.user).toMatchObject({ clerkId: 'new', role: 'therapist', isVerified: false });
  await as('get', '/therapists/me/profile', 'new').expect(200);
  await as('get', '/therapists/me/clients', 'new').expect(403);
  await as('post', '/auth/me/init', 'new').send({ role: 'patient' }).expect(409);
});

test('only one role can succeed when the same new identity initializes both apps together', async () => {
  const attempts = await Promise.all(['therapist', 'patient'].map((role) =>
    as('post', '/auth/me/init', 'concurrent').send({ role })
  ));
  expect(attempts.map((response) => response.status).sort()).toEqual([200, 409]);
  const saved = await User.findOne({ clerkId: 'concurrent' });
  expect(attempts.find((response) => response.status === 200).body.data.user.role).toBe(saved.role);
  expect(await User.countDocuments({ clerkId: 'concurrent' })).toBe(1);
});

test('active Mongo role controls HTTP access and deleted profiles lose access', async () => {
  await request(app).get(api + '/patient/profile').expect(401);
  await as('get', '/patient/profile', 'p').expect(200);
  await as('get', '/patient/profile', 't').expect(403);
  await as('get', '/therapists/me/clients', 'p').expect(403);
  await as('post', '/therapists/' + therapist.id + '/verify', 'p').expect(403);
  await patient.softDelete();
  await as('get', '/patient/profile', 'p').expect(403);
  await as('post', '/auth/me/init', 'p').send({ role: 'patient' }).expect(409);
});

test('private onboarding answers are encrypted and omitted from the profile and audit history', async () => {
  const medicalHistory = JSON.stringify({ history: 'synthetic clinical answer' });
  await as('post', '/patient/onboarding', 'p').send({
    name: 'Sample', painLocation: 'knee', medicalHistory,
  }).expect(201);
  const profile = await as('get', '/patient/profile', 'p').expect(200);
  expect(profile.body.data).toMatchObject({ _id: patient.id, role: 'patient', painLocation: 'knee' });
  expect(profile.body.data).not.toHaveProperty('medicalHistory');
  const raw = await User.collection.findOne({ clerkId: 'p' });
  expect(raw.medicalHistory).toMatch(/^v1:/);
  expect((await User.findById(patient.id).select('+medicalHistory')).medicalHistory).toBe(medicalHistory);
  expect(JSON.stringify(await AuditLog.find({}))).not.toContain('synthetic clinical answer');
});

test('optional SMS check is bound to the initiating user and cannot be reused', async () => {
  const phone = '+910000000001';
  await request(app).post(api + '/auth/send-otp').send({ phone }).expect(401);
  await as('post', '/auth/send-otp', 'p').send({ phone }).expect(200);
  const code = container.sms.sendSMS.mock.calls.at(-1)[1];
  expect((await OTP.findOne()).code).not.toBe(code);
  await as('post', '/auth/verify-otp', 'x').send({ phone, code }).expect(400);
  await as('post', '/auth/verify-otp', 'p').send({ phone, code, clerkId: 'x' }).expect(200);
  await as('post', '/auth/verify-otp', 'p').send({ phone, code }).expect(400);
  expect((await User.findById(patient.id)).phone).toBe(phone);
  const profile = await as('get', '/patient/profile', 'p').expect(200);
  expect(profile.body.data.phone).toBe(phone);
  expect(profile.body.data).not.toHaveProperty('fcmToken');
  expect((await User.findById(outsider.id)).phone).toBeUndefined();
});

test('roster stays relationship-scoped when paginating, including legacy includeAll', async () => {
  await book();
  const cursor = Buffer.from('f'.repeat(24)).toString('base64');
  const response = await as('get', '/therapists/me/clients', 't').query({ includeAll: true, cursor }).expect(200);
  expect(response.body.data.map((user) => user._id)).toEqual([patient.id]);
});

test('only a verified treating therapist assigns. Only the patient can finish, including retry', async () => {
  await as('post', '/assignments', 'p').send(plan()).expect(403);
  await as('post', '/assignments', 't').send(plan()).expect(403);
  await book();
  await as('post', '/assignments', 't').send({ ...plan(), exercises: [{ name: 'A', reps: -1 }] }).expect(422);
  const created = await as('post', '/assignments', 't').send(plan()).expect(201);
  const { _id, patientId, therapistId } = created.body.data;
  expect([patientId, therapistId]).toEqual([patient.id, therapist.id]);
  const rows = await as('get', '/assignments', 'p').expect(200);
  expect(rows.body.data.map((row) => row._id)).toEqual([_id]);
  const unrelated = await as('get', '/assignments', 'x').query({ patientId }).expect(200);
  expect(unrelated.body.data).toEqual([]);
  const path = '/assignments/' + _id + '/complete';
  await as('patch', path, 't').expect(403);
  await as('patch', path, 'x').expect(404);
  const done = await as('patch', path, 'p').expect(200);
  expect(done.body.data.completedAt).toBeTruthy();
  const retry = await as('patch', path, 'p').expect(200);
  const list = await as('get', '/assignments', 't').query({ patientId }).expect(200);
  expect(retry.body.data.completedAt).toBe(done.body.data.completedAt);
  expect(list.body.data[0].completedAt).toBe(done.body.data.completedAt);
});

test('ad hoc video requires a care relationship and participant identity is resolved from Clerk', async () => {
  const payload = { participantIds: [patient.id] };
  await as('post', '/video/calls', 't').send(payload).expect(403);
  await book();
  const call = await as('post', '/video/calls', 't').send(payload).expect(201);
  expect(call.body.data.initiatedBy).toBe(therapist.id);
  const path = '/video/calls/' + call.body.data._id;
  await as('get', path, 'x').expect(403);
  const fetched = await as('get', path, 'p').expect(200);
  expect(fetched.body.data.canJoin).toBe(true);
});

test('published slots support in-person and video booking, time conflict checks and cancellation', async () => {
  const day = new Date(Date.now() + 2 * 86400000);
  day.setUTCHours(10, 0, 0, 0);
  const booking = { therapistId: therapist.id, slotStart: day.toISOString(), timezone: 'UTC', durationMinutes: 60 };
  const create = (key, data = booking) => as('post', '/bookings', 'p').set('Idempotency-Key', key).send(data);
  const slots = () => request(app).get(api + '/bookings/slots')
    .query({ therapistId: therapist.id, date: day.toISOString().slice(0, 10) });
  await create('unpublished').expect(409);
  await Availability.create({
    therapistId: therapist._id, timezone: 'UTC',
    windows: [{ dayOfWeek: day.getUTCDay(), startMinute: 600, endMinute: 720 }],
  });
  const offered = (await slots().expect(200)).body.data;
  expect(offered).toHaveLength(4);
  const home = await create('home', { ...booking, meetingType: 'in_person' }).expect(201);
  expect(home.body.data.meetingType).toBe('in_person');
  await create('overlap', { ...booking, slotStart: offered[1].utc }).expect(409);
  expect((await slots().expect(200)).body.data).toHaveLength(2);
  const video = await create('video', { ...booking, slotStart: offered[2].utc, meetingType: 'video' }).expect(201);
  const { booking: booked, videoCall } = video.body.data;
  expect(videoCall.bookingId).toBe(booked._id);
  await as('patch', '/bookings/' + booked._id + '/cancel', 't').send({}).expect(200);
  expect((await VideoCall.findById(videoCall._id)).status).toBe('ended');
  await as('patch', '/bookings/' + booked._id + '/complete', 't').send({}).expect(409);
});

test('message reads require membership, even for another authenticated patient', async () => {
  const created = await as('post', '/chat/rooms', 'p').send({ participantIds: [therapist.id] }).expect(201);
  const path = '/chat/rooms/' + created.body.data._id + '/messages';
  await as('get', path, 'x').expect(404);
  await as('get', path, 'p').expect(200);
});

test('closing two profiles scrubs private intake without a duplicate email conflict', async () => {
  for (const id of ['p', 'x']) {
    await as('post', '/patient/onboarding', id).send({
      name: 'Sample', medicalHistory: 'Temporary test answer',
    }).expect(201);
    await as('delete', '/patient/account', id).expect(200);
    await as('get', '/patient/profile', id).expect(403);
    const stored = await User.collection.findOne({ clerkId: id });
    expect(stored.medicalHistory).toBeNull();
    expect(stored.isDeleted).toBe(true);
  }
});
