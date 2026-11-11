import { Router, static as serveStatic } from 'express'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { access } from 'node:fs/promises'
import { authenticate } from '../middleware/auth.middleware.js'
import { env } from '../config/env.js'
import { MAP_BOUNDS, MAP_REGION } from '../../../shared/tracking.js'

const router = Router()
const directory = env.mapsDirectory
  ? resolve(env.mapsDirectory)
  : fileURLToPath(new URL('../../../maps/data/', import.meta.url))
router.use(authenticate)
router.get('/config', async (_req, res) => {
  let available = true
  try {
    await Promise.all(
      ['cairo.pmtiles', 'assets.ready'].map((file) =>
        access(resolve(directory, file)),
      ),
    )
  } catch {
    available = false
  }
  res.json({
    available,
    bounds: MAP_BOUNDS,
    region: MAP_REGION,
    archive: 'cairo.pmtiles',
    glyphs: 'fonts/{fontstack}/{range}.pbf',
    sprite: 'sprites/v4/light',
  })
})
// Express sendFile supports byte ranges required by PMTiles. Keep archives
// uncompressed and private; location data is never written to these files.
router.use(
  serveStatic(directory, {
    dotfiles: 'deny',
    index: false,
    maxAge: 0,
    setHeaders: (res) => {
      res.setHeader('Cache-Control', 'private, max-age=0, must-revalidate')
      res.setHeader('Accept-Ranges', 'bytes')
    },
  }),
)
export default router
