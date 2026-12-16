'use strict';

const { Queue } = require('bullmq');
const logger = require('../utils/logger');

const QUEUE_NAME = 'mwp-jobs';
let queue = null;

/**
 * Parse a Redis URL into a BullMQ-compatible connection options object.
 * BullMQ requires maxRetriesPerRequest: null — it manages retries internally.
 * @param {string} redisUrl
 * @returns {object}
 */
function getBullMQConnection(redisUrl) {
  const url = new URL(redisUrl || 'redis://redis:6379');
  const database = url.pathname.slice(1);
  if (!['redis:', 'rediss:'].includes(url.protocol) || !url.hostname ||
      !/^\d*$/.test(database) || url.search || url.hash) {
    throw new Error('Invalid REDIS_URL');
  }
  return {
    host: url.hostname.replace(/^\[|\]$/g, ''),
    port: Number(url.port) || 6379,
    username: decodeURIComponent(url.username) || undefined,
    password: decodeURIComponent(url.password) || undefined,
    db: Number(database),
    ...(url.protocol === 'rediss:' ? { tls: {} } : {}),
    maxRetriesPerRequest: null,
    enableReadyCheck: false,
  };
}

/**
 * Create and return the BullMQ queue.
 * @param {import('ioredis').Redis} redis - shared app redis (for reference, not passed to BullMQ)
 * @returns {import('bullmq').Queue}
 */
function createQueue(redis) {
  const connection = getBullMQConnection(process.env.REDIS_URL);

  queue = new Queue(QUEUE_NAME, {
    connection,
    defaultJobOptions: {
      attempts: 3,
      backoff: { type: 'exponential', delay: 2000 },
      removeOnComplete: true,
      removeOnFail: false,
    },
  });

  queue.on('error', (err) => {
    logger.error({ event: 'QUEUE_ERROR', err: err.message });
  });

  logger.info({ event: 'QUEUE_READY', name: QUEUE_NAME });
  return queue;
}


/**
 * Get the initialized queue instance.
 * @returns {import('bullmq').Queue}
 */
function getQueue() {
  if (!queue) throw new Error('Job queue not initialized. Call createQueue(redis) first.');
  return queue;
}

/**
 * Add a job to the queue.
 * @param {string} jobName - e.g. 'send_notification'
 * @param {object} data
 * @param {object} [opts]
 */
async function addJob(jobName, data, opts = {}) {
  const q = getQueue();
  const job = await q.add(jobName, data, opts);
  logger.debug({ event: 'JOB_ADDED', jobName, jobId: job.id });
  return job;
}

module.exports = { createQueue, getQueue, addJob, QUEUE_NAME, getBullMQConnection };
