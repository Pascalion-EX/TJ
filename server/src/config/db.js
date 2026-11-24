import mongoose from 'mongoose'
import { env } from './env.js'

export async function connectDatabase() {
  if (!env.mongodbUri) {
    throw new Error('Set MONGODB_URI in server/.env to connect MongoDB.')
  }

  const startedAt = performance.now()
  await mongoose.connect(env.mongodbUri, { serverSelectionTimeoutMS: 5000 })
  const connectedAt = performance.now()
  await Promise.all(Object.values(mongoose.models).map((model) => model.init()))
  const connectionMs = Math.round(connectedAt - startedAt)
  const initializationMs = Math.round(performance.now() - connectedAt)
  console.log(
    `MongoDB connected in ${connectionMs} ms. Model initialization took ${initializationMs} ms.`,
  )
}
