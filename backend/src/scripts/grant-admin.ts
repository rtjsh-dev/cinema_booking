import { prisma } from '../shared/db/prisma.js';

const email = process.argv[2]?.toLowerCase();
if (!email) throw new Error('Usage: npm run admin:grant -- someone@example.com');
const { count } = await prisma.user.updateMany({ where: { email }, data: { role: 'admin' } });
console.log(count ? `${email} is now an admin. They see the schedule after reloading the site.` : `No account uses ${email}. Register it first.`);
await prisma.$disconnect();
process.exit(count ? 0 : 1);
