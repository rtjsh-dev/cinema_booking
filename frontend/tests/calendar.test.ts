import assert from 'node:assert/strict'
import { test } from 'node:test'
import { calendarFile } from '../src/lib/calendar.ts'
import type { Booking } from '../src/lib/types.ts'

const booking: Booking = {
  id: 'b1', code: 'ABCD2345', status: 'confirmed', totalCents: 1800, expiresAt: '', createdAt: '', cancellable: true, payment: 'succeeded',
  showtime: {
    id: 's1', startsAt: '2026-12-26T23:30:00.000Z', format: '2D', screen: 'Screen 1',
    cinema: { name: 'TicketReel Northgate', address: 'Northgate Centre, level 3', city: 'Northgate; Ville', timezone: 'UTC' },
  },
  film: { slug: 'x', title: 'Été à Zürich, or the very long title of a film nobody could ever fit on a line', certificate: 'U', runtimeMin: 95 },
  seats: [{ label: 'F7', category: 'standard', priceCents: 900 }, { label: 'F8', category: 'standard', priceCents: 900 }],
}
const file = calendarFile(booking, 'https://example.com/bookings/b1', new Date('2026-12-25T10:00:00Z'))
const unfolded = file.replaceAll('\r\n ', '').split('\r\n')

test('the event lasts as long as the film, also past midnight', () => {
  assert.ok(unfolded.includes('DTSTART:20261226T233000Z'))
  assert.ok(unfolded.includes('DTEND:20261227T010500Z'))
  assert.ok(unfolded.includes('DTSTAMP:20261225T100000Z'))
})
test('commas, semicolons and line breaks are escaped', () => {
  assert.ok(unfolded.includes('LOCATION:TicketReel Northgate\\, Northgate Centre\\, level 3\\, Northgate\\; Ville'))
  assert.ok(unfolded.includes('DESCRIPTION:Screen 1\\, seats F7\\, F8\\nBooking code ABCD2345'))
})
test('no line is longer than 75 bytes, and no letter is cut in half', () => {
  for (const line of file.split('\r\n')) assert.ok(Buffer.byteLength(line) <= 75, line)
  assert.ok(unfolded.some((line) => line.startsWith('SUMMARY:Été à Zürich\\, or')))
})
