import { useEffect, useState } from 'react'
import {
  canSeeAssignedJobs,
  JOB_VISIBILITY,
  MANAGED_ROLES,
  ROLE_ACTION,
} from '../../../shared/role-permissions.js'
import { roleLabel, USER_ROLES } from '../../../shared/roles.js'
import { api } from '../lib/api.js'
import { t } from '../lib/language.js'
import { useLanguage } from '../lib/use-language.js'

const jobVisibilityLabels = {
  [JOB_VISIBILITY.NONE]: 'No jobs',
  [JOB_VISIBILITY.ASSIGNED]: 'Assigned jobs only',
  [JOB_VISIBILITY.TEAM]: 'Team calendar',
  [JOB_VISIBILITY.BOTH]: 'Assigned jobs and team calendar',
}

const actions = [
  [ROLE_ACTION.START_JOBS, 'Start assigned jobs'],
  [ROLE_ACTION.SEE_STATISTICS, 'See activity statistics'],
  [ROLE_ACTION.SEE_AVAILABILITY, 'See who is available for work'],
]

export default function RolePermissions({ onAccessError }) {
  useLanguage()
  const [role, setRole] = useState('Moderator')
  const [policies, setPolicies] = useState(null)
  const [drafts, setDrafts] = useState({})
  const [retry, setRetry] = useState(0)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const policy = drafts[role] ?? policies?.[role]
  const changed = Boolean(
    policy && JSON.stringify(policy) !== JSON.stringify(policies[role]),
  )

  useEffect(() => {
    const controller = new AbortController()
    api('/admin/role-permissions', { signal: controller.signal })
      .then(({ policies }) => {
        if (!controller.signal.aborted) setPolicies(policies)
      })
      .catch((error) => {
        if (controller.signal.aborted) return
        if ([401, 403].includes(error.status)) onAccessError(error)
        else setError(error.message)
      })
    return () => controller.abort()
  }, [onAccessError, retry])

  function update(changes) {
    setNotice('')
    setError('')
    setDrafts({ ...drafts, [role]: { ...policy, ...changes } })
  }

  async function save(event) {
    event.preventDefault()
    if (saving || !changed) return
    setSaving(true)
    setError('')
    setNotice('')
    try {
      const { permissions } = await api(
        `/admin/role-permissions/${encodeURIComponent(role)}`,
        {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(policy),
        },
      )
      setPolicies({ ...policies, [role]: permissions })
      setDrafts({ ...drafts, [role]: null })
      setNotice(role)
    } catch (error) {
      if ([401, 403].includes(error.status)) onAccessError(error)
      else setError(error.message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <section
      className="users-card role-permissions"
      id="role-permissions"
      aria-labelledby="role-permissions-title"
    >
      <div className="users-card-heading">
        <div>
          <h2 id="role-permissions-title">{t('Role permissions')}</h2>
          <p className="muted">
            {t(
              'Changes apply to every account with the selected role. Directors always have full access.',
            )}
          </p>
        </div>
      </div>
      <form onSubmit={save} className="role-permissions-form">
        {policy && (
          <>
            <label className="role-filter role-permissions-select">
              <span>{t('Role to edit')}</span>
              <select
                value={role}
                disabled={saving}
                onChange={(event) => {
                  setRole(event.target.value)
                  setNotice('')
                  setError('')
                }}
              >
                {MANAGED_ROLES.map((role) => (
                  <option value={role} key={role}>
                    {t(roleLabel(role))}
                  </option>
                ))}
              </select>
            </label>
            <div className="role-permissions-options">
              <fieldset disabled={saving}>
                <legend>{t('Jobs and workspace')}</legend>
                <label className="role-filter role-permissions-select">
                  <span>{t('See jobs')}</span>
                  <select
                    value={policy.jobs}
                    onChange={(event) => {
                      const jobs = event.target.value
                      update({
                        jobs,
                        startJobs:
                          canSeeAssignedJobs({ jobs }) && policy.startJobs,
                      })
                    }}
                  >
                    {Object.entries(jobVisibilityLabels).map(
                      ([value, label]) => (
                        <option value={value} key={value}>
                          {t(label)}
                        </option>
                      ),
                    )}
                  </select>
                </label>
                {actions.map(([action, label]) => (
                  <label className="role-permissions-check" key={action}>
                    <input
                      type="checkbox"
                      checked={policy[action]}
                      disabled={
                        action === ROLE_ACTION.START_JOBS &&
                        !canSeeAssignedJobs(policy)
                      }
                      onChange={(event) =>
                        update({ [action]: event.target.checked })
                      }
                    />
                    {t(label)}
                  </label>
                ))}
                {!canSeeAssignedJobs(policy) && (
                  <p className="role-permissions-help">
                    {t('Starting jobs requires access to assigned jobs.')}
                  </p>
                )}
              </fieldset>
              <fieldset disabled={saving}>
                <legend>{t('See other users')}</legend>
                <p className="role-permissions-help">
                  {t('Choose which roles appear in the user directory.')}
                </p>
                <div className="role-permissions-targets">
                  {USER_ROLES.map((target) => (
                    <label className="role-permissions-check" key={target}>
                      <input
                        type="checkbox"
                        checked={policy.visibleRoles.includes(target)}
                        onChange={(event) =>
                          update({
                            visibleRoles: USER_ROLES.filter((role) =>
                              role === target
                                ? event.target.checked
                                : policy.visibleRoles.includes(role),
                            ),
                          })
                        }
                      />
                      {t(roleLabel(target))}
                    </label>
                  ))}
                </div>
              </fieldset>
            </div>
          </>
        )}
        {error && (
          <div className="admin-alert error" role="alert">
            {t(error)}
            {!policy && (
              <button
                type="button"
                className="text-button"
                onClick={() => {
                  setError('')
                  setRetry(retry + 1)
                }}
              >
                {t('Try again')}
              </button>
            )}
          </div>
        )}
        {!policy && !error && (
          <p role="status">{t('Loading role permissions…')}</p>
        )}
        {policy && (
          <div className="role-permissions-footer">
            <p role="status">
              {notice
                ? t('Permissions saved for {role}.', {
                    role: t(roleLabel(notice)),
                  })
                : changed && t('Unsaved changes')}
            </p>
            <button
              type="submit"
              className="primary-button"
              disabled={saving || !changed}
            >
              {saving ? t('Saving…') : t('Save permissions')}
            </button>
          </div>
        )}
      </form>
    </section>
  )
}
