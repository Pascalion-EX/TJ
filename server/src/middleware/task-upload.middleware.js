import multer from 'multer'
import {
  MAX_PHOTOS_PER_STAGE,
  MAX_PHOTO_BYTES,
  PHOTO_STAGES,
} from '../../../shared/fixing-report.js'

const parse = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_PHOTO_BYTES,
    files: MAX_PHOTOS_PER_STAGE * PHOTO_STAGES.length,
    fields: 3,
    fieldSize: 32 * 1024,
    parts: 10,
    fieldNameSize: 40,
  },
  fileFilter(_req, file, done) {
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.mimetype))
      return done(
        Object.assign(new Error('Upload JPEG, PNG, or WebP photos.'), {
          status: 400,
        }),
      )
    done(null, true)
  },
}).fields(
  PHOTO_STAGES.map((stage) => ({
    name: `${stage}Photos`,
    maxCount: MAX_PHOTOS_PER_STAGE,
  })),
)

export function parseTaskAction(req, res, next) {
  if (!req.is('multipart/form-data')) return next()
  parse(req, res, (error) => {
    if (error) {
      if (error instanceof multer.MulterError) {
        error.status = error.code === 'LIMIT_FILE_SIZE' ? 413 : 400
        error.message =
          error.code === 'LIMIT_FILE_SIZE'
            ? 'Each photo must be 8 MB or smaller.'
            : 'Upload up to three before photos and three after photos with the completion report.'
      }
      return next(error)
    }
    try {
      if (
        typeof req.body.version !== 'string' ||
        !/^(0|[1-9]\d*)$/.test(req.body.version)
      )
        throw new Error('Provide the current task version.')
      req.body.version = Number(req.body.version)
      if (typeof req.body.report !== 'string')
        throw new Error('Provide a valid completion report.')
      req.body.report = JSON.parse(req.body.report)
      next()
    } catch (error) {
      next(
        Object.assign(
          new Error(
            error instanceof SyntaxError
              ? 'Provide a valid completion report.'
              : error.message,
          ),
          { status: 400 },
        ),
      )
    }
  })
}
