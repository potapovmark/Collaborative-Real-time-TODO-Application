import http from 'http'
import express from 'express'
import cors from 'cors'
import helmet from 'helmet'
import mongoose from 'mongoose'
import { Server } from 'socket.io'
import todosRouter from './routes/todos'
import { registerCollaborationHandlers } from './socket/collaborationHandlers'

const app = express()
app.use(cors())
app.use(helmet())
app.use(express.json())

app.get('/health', (_, res) => {
  res.json({ status: 'ok' })
})

app.use('/api/todos', todosRouter)

const httpServer = http.createServer(app)
const io = new Server(httpServer, {
  cors: {
    origin: true,
    credentials: true
  }
})

registerCollaborationHandlers(io)

const port = Number(process.env.PORT) || 4000
const mongoUri = process.env.MONGODB_URI || 'mongodb://localhost:27017/collaborative_todo'

const start = async () => {
  try {
    await mongoose.connect(mongoUri)
    httpServer.listen(port, () => {
      console.log(`Server listening on port ${port}`)
    })
  } catch (error) {
    console.error('Failed to start server', error)
    process.exit(1)
  }
}

start()

process.on('SIGINT', async () => {
  await mongoose.connection.close()
  httpServer.close(() => {
    process.exit(0)
  })
})

export { app, httpServer, io }

