import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  calendarTime,
  daySlot,
  eventOnDay,
  eventTimeLabel,
  monthDays,
  slotRange,
  taskAddressUrl,
} from '../src/lib/calendar.js'

test('calendar dates and slots consistently use Cairo time', () => {
  assert.equal(calendarTime('2026-01-15T07:00:00Z').toFormat('HH:mm'), '09:00')
  assert.deepEqual(daySlot('2026-01-15'), {
    start: '2026-01-15T09:00',
    end: '2026-01-15T10:00',
  })
  assert.deepEqual(slotRange(daySlot('2026-01-15')), {
    startAt: '2026-01-15T07:00:00.000Z',
    endAt: '2026-01-15T08:00:00.000Z',
  })
})

test('the month grid has 42 consecutive local days beginning on Monday', () => {
  const days = monthDays('2026-10-01')
  assert.equal(days.length, 42)
  assert.equal(days[0].weekday, 1)
  for (let index = 1; index < days.length; index++) {
    assert.equal(
      days[index - 1].plus({ days: 1 }).toISODate(),
      days[index].toISODate(),
    )
    assert.equal(days[index].hour, 0)
  }
})

test('overnight jobs appear on each occupied day, with an exclusive end boundary', () => {
  const event = {
    startAt: '2026-01-15T22:00:00+02:00',
    endAt: '2026-01-17T00:00:00+02:00',
  }
  assert.equal(eventOnDay(event, '2026-01-14'), false)
  assert.equal(eventOnDay(event, '2026-01-15'), true)
  assert.equal(eventOnDay(event, '2026-01-16'), true)
  assert.equal(eventOnDay(event, '2026-01-17'), false)
  assert.match(eventTimeLabel(event), /15 Jan, 22:00 → 17 Jan, 00:00/)
})

test('empty, invalid, zero-length, and reversed time slots are rejected', () => {
  for (const slot of [
    { start: '', end: '' },
    { start: '2026-02-30T09:00', end: '2026-03-01T10:00' },
    { start: '2026-01-15T10:00', end: '2026-01-15T10:00' },
    { start: '2026-01-15T11:00', end: '2026-01-15T10:00' },
  ]) {
    assert.throws(() => slotRange(slot))
  }
})

test('task addresses open Maps with the complete encoded address', () => {
  for (const address of [
    '10 El Tahrir Street, Cairo',
    '1 شارع التحرير، القاهرة',
    'Building #5 & 6, Apt 10? Floor=2',
    'javascript:alert(1)',
    'https://example.com/?query=other&api=2',
  ]) {
    const url = new URL(taskAddressUrl(` ${address} `))
    assert.equal(url.origin, 'https://www.google.com')
    assert.equal(url.pathname, '/maps/search/')
    assert.equal(url.searchParams.get('api'), '1')
    assert.equal(url.searchParams.get('query'), address)
    assert.equal(url.hash, '')
    assert.equal([...url.searchParams].length, 2)
  }
})

test('legacy tasks without addresses do not produce map links', () => {
  for (const address of [undefined, null, '', '   ']) {
    assert.equal(taskAddressUrl(address), '')
  }
})
