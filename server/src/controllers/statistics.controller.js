import mongoose from 'mongoose'
import { getActivityStatistics } from '../services/statistics.service.js'

export async function getStatistics(req, res) {
  try {
    res.json(await getActivityStatistics(req.query))
  } catch (error) {
    if (!error.status && mongoose.connection.readyState !== 1) {
      return res.status(503).json({
        message: 'Activity statistics require a working MongoDB connection.',
      })
    }
    throw error
  }
}
