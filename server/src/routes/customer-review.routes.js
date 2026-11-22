import { Router } from 'express'
import {
  getCustomerReview,
  confirmCustomerReview,
  getCustomerPhoto,
} from '../services/customer-review.service.js'

const router = Router()
router.use((_req, res, next) => {
  res.set('Cache-Control', 'private, no-store')
  res.set('Referrer-Policy', 'no-referrer')
  next()
})
router.get('/:id', async (req, res) => {
  res.json(await getCustomerReview(req.params.id, req.get('Authorization')))
})
router.post('/:id/confirm', async (req, res) => {
  res.json(
    await confirmCustomerReview(
      req.params.id,
      req.get('Authorization'),
      req.body,
    ),
  )
})
router.get('/:id/photos/:photoId', async (req, res) => {
  const data = await getCustomerPhoto(
    req.params.id,
    req.params.photoId,
    req.get('Authorization'),
  )
  res.type('image/webp').send(data)
})
export default router
