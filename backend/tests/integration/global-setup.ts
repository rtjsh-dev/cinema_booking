import { execFileSync } from 'node:child_process';

/** Brings the test database up to date. Prisma creates it if it is missing. */
export default function setup({ config }: { config: { env: Record<string, string> } }) {
  execFileSync('npx', ['prisma', 'migrate', 'deploy'], {
    env: { ...process.env, DATABASE_URL: config.env.DATABASE_URL },
    stdio: 'pipe',
  });
}
