import Fastify from 'fastify';
import { loggerOptions } from './app.js';
import { startJobs } from './jobs.js';
import { onShutdown } from './shared/http/shutdown.js';
import { redisStarted } from './shared/redis/redis.js';

const { log } = Fastify({ logger: loggerOptions });

await redisStarted();
const stopJobs = startJobs(log);
log.info('worker started');
onShutdown(log, stopJobs);
