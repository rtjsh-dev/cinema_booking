import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState, type FormEvent } from 'react'
import { Failed, Loading, Notice } from '../components/Bits'
import { api, messageOf } from '../lib/api'
import { formatCents, formatTime } from '../lib/format'
import { useTitle } from '../lib/hooks'
import { queries } from '../lib/queries'
import type { SalesRow, User } from '../lib/types'
import { NotFoundPage } from './NotFoundPage'

export function AdminPage({ user }: { user: User }) {
  return user.role === 'admin' ? <Schedule /> : <NotFoundPage />
}

function Schedule() {
  useTitle('Schedule')
  const [date, setDate] = useState(() => new Date().toLocaleDateString('en-CA'))
  const { data: rows, error, refetch } = useQuery(queries.sales(date))
  const revenue = rows?.reduce((sum, row) => sum + row.revenueCents, 0) ?? 0
  const sold = rows?.reduce((sum, row) => sum + row.seatsSold, 0) ?? 0

  return (
    <div className="admin">
      <h1>Schedule</h1>
      <div className="admin-head">
        <label>Day<input type="date" value={date} required onChange={(event) => event.target.value && setDate(event.target.value)} /></label>
        {rows && <p><strong>{sold}</strong> seats sold, <strong>{formatCents(revenue)}</strong></p>}
      </div>
      <AddShowtime date={date} onAdded={refetch} />
      {error ? <Failed error={error} retry={refetch} /> : !rows ? <Loading what="schedule" /> : rows.length === 0 ? <p>Nothing is scheduled that day.</p> : (
        <div className="table-scroll">
          <table>
            <thead><tr><th>Time</th><th>Film</th><th>Screen</th><th>Sold</th><th>Reserved</th><th>Sales</th><th><span className="visually-hidden">Actions</span></th></tr></thead>
            <tbody>{rows.map((row) => <Row key={row.id} row={row} date={date} />)}</tbody>
          </table>
        </div>
      )}
    </div>
  )
}

function Row({ row, date }: { row: SalesRow; date: string }) {
  const client = useQueryClient()
  const [asking, setAsking] = useState(false)
  const remove = useMutation({
    mutationFn: () => api.removeShowtime(row.id),
    onSuccess: () => client.invalidateQueries({ queryKey: queries.sales(date).queryKey }),
  })
  return (
    <tr>
      <td><strong>{formatTime(row.startsAt, row.timezone)}</strong></td>
      <td>{row.film}</td>
      <td>{row.cinema}, {row.screen}</td>
      <td data-label="Sold">{row.seatsSold} of {row.seatsTotal}</td>
      <td data-label="Reserved">{row.seatsReserved}</td>
      <td data-label="Sales">{formatCents(row.revenueCents)}</td>
      <td>
        {remove.error ? <span role="alert">{messageOf(remove.error)}</span> : asking ? (
          <><button className="link" disabled={remove.isPending} onClick={() => remove.mutate()}>Remove showing</button> <button className="link" onClick={() => setAsking(false)}>Keep</button></>
        ) : <button className="link" onClick={() => setAsking(true)}>Remove</button>}
      </td>
    </tr>
  )
}

function AddShowtime({ date, onAdded }: { date: string; onAdded: () => unknown }) {
  const { data: films } = useQuery(queries.films)
  const { data: screens } = useQuery(queries.screens)
  const add = useMutation({
    mutationFn: (form: FormData) => {
      const text = (name: string) => String(form.get(name))
      const cents = (name: string) => Math.round(Number(form.get(name)) * 100)
      return api.addShowtime({
        filmId: text('film'), screenId: text('screen'), localStart: `${date}T${text('time')}`, format: text('format'),
        standardCents: cents('standard'), premiumCents: cents('premium'),
      })
    },
    onSuccess: onAdded,
  })
  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    add.mutate(new FormData(event.currentTarget))
  }
  return (
    <form className="form inline" onSubmit={onSubmit}>
      <label>Film<select name="film">{films?.filter((film) => film.listed).map((film) => <option key={film.id} value={film.id}>{film.title}</option>)}</select></label>
      <label>Screen<select name="screen">{screens?.map((screen) => <option key={screen.id} value={screen.id}>{screen.name}</option>)}</select></label>
      <label>Start<input name="time" type="time" defaultValue="19:30" required /></label>
      <label>Format<input name="format" defaultValue="2D" maxLength={20} required size={6} /></label>
      <label>Standard $<input name="standard" type="number" min={0} step="0.01" defaultValue={12} required /></label>
      <label>Premium $<input name="premium" type="number" min={0} step="0.01" defaultValue={18} required /></label>
      <button className="button solid" disabled={add.isPending}>Add showing</button>
      {add.error && <Notice>{messageOf(add.error)}</Notice>}
    </form>
  )
}
