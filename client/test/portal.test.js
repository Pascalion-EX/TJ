import assert from 'node:assert/strict'
import { test } from 'node:test'
import { canAccessPortal, homePortal, portals } from '../src/lib/portal.js'

test('only Admins can open the statistics page', () => {
  const statistics = portals.find(
    (portal) => portal.path === '/admin/statistics',
  )
  assert.equal(statistics.endpoint, '/admin/me')
  assert.equal(canAccessPortal({ roles: ['Admin'] }, statistics), true)
  for (const roles of [
    ['Moderator'],
    ['Employess'],
    [],
    ['Admin', 'Moderator'],
  ]) {
    assert.equal(canAccessPortal({ roles }, statistics), false)
  }
})

test('statistics navigation preserves the assigned home portal for every role', () => {
  for (const [role, path] of [
    ['Admin', '/admin'],
    ['Moderator', '/mod'],
    ['Employess', '/employee'],
  ]) {
    assert.equal(homePortal({ roles: [role] }), path)
  }
})
