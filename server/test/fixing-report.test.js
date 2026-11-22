import assert from 'node:assert/strict'
import { test } from 'node:test'
import { validateFixingReport } from '../src/services/fixing-report.service.js'
import {
  FIXING_TEXT_FIELDS,
  MAX_FIXING_PARTS,
  partsTotal,
} from '../../shared/fixing-report.js'

const report = () => ({
  customerName: ' Alice Customer ',
  address: '10 El Tahrir Street, Cairo',
  deviceType: 'Air conditioner',
  horsepower: '1.5 HP',
  model: 'Model 100',
  parts: [
    { name: ' Replacement capacitor ', price: '125.50' },
    { name: 'Screws', price: '0.10' },
  ],
  amountPaid: '200.00',
  deviceStatus: 'Cooling normally. Tested for 15 minutes.',
  notes: ' Follow-up recommended. ',
})

test('Fixing reports preserve every field, normalize prices, and total parts in cents', () => {
  const result = validateFixingReport(report())
  assert.equal(result.customerName, 'Alice Customer')
  assert.equal(result.parts[0].name, 'Replacement capacitor')
  assert.equal(result.parts[0].price, 125.5)
  assert.equal(result.amountPaid, 200)
  assert.equal(result.notes, 'Follow-up recommended.')
  assert.equal(partsTotal(result.parts), 125.6)
  assert.equal(partsTotal([{ price: 0.1 }, { price: 0.2 }]), 0.3)
})

test('customer and device details must be present and respect field limits', () => {
  for (const { key, maxLength } of FIXING_TEXT_FIELDS) {
    for (const value of [
      undefined,
      null,
      '   ',
      {},
      'x'.repeat(maxLength + 1),
    ]) {
      assert.throws(() => validateFixingReport({ ...report(), [key]: value }), {
        status: 400,
      })
    }
  }
})

test('parts and extra notes can be empty; no payment and free parts are valid', () => {
  const result = validateFixingReport({
    ...report(),
    parts: [],
    amountPaid: '0',
    notes: '',
  })
  assert.deepEqual(result.parts, [])
  assert.equal(result.amountPaid, 0)
  assert.equal(result.notes, '')
  assert.equal(
    validateFixingReport({
      ...report(),
      parts: [{ name: 'Warranty part', price: '0.00' }],
    }).parts[0].price,
    0,
  )
})

test('invalid prices, part rows, notes, and client-supplied photo references are rejected', () => {
  for (const amount of [
    '',
    null,
    -1,
    '-0.01',
    '2.001',
    'NaN',
    'Infinity',
    {},
    10000000,
  ]) {
    assert.throws(
      () => validateFixingReport({ ...report(), amountPaid: amount }),
      { status: 400 },
    )
    assert.throws(
      () =>
        validateFixingReport({
          ...report(),
          parts: [{ name: 'Part', price: amount }],
        }),
      { status: 400 },
    )
  }
  for (const parts of [
    {},
    [null],
    [{ name: '', price: 1 }],
    [{ name: 'Part', price: 1, owner: 'other' }],
    Array.from({ length: MAX_FIXING_PARTS + 1 }, () => ({
      name: 'Part',
      price: 1,
    })),
  ]) {
    assert.throws(() => validateFixingReport({ ...report(), parts }), {
      status: 400,
    })
  }
  for (const extra of [
    { notes: 'x'.repeat(2001) },
    { photos: ['other-users-photo'] },
    { submittedAt: new Date().toISOString() },
    { type: 'Installation' },
  ]) {
    assert.throws(() => validateFixingReport({ ...report(), ...extra }), {
      status: 400,
    })
  }
})
