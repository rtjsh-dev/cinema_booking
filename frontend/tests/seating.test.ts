import assert from 'node:assert/strict'
import { test } from 'node:test'
import { bestBlock, blockFrom } from '../src/lib/seating.ts'
import type { Seat } from '../src/lib/types.ts'

// Row of 3, aisle, 4, aisle, 3. Rows 0 to 4; row 4 is premium.
const XS = [-13, -11, -9, -3, -1, 1, 3, 9, 11, 13]
const room: Seat[] = Array.from({ length: 5 }, (_, y) => XS.map((x, i): Seat => ({
  id: `${y}-${i + 1}`, row: 'ABCDE'[y]!, number: i + 1, x, y, category: y === 4 ? 'premium' : 'standard', priceCents: 1000,
}))).flat()
const without = (...ids: string[]) => room.filter((seat) => !ids.includes(seat.id))
const at = (id: string) => room.find((seat) => seat.id === id)!
const ids = (seats: Seat[] | null) => seats?.map((seat) => seat.id)

test('a block extends to the right', () => assert.deepEqual(ids(blockFrom(room, at('1-4'), 3)), ['1-4', '1-5', '1-6']))
test('a block shifts left at the aisle', () => assert.deepEqual(ids(blockFrom(room, at('1-7'), 3)), ['1-5', '1-6', '1-7']))
test('a block never crosses an aisle', () => assert.deepEqual(ids(blockFrom(room, at('1-2'), 5)), ['1-1', '1-2', '1-3']))
test('a block stops at taken seats', () => assert.deepEqual(ids(blockFrom(without('1-6'), at('1-4'), 4)), ['1-4', '1-5']))
test('the best seats are central and towards the back', () => assert.deepEqual(ids(bestBlock(room, room, 2)), ['2-5', '2-6']))
test('the best seats stay together', () => assert.deepEqual(ids(bestBlock(room, without('2-5', '3-5', '1-5'), 4)), ['0-4', '0-5', '0-6', '0-7']))
test('premium seats are offered only when standard ones do not fit', () => {
  assert.deepEqual(ids(bestBlock(room, room.filter((seat) => seat.y === 4), 2)), ['4-5', '4-6'])
})
test('no room for the group', () => assert.equal(bestBlock(room, room, 5), null))
