import { buildApp } from './app.js';
import { startJobs } from './jobs.js';
import { config } from './shared/config/config.js';
import { onShutdown } from './shared/http/shutdown.js';

const app = await buildApp();

try {
  await app.listen({ host: config.HOST, port: config.PORT });
} catch (err) {
  app.log.error(err);
  process.exit(1);
}

const stopJobs = config.INLINE_WORKER ? startJobs(app.log) : async () => undefined;
onShutdown(app.log, async () => {
  await stopJobs();
  await app.close();
});
