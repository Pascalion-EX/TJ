import { DateTime } from 'luxon'
import {
  FIXING_MAINTENANCE_TYPES,
  INTERNAL_TASK_SUBTYPES,
  JOB_TITLES,
  taskTypeOptions,
} from '../../../shared/tasks.js'
import { getLocale, t } from './language.js'

export const CALENDAR_ZONE = 'Africa/Cairo'
export const INPUT_FORMAT = "yyyy-MM-dd'T'HH:mm"

export function jobTitleLabel(title) {
  return JOB_TITLES.includes(title) ? t(title) : title
}

export function taskTypeLabel(task) {
  if (
    task.type === 'Internal' &&
    Object.hasOwn(INTERNAL_TASK_SUBTYPES, task.internalSubtype)
  ) {
    return `${t('Internal')} · ${t(INTERNAL_TASK_SUBTYPES[task.internalSubtype])}`
  }
  const options = taskTypeOptions(task.title)
  const type = t(
    Object.hasOwn(options, task.type)
      ? options[task.type]
      : task.type || 'Not recorded',
  )
  if (
    task.type === 'Fixing' &&
    Object.hasOwn(FIXING_MAINTENANCE_TYPES, task.maintenanceType)
  ) {
    return `${type} · ${t(FIXING_MAINTENANCE_TYPES[task.maintenanceType])}`
  }
  return type
}

export function taskAddressUrl(address) {
  if (typeof address !== 'string' || !address.trim()) return ''
  return `https://www.google.com/maps/search/?${new URLSearchParams({
    api: '1',
    query: address.trim(),
  })}`
}

export function calendarTime(value) {
  return (
    value
      ? DateTime.fromISO(value, { zone: CALENDAR_ZONE })
      : DateTime.now().setZone(CALENDAR_ZONE)
  ).setLocale(getLocale())
}

export function daySlot(day) {
  const start = calendarTime(day).startOf('day').set({ hour: 9 })
  return {
    start: start.toFormat(INPUT_FORMAT, {
      locale: 'en',
      numberingSystem: 'latn',
    }),
    end: start
      .plus({ hours: 1 })
      .toFormat(INPUT_FORMAT, { locale: 'en', numberingSystem: 'latn' }),
  }
}

export function slotRange(slot) {
  const start = calendarTime(slot.start)
  const end = calendarTime(slot.end)
  if (
    !slot.start ||
    !slot.end ||
    !start.isValid ||
    !end.isValid ||
    start.toFormat(INPUT_FORMAT, { locale: 'en', numberingSystem: 'latn' }) !==
      slot.start ||
    end.toFormat(INPUT_FORMAT, { locale: 'en', numberingSystem: 'latn' }) !==
      slot.end
  )
    throw new Error('Choose valid start and end times in Cairo time.')
  if (end <= start)
    throw new Error('The end time must be after the start time.')
  return { startAt: start.toUTC().toISO(), endAt: end.toUTC().toISO() }
}

export function monthDays(month) {
  const start = calendarTime(month).startOf('month').startOf('week')
  return Array.from({ length: 42 }, (_, index) => start.plus({ days: index }))
}

export function eventOnDay(event, day) {
  const start = calendarTime(day).startOf('day')
  return (
    calendarTime(event.startAt) < start.plus({ days: 1 }) &&
    calendarTime(event.endAt) > start
  )
}

export function eventTimeLabel(event) {
  const start = calendarTime(event.startAt)
  const end = calendarTime(event.endAt)
  return start.hasSame(end, 'day')
    ? `${start.toFormat('HH:mm')}–${end.toFormat('HH:mm')}`
    : `${start.toFormat('d LLL, HH:mm')} → ${end.toFormat('d LLL, HH:mm')}`
}

export function employeeTone(id) {
  return `person-tone-${[...id].reduce((sum, letter) => sum + letter.charCodeAt(0), 0) % 5}`
}
