import mongoose from 'mongoose'
import { hasRole } from '../../../shared/roles.js'
import {
  getActivityStatistics,
  clearActivityStatistics,
} from '../services/statistics.service.js'

export async function clearStatistics(req, res) {
  try {
    res.json(await clearActivityStatistics(req.body, req.query))
  } catch (error) {
    if (!error.status && mongoose.connection.readyState !== 1) {
      return res.status(503).json({
        message: 'Clearing statistics requires a working MongoDB connection.',
      })
    }
    throw error
  }
}

export async function getStatistics(req, res) {
  try {
    res.json(await getActivityStatistics(req.query, hasRole(req.user)))
  } catch (error) {
    if (!error.status && mongoose.connection.readyState !== 1) {
      return res.status(503).json({
        message: 'Activity statistics require a working MongoDB connection.',
      })
    }
    throw error
  }
}
