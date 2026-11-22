import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  customerHandoffTaskId,
  customerReviewTaskId,
  customerReviewApi,
} from '../src/lib/customer-review.js'
import { api } from '../src/lib/api.js'

test('customer pages and private QR handoffs have distinct routes', () => {
  const id = '000000000000000000000010'
  assert.equal(customerReviewTaskId(`/customer-review/${id}`), id)
  assert.equal(customerHandoffTaskId(`/employee/confirmation/${id}`), id)
  assert.equal(customerReviewTaskId(`/employee/confirmation/${id}`), null)
  assert.equal(customerHandoffTaskId(`/customer-review/${id}`), null)
  for (const path of [
    '/employee',
    '/mod',
    '/customer-review/invalid',
    `/customer-review/${id}/extra`,
  ])
    assert.equal(customerReviewTaskId(path), null)
})

test('public review requests use their link token without sending employee session credentials', async (t) => {
  const requests = []
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    requests.push({ url, options })
    return new Response(
      JSON.stringify({ confirmation: { confirmedAt: null, rating: null } }),
      { headers: { 'Content-Type': 'application/json' } },
    )
  })
  await customerReviewApi('task-id', 'link-token')
  await customerReviewApi('task-id', 'link-token', {
    confirm: true,
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      confirmed: true,
      arrivalRating: 3,
      efficiencyRating: 4,
      rating: 5,
      priceFairness: 'not_fair',
    }),
  })
  for (const { options } of requests) {
    assert.equal(options.credentials, 'omit')
    assert.equal(options.headers.Authorization, 'Bearer link-token')
    assert.equal(options.cache, 'no-store')
  }
  assert.equal(requests[1].url, '/api/customer-reviews/task-id/confirm')
  assert.deepEqual(JSON.parse(requests[1].options.body), {
    confirmed: true,
    arrivalRating: 3,
    efficiencyRating: 4,
    rating: 5,
    priceFairness: 'not_fair',
  })
  await api('/employee/me')
  assert.equal(requests[2].options.credentials, 'include')
})
