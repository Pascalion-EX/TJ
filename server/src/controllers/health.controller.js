import mongoose from 'mongoose'

const connectionStates = [
  'disconnected',
  'connected',
  'connecting',
  'disconnecting',
]

export function getHealth(_req, res) {
  res.json({
    status: 'ok',
    message: 'Express API is running',
    database: connectionStates[mongoose.connection.readyState] || 'unknown',
  })
}
