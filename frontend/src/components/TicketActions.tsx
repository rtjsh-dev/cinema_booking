import { useMutation } from '@tanstack/react-query'
import { useState } from 'react'
import { calendarFile } from '../lib/calendar'
import { ticketImage } from '../lib/ticket-image'
import type { Booking, Film } from '../lib/types'
import { Notice } from './Bits'
import { Icon } from './Icon'

function save(file: File) {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(file)
  link.download = file.name
  link.click()
  // Some phones ask before saving, so the file must stay available for a while.
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000)
}

const canShareFiles = () => navigator.canShare?.({ files: [new File([''], 'ticket.png', { type: 'image/png' })] }) ?? false

/** Ways to keep a ticket outside this site. */
export function TicketActions({ booking, film }: { booking: Booking; film: Film }) {
  const [sharing] = useState(canShareFiles)
  const name = `ticketreel-${booking.film.slug}-${booking.code}`
  const picture = async () => new File([await ticketImage(booking, film)], `${name}.png`, { type: 'image/png' })

  const download = useMutation({ mutationFn: async () => save(await picture()), networkMode: 'always' })
  const share = useMutation({
    networkMode: 'always',
    mutationFn: async () => {
      try {
        await navigator.share({ files: [await picture()], title: `Tickets for ${booking.film.title}` })
      } catch (error) {
        // Closing the share sheet is not a problem.
        if (!(error instanceof DOMException && error.name === 'AbortError')) throw error
      }
    },
  })
  function addToCalendar() {
    save(new File([calendarFile(booking, window.location.href)], `${name}.ics`, { type: 'text/calendar' }))
  }

  return (
    <div className="ticket-actions" role="group" aria-label="Keep this ticket">
      <button className="button solid" disabled={download.isPending} onClick={() => download.mutate()}><Icon name="download" />Download ticket</button>
      {sharing && <button className="button" disabled={share.isPending} onClick={() => share.mutate()}><Icon name="share" />Share</button>}
      <button className="button" onClick={addToCalendar}><Icon name="calendar" />Add to calendar</button>
      <button className="button print" onClick={() => window.print()}><Icon name="print" />Print</button>
      {(download.isError || share.isError) && <Notice>We could not make the picture. Take a screenshot of the ticket instead.</Notice>}
    </div>
  )
}
