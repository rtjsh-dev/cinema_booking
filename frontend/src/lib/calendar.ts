import type { Booking } from './types'

const stamp = (date: Date) => date.toISOString().replace(/[-:]|\.\d+/g, '')
const escape = (text: string) => text.replace(/[\\;,]/g, '\\$&').replace(/\n/g, '\\n')

/** The format allows 75 bytes a line. Longer lines continue after a line break and a space. */
function fold(line: string) {
  const encoder = new TextEncoder()
  let folded = ''
  let bytes = 0
  for (const char of line) {
    const size = encoder.encode(char).length
    if (bytes + size > 75) {
      folded += '\r\n '
      bytes = 1
    }
    folded += char
    bytes += size
  }
  return folded
}

/** A calendar file (iCalendar, RFC 5545) for the showing. */
export function calendarFile(booking: Booking, url: string, now = new Date()) {
  const { film, showtime, seats, code } = booking
  const { cinema } = showtime
  const start = new Date(showtime.startsAt)
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//TicketReel Cinemas//Tickets//EN',
    'BEGIN:VEVENT',
    `UID:${booking.id}@ticketreel-cinemas`,
    `DTSTAMP:${stamp(now)}`,
    `DTSTART:${stamp(start)}`,
    `DTEND:${stamp(new Date(start.getTime() + film.runtimeMin * 60_000))}`,
    `SUMMARY:${escape(film.title)}`,
    `LOCATION:${escape(`${cinema.name}, ${cinema.address}, ${cinema.city}`)}`,
    `DESCRIPTION:${escape(`${showtime.screen}, seats ${seats.map((seat) => seat.label).join(', ')}\nBooking code ${code}`)}`,
    `URL:${url}`,
    'END:VEVENT',
    'END:VCALENDAR',
    '',
  ].map(fold).join('\r\n')
}
