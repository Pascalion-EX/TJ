import assert from 'node:assert/strict'
import { test } from 'node:test'
import mongoose from 'mongoose'
import EmployeeSchedule from '../src/models/employee-schedule.model.js'
import { validateInstallationReport } from '../src/services/installation-report.service.js'
import { INSTALLATION_TEXT_FIELDS } from '../../shared/installation-report.js'

const report = () => ({
  space: ' Living room ',
  brand: ' Brand name ',
  model: 'AC-100',
  installationPlace: 'Wall above the living room window',
  deviceStatus: 'Cooling normally after testing.',
  customerNotes: ' العميل راضٍ عن التركيب. ',
})

function scheduleWithReport(completionReport) {
  return new EmployeeSchedule({
    employee: new mongoose.Types.ObjectId(),
    employeeName: 'Employee',
    events: [
      {
        title: 'Install air conditioner',
        type: 'Installation',
        address: '10 El Tahrir Street, Cairo',
        startAt: '2026-11-20T09:00:00Z',
        endAt: '2026-11-20T10:00:00Z',
        createdBy: new mongoose.Types.ObjectId(),
        completionReport,
      },
    ],
  })
}

test('Installation reports preserve all six strings and trim surrounding whitespace', () => {
  assert.deepEqual(validateInstallationReport(report()), {
    space: 'Living room',
    brand: 'Brand name',
    model: 'AC-100',
    installationPlace: 'Wall above the living room window',
    deviceStatus: 'Cooling normally after testing.',
    customerNotes: 'العميل راضٍ عن التركيب.',
  })
})

test('every Installation field requires text and enforces its length limit', () => {
  for (const { key, maxLength } of INSTALLATION_TEXT_FIELDS) {
    for (const value of [
      undefined,
      null,
      '',
      '  ',
      100,
      true,
      {},
      [],
      'x'.repeat(maxLength + 1),
    ])
      assert.throws(
        () => validateInstallationReport({ ...report(), [key]: value }),
        { status: 400 },
      )
    assert.equal(
      validateInstallationReport({ ...report(), [key]: 'x'.repeat(maxLength) })[
        key
      ].length,
      maxLength,
    )
  }
})

test('Installation reports reject malformed reports and client-supplied metadata or Fixing fields', () => {
  for (const value of [undefined, null, [], 'report', 100, {}])
    assert.throws(() => validateInstallationReport(value), { status: 400 })
  for (const extra of [
    { type: 'Fixing' },
    { submittedAt: new Date().toISOString() },
    { photos: [] },
    { amountPaid: '100.00' },
    { parts: [] },
    { customerConfirmation: { rating: 5 } },
  ])
    assert.throws(() => validateInstallationReport({ ...report(), ...extra }), {
      status: 400,
    })
})

test('the report model persists Installation fields without requiring Fixing fields', async () => {
  const schedule = scheduleWithReport({
    ...validateInstallationReport(report()),
    type: 'Installation',
    submittedAt: new Date(),
  })
  await schedule.validate()
  const saved = schedule.events[0].completionReport.toObject()
  for (const { key } of INSTALLATION_TEXT_FIELDS)
    assert.equal(saved[key], validateInstallationReport(report())[key])
  assert.equal(saved.type, 'Installation')
  assert.equal(saved.amountPaid, undefined)
  assert.equal(saved.parts, undefined)
  assert.deepEqual(saved.photos, [])
})

test('the model validates each report type when saving or reloading existing reports', async () => {
  const installation = {
    ...validateInstallationReport(report()),
    type: 'Installation',
    submittedAt: new Date(),
  }
  for (const { key } of INSTALLATION_TEXT_FIELDS)
    await assert.rejects(
      scheduleWithReport({ ...installation, [key]: undefined }).validate(),
      { name: 'ValidationError' },
    )
  const fixing = {
    type: 'Fixing',
    customerName: 'Customer',
    address: 'Cairo',
    deviceType: 'Air conditioner',
    horsepower: '1.5 HP',
    model: 'AC-100',
    deviceStatus: 'Working normally',
    amountPaid: 100,
    parts: [{ name: 'Capacitor', price: 50 }],
    notes: 'Existing repair report',
    photos: [{ stage: 'after', photoId: new mongoose.Types.ObjectId() }],
    submittedAt: new Date(),
  }
  const stored = scheduleWithReport(fixing).toObject()
  stored.events[0].type = 'Fixing'
  const restored = EmployeeSchedule.hydrate(stored)
  await restored.validate()
  assert.deepEqual(restored.events[0].completionReport.toObject(), fixing)
  await assert.rejects(
    scheduleWithReport({ ...fixing, amountPaid: undefined }).validate(),
    { name: 'ValidationError' },
  )
})
