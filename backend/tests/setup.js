'use strict';

/**
 * Shared Jest setup. Each test file that needs persistence
 * boots a disposable MongoDB instance via `beforeAll(connect)` / `afterAll(close)`
 * from this module.
 */

const mongoose = require('mongoose');
const { waitForIndexes } = require('../src/config/database');
const { MongoMemoryServer } = require('mongodb-memory-server');

let mongod = null;

async function connect() {
  if (mongoose.connection.readyState === 1) return;
  mongod = await MongoMemoryServer.create();
  // Driver 7 loads node:os via dynamic import. Jest's CommonJS VM lacks that
  // loader, so supply the same Node adapter explicitly for the handshake.
  await mongoose.connect(mongod.getUri(), {
    runtimeAdapters: { os: require('node:os') },
    serverSelectionTimeoutMS: 5000,
  });
  await waitForIndexes();
}

async function close() {
  await mongoose.disconnect();
  if (mongod) await mongod.stop();
  mongod = null;
}

async function clearDb() {
  const { collections } = mongoose.connection;
  for (const name of Object.keys(collections)) {
    await collections[name].deleteMany({});
  }
}

module.exports = { connect, close, clearDb };
