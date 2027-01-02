import nodemailer from 'nodemailer';
import { config } from '../../shared/config/config.js';
import { prisma } from '../../shared/db/prisma.js';

const transport = nodemailer.createTransport(config.SMTP_URL);

const escapeHtml = (text: string) =>
  text.replace(/[&<>"]/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[char]!);

interface Mail {
  to: string;
  subject: string;
  heading: string;
  lines: string[];
  link: { label: string; url: string };
}

const send = ({ to, subject, heading, lines, link }: Mail) =>
  transport.sendMail({
    from: config.MAIL_FROM,
    to,
    subject,
    text: [heading, '', ...lines, '', `${link.label}: ${link.url}`].join('\n'),
    html: `<div style="font:16px/1.5 system-ui,sans-serif;color:#1d1430;max-width:32rem">
<h1 style="font-size:24px">${escapeHtml(heading)}</h1>
${lines.map((line) => `<p>${escapeHtml(line)}</p>`).join('\n')}
<p><a href="${escapeHtml(link.url)}" style="display:inline-block;background:#1d1430;color:#fff;padding:12px 20px;border-radius:6px;text-decoration:none">${escapeHtml(link.label)}</a></p>
</div>`,
  });

export async function sendBookingConfirmed(bookingId: string) {
  const { user, showtime, items, code } = await prisma.booking.findUniqueOrThrow({
    where: { id: bookingId },
    include: {
      user: true,
      showtime: { include: { film: true, screen: { include: { cinema: true } } } },
      items: { include: { showtimeSeat: { include: { seat: true } } } },
    },
  });
  const { cinema } = showtime.screen;
  const when = showtime.startsAt.toLocaleString('en-GB', {
    timeZone: cinema.timezone, weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit',
  });
  const seats = items.map(({ showtimeSeat: { seat } }) => `${seat.rowLabel}${seat.seatNumber}`).sort().join(', ');
  await send({
    to: user.email,
    subject: `Your tickets for ${showtime.film.title}`,
    heading: `You’re going to see ${showtime.film.title}`,
    lines: [when, `${cinema.name}, ${showtime.screen.name}. ${cinema.address}, ${cinema.city}`, `Seats: ${seats}`, `Booking code: ${code}`],
    link: { label: 'Show my tickets', url: `${config.PUBLIC_URL}/bookings/${bookingId}` },
  });
}

export const sendPasswordReset = ({ to, link, minutes }: { to: string; link: string; minutes: number }) =>
  send({
    to,
    subject: 'Reset your password',
    heading: 'Reset your password',
    lines: [`This link works once, for ${minutes} minutes.`, 'If you did not ask for this, you can ignore this email.'],
    link: { label: 'Choose a new password', url: link },
  });
