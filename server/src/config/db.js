import mongoose from 'mongoose'
import { env } from './env.js'

export async function connectDatabase() {
  if (!env.mongodbUri) {
    throw new Error('Set MONGODB_URI in server/.env to connect MongoDB.')
  }

  await mongoose.connect(env.mongodbUri, { serverSelectionTimeoutMS: 5000 })
  await Promise.all(Object.values(mongoose.models).map((model) => model.init()))
  console.log('MongoDB connected')
}
