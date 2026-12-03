import mongoose from 'mongoose'
import sharp from 'sharp'
import TaskPhoto from '../models/task-photo.model.js'
import EmployeeSchedule from '../models/employee-schedule.model.js'
import {
  canSeeAssignedJobs,
  canSeeTeamJobs,
} from '../../../shared/role-permissions.js'
import {
  MAX_PHOTOS_PER_STAGE,
  MAX_PHOTO_BYTES,
  PHOTO_STAGES,
} from '../../../shared/fixing-report.js'

export async function removeTaskPhotos(ids) {
  if (ids.length) await TaskPhoto.deleteMany({ _id: { $in: ids } })
}

export async function saveTaskPhotos(files, employee, taskId) {
  const ids = []
  const photos = []
  try {
    for (const stage of PHOTO_STAGES) {
      const items = files[`${stage}Photos`] || []
      if (!Array.isArray(items) || items.length > MAX_PHOTOS_PER_STAGE)
        throw Object.assign(
          new Error('Upload up to three photos for each stage.'),
          { status: 400 },
        )
      for (const file of items) {
        let data
        try {
          if (
            !Buffer.isBuffer(file.buffer) ||
            !file.buffer.length ||
            file.buffer.length > MAX_PHOTO_BYTES
          )
            throw new Error('Invalid photo size.')
          const image = sharp(file.buffer, {
            limitInputPixels: 64 * 1024 * 1024,
            failOn: 'warning',
          })
          const metadata = await image.metadata()
          if (
            !['jpeg', 'png', 'webp'].includes(metadata.format) ||
            (metadata.pages || 1) !== 1
          )
            throw new Error('Unsupported image.')
          data = await image
            .rotate()
            .resize({
              width: 2400,
              height: 2400,
              fit: 'inside',
              withoutEnlargement: true,
            })
            .webp({ quality: 85 })
            .toBuffer()
        } catch {
          throw Object.assign(
            new Error(
              'One of the photos is invalid. Upload a JPEG, PNG, or WebP image up to 8 MB.',
            ),
            { status: 400 },
          )
        }
        const photo = new TaskPhoto({ employee, taskId, stage, data })
        ids.push(photo._id)
        await photo.save()
        photos.push({ photoId: photo._id, stage })
      }
    }
    return photos
  } catch (error) {
    await removeTaskPhotos(ids)
    throw error
  }
}

export async function getTaskPhoto(id, user, permissions) {
  if (!mongoose.isObjectIdOrHexString(id)) return null
  const photo = await TaskPhoto.findById(id).select('+data')
  if (
    !photo ||
    (!canSeeTeamJobs(permissions) &&
      !(canSeeAssignedJobs(permissions) && photo.employee.equals(user._id)))
  )
    return null
  // A staged or orphaned image is never readable until its report is committed.
  const schedule = await EmployeeSchedule.findOne({
    employee: photo.employee,
    events: {
      $elemMatch: {
        _id: photo.taskId,
        'completionReport.photos.photoId': photo._id,
      },
    },
  })
    .select('_id')
    .lean()
  return schedule ? photo.data : null
}
