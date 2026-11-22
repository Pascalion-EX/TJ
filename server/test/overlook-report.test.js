import assert from 'node:assert/strict'
import { test } from 'node:test'
import mongoose from 'mongoose'
import EmployeeSchedule from '../src/models/employee-schedule.model.js'
import { validateOverlookReport } from '../src/services/overlook-report.service.js'
import {
  OVERLOOK_TEXT_FIELDS,
  MAX_OVERLOOK_NOTES_LENGTH,
} from '../../shared/overlook-report.js'

const report = (overrides = {}) => ({
  price: 15000,
  recommendedHorsepower: ' 2.25 HP ',
  roomSpace: ' Living room, 25 m² ',
  recommendedModel: 'AC-200',
  futureInstallationPlace: 'Wall above the window',
  customerAcceptance: 'Yes',
  ...overrides,
})

function scheduleWithReport(completionReport) {
  return new EmployeeSchedule({
    employee: new mongoose.Types.ObjectId(),
    employeeName: 'Employee',
    events: [
      {
        title: 'Room inspection',
        type: 'Overlook',
        address: 'Cairo',
        startAt: '2026-11-21T09:00:00Z',
        endAt: '2026-11-21T10:00:00Z',
        createdBy: new mongoose.Types.ObjectId(),
        completionReport,
      },
    ],
  })
}

test('Overlook reports preserve integer prices and trim all recommendation text', () => {
  const result = validateOverlookReport(report())
  assert.equal(result.price, 15000)
  assert.equal(result.recommendedHorsepower, '2.25 HP')
  assert.equal(result.roomSpace, 'Living room, 25 m²')
  assert.equal(result.customerAcceptance, 'Yes')
  assert.equal(result.rejectionNotes, '')
  for (const price of [0, 1, Number.MAX_SAFE_INTEGER])
    assert.equal(validateOverlookReport(report({ price })).price, price)
})

test('Overlook prices must be nonnegative safe integers, not text or decimals', () => {
  for (const price of [
    undefined,
    null,
    '',
    '100',
    '1.5',
    -1,
    1.5,
    NaN,
    Infinity,
    Number.MAX_SAFE_INTEGER + 1,
    {},
    [],
    true,
  ])
    assert.throws(() => validateOverlookReport(report({ price })), {
      status: 400,
    })
})

test('all four Overlook recommendation fields require strings and respect length limits', () => {
  for (const { key, maxLength } of OVERLOOK_TEXT_FIELDS) {
    for (const value of [
      undefined,
      null,
      '',
      '   ',
      10,
      true,
      {},
      [],
      'x'.repeat(maxLength + 1),
    ])
      assert.throws(() => validateOverlookReport(report({ [key]: value })), {
        status: 400,
      })
    assert.equal(
      validateOverlookReport(report({ [key]: 'x'.repeat(maxLength) }))[key]
        .length,
      maxLength,
    )
  }
})

test('customer acceptance is Yes or No and a decline requires an explanation', () => {
  for (const customerAcceptance of [
    undefined,
    null,
    '',
    'yes',
    'no',
    true,
    false,
    1,
    {},
    [],
  ])
    assert.throws(
      () => validateOverlookReport(report({ customerAcceptance })),
      { status: 400 },
    )
  for (const rejectionNotes of [
    undefined,
    null,
    '',
    '   ',
    {},
    [],
    true,
    10,
    'x'.repeat(MAX_OVERLOOK_NOTES_LENGTH + 1),
  ])
    assert.throws(
      () =>
        validateOverlookReport(
          report({ customerAcceptance: 'No', rejectionNotes }),
        ),
      { status: 400 },
    )
  const declined = validateOverlookReport(
    report({
      customerAcceptance: 'No',
      rejectionNotes: ' السعر أعلى من الميزانية. ',
    }),
  )
  assert.equal(declined.rejectionNotes, 'السعر أعلى من الميزانية.')
  assert.equal(
    validateOverlookReport(report({ rejectionNotes: 'Previous decline' }))
      .rejectionNotes,
    '',
  )
})

test('Overlook reports reject malformed data and forged metadata or other report fields', () => {
  for (const value of [undefined, null, [], {}, 'report', 100])
    assert.throws(() => validateOverlookReport(value), { status: 400 })
  for (const extra of [
    { type: 'Fixing' },
    { submittedAt: new Date().toISOString() },
    { photos: [] },
    { amountPaid: 100 },
    { parts: [] },
    { customerConfirmation: { rating: 5 } },
  ])
    assert.throws(() => validateOverlookReport(report(extra)), { status: 400 })
})

test('the model saves both Overlook answers and independently requires integer price and decline notes', async () => {
  for (const customerAcceptance of ['Yes', 'No']) {
    const completionReport = {
      ...validateOverlookReport(
        report({ customerAcceptance, rejectionNotes: 'Above budget' }),
      ),
      type: 'Overlook',
      submittedAt: new Date(),
      photos: [],
    }
    const stored = scheduleWithReport(completionReport).toObject()
    const restored = EmployeeSchedule.hydrate(stored)
    await restored.validate()
    assert.deepEqual(
      restored.events[0].completionReport.toObject(),
      completionReport,
    )
  }
  const valid = {
    ...validateOverlookReport(report()),
    type: 'Overlook',
    submittedAt: new Date(),
  }
  for (const invalid of [
    { price: undefined },
    { price: -1 },
    { price: 1.5 },
    { price: Number.MAX_SAFE_INTEGER + 1 },
    { customerAcceptance: 'Maybe' },
    { customerAcceptance: 'No', rejectionNotes: '' },
    { customerAcceptance: 'No', rejectionNotes: '  ' },
    ...OVERLOOK_TEXT_FIELDS.map(({ key }) => ({ [key]: undefined })),
  ])
    await assert.rejects(
      scheduleWithReport({ ...valid, ...invalid }).validate(),
      { name: 'ValidationError' },
    )
})
