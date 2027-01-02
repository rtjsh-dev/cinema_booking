import { encode } from 'uqr'
import { formatDay, formatTime } from './format'
import { paperOf } from './paper'
import type { Booking, Film } from './types'

const WIDTH = 1080
const MARGIN = 60
const CARD = WIDTH - 2 * MARGIN
const PAD = 64
const ART = Math.round((CARD * 680) / 1600)
const QR = 480
const ROOM = '#efeaf6'
const INK = '#1d1430'

const font = (weight: number, size: number, stretch = 'normal') => `${weight} ${stretch} ${size}px 'Archivo Variable', sans-serif`
const TITLE = font(900, 84, 'expanded')
const LABEL = font(450, 36)
const TEXT = font(450, 40)
const STRONG = font(800, 40)
const BIG = font(850, 68, 'expanded')
const CODE = font(800, 60)

function wrap(context: CanvasRenderingContext2D, text: string, width: number) {
  const lines: string[] = []
  for (const word of text.split(' ')) {
    const longer = `${lines.at(-1) ?? ''} ${word}`.trim()
    if (lines.length > 0 && context.measureText(longer).width <= width) lines[lines.length - 1] = longer
    else lines.push(word)
  }
  return lines
}

/** Draws the ticket as a picture, so it is in the phone's photos even without a connection. */
export async function ticketImage(booking: Booking, film: Film): Promise<Blob> {
  const { showtime, seats, code } = booking
  const { cinema } = showtime
  const { paper, print } = paperOf(film.theme)
  const art = new Image()
  art.src = film.stillUrl
  await Promise.all([art.decode(), ...[TITLE, TEXT, STRONG, BIG].map((name) => document.fonts.load(name, film.title))])

  const canvas = document.createElement('canvas')
  const context = canvas.getContext('2d')!
  const inner = CARD - 2 * PAD
  const left = MARGIN + PAD

  // Measure first: setting the size of a canvas clears it.
  context.font = TITLE
  const title = wrap(context, booking.film.title, inner)
  // The three things to know when walking in, large, time and screen side by side if they fit.
  const time = formatTime(showtime.startsAt, cinema.timezone)
  context.font = BIG
  const [timeWidth, screenWidth] = [time, showtime.screen].map((text) => context.measureText(text).width)
  const besides = timeWidth! + 72 + screenWidth! <= inner
  const seatLines: string[] = []
  for (const { label } of seats) {
    const longer = `${seatLines.at(-1) ?? ''}  ${label}`.trim()
    if (seatLines.length > 0 && context.measureText(longer).width <= inner) seatLines[seatLines.length - 1] = longer
    else seatLines.push(label)
  }

  const dayTop = MARGIN + ART + PAD + title.length * 84 + 16
  const startTop = dayTop + 84
  const screenTop = besides ? startTop : startTop + 148
  const seatsTop = screenTop + 148
  const whereTop = seatsTop + 44 + seatLines.length * 80 + 32
  const tear = whereTop + 2 * 52 + PAD
  const PANEL = QR + 2 * 36
  const cardEnd = tear + PAD + PANEL + 176 + PAD
  canvas.width = WIDTH
  canvas.height = cardEnd + 130

  context.fillStyle = ROOM
  context.fillRect(0, 0, WIDTH, canvas.height)
  context.textBaseline = 'top'

  context.save()
  context.beginPath()
  context.roundRect(MARGIN, MARGIN, CARD, cardEnd - MARGIN, 36)
  context.clip()
  context.fillStyle = paper
  context.fillRect(MARGIN, MARGIN + ART, CARD, cardEnd)
  // The projector's rays, as on the ticket itself: from the picture down, through all the colours light has.
  const source: [number, number] = [WIDTH / 2, MARGIN + ART * 0.6]
  for (let degree = 2; degree < 180; degree += 5) {
    context.beginPath()
    context.moveTo(...source)
    context.arc(...source, 2 * WIDTH + cardEnd, (degree * Math.PI) / 180, ((degree + 1.3) * Math.PI) / 180)
    context.fillStyle = `hsl(${degree * 4} 100% 62% / 0.3)`
    context.fill()
  }
  // Fill the strip from the middle of the picture, whatever its shape.
  const scale = Math.max(CARD / art.naturalWidth, ART / art.naturalHeight)
  const [cutWidth, cutHeight] = [CARD / scale, ART / scale]
  context.drawImage(art, (art.naturalWidth - cutWidth) / 2, (art.naturalHeight - cutHeight) / 2, cutWidth, cutHeight, MARGIN, MARGIN, CARD, ART)
  // Two bites and a row of holes at the tear line show the background.
  context.fillStyle = ROOM
  const hole = (x: number, radius: number) => {
    context.beginPath()
    context.arc(x, tear, radius, 0, 2 * Math.PI)
    context.fill()
  }
  hole(MARGIN, 30)
  hole(MARGIN + CARD, 30)
  for (let x = MARGIN + 60; x <= MARGIN + CARD - 60; x += 28) hole(x, 6)
  context.restore()

  const write = (text: string, name: string, atX: number, y: number, color = print) => {
    context.font = name
    context.fillStyle = color
    context.fillText(text, atX, y)
  }
  title.forEach((line, index) => write(line, TITLE, left, MARGIN + ART + PAD + index * 84))
  write(formatDay(showtime.startsAt, cinema.timezone), TEXT, left, dayTop)
  const screenLeft = besides ? left + timeWidth! + 72 : left
  write('Starts', LABEL, left, startTop)
  write(time, BIG, left, startTop + 44)
  write('Go to', LABEL, screenLeft, screenTop)
  write(showtime.screen, BIG, screenLeft, screenTop + 44)
  write(seats.length === 1 ? 'Seat' : 'Seats', LABEL, left, seatsTop)
  seatLines.forEach((line, index) => write(line, BIG, left, seatsTop + 44 + index * 80))
  write(cinema.name, STRONG, left, whereTop)
  write(`${cinema.address}, ${cinema.city}`, TEXT, left, whereTop + 52)

  const { data, size } = encode(code, { border: 0 })
  // Whole pixels keep the squares sharp for the scanner.
  const cell = Math.floor(QR / size)
  const qrLeft = Math.round((WIDTH - cell * size) / 2)
  const qrTop = tear + PAD + Math.round((PANEL - cell * size) / 2)
  // Scanners need dark on light, whatever the film's colours are.
  context.fillStyle = '#fff'
  context.beginPath()
  context.roundRect((WIDTH - PANEL) / 2, tear + PAD, PANEL, PANEL, 24)
  context.fill()
  context.fillStyle = '#000'
  data.forEach((cells, y) => cells.forEach((dark, column) => {
    if (dark) context.fillRect(qrLeft + column * cell, qrTop + y * cell, cell, cell)
  }))
  context.textAlign = 'center'
  write(code, CODE, WIDTH / 2, tear + PAD + PANEL + 36)
  write(`Admits ${seats.length}`, TEXT, WIDTH / 2, tear + PAD + PANEL + 116)
  write('TicketReel Cinemas', font(900, 38, 'expanded'), WIDTH / 2, cardEnd + 44, INK)

  return new Promise((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('The browser could not draw the ticket'))), 'image/png'))
}
