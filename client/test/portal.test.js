import assert from 'node:assert/strict'
import { test } from 'node:test'
import { canAccessPortal, homePortal, portals } from '../src/lib/portal.js'
import { hasRole } from '../../shared/roles.js'

test('only Admins can open the statistics page', () => {
  const statistics = portals.find(
    (portal) => portal.path === '/admin/statistics',
  )
  assert.equal(statistics.endpoint, '/admin/me')
  assert.equal(canAccessPortal({ roles: ['Admin'] }, statistics), true)
  for (const roles of [
    ['Moderator'],
    ['Employess'],
    ['upperEmployee'],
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
    ['upperEmployee', '/mod'],
    ['Employess', '/employee'],
  ]) {
    assert.equal(homePortal({ roles: [role] }), path)
  }
})

test('upperEmployees can open moderator pages without Admin or Employee access', () => {
  const user = { roles: ['upperEmployee'] }
  assert.deepEqual(
    portals
      .filter((portal) => canAccessPortal(user, portal))
      .map((portal) => portal.path),
    ['/mod', '/mod/tracking'],
  )
})

test('task creation requires exactly one Admin or Moderator role', () => {
  for (const roles of [['Admin'], ['Moderator']])
    assert.equal(hasRole({ roles }, 'Moderator'), true)
  for (const roles of [
    ['upperEmployee'],
    ['Employess'],
    [],
    ['Moderator', 'upperEmployee'],
    ['Admin', 'Moderator'],
  ]) {
    assert.equal(hasRole({ roles }, 'Moderator'), false)
    for (const portal of portals)
      if (roles.length !== 1)
        assert.equal(canAccessPortal({ roles }, portal), false)
  }
})
