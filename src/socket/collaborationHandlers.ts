import { Server, Socket } from 'socket.io'
import jwt from 'jsonwebtoken'
import CollaborationService from '../services/CollaborationService'
import { OperationPayload } from '../services/OperationalTransform'
import { CollaboratorRole } from '../models/TodoList'

interface SocketUser {
  id: string
  username: string
}

type AckResponse<T = unknown> = (payload: { ok: boolean; data?: T; error?: string }) => void

const extractToken = (socket: Socket) => {
  if (socket.handshake.auth && typeof socket.handshake.auth.token === 'string') {
    return socket.handshake.auth.token
  }
  const header = socket.handshake.headers.authorization
  if (header && typeof header === 'string' && header.startsWith('Bearer ')) {
    return header.slice(7)
  }
  return null
}

const authenticateSocket = async (socket: Socket, service: CollaborationService) => {
  const secret = process.env.JWT_SECRET
  if (!secret) {
    throw new Error('JWT secret is not configured')
  }
  const token = extractToken(socket)
  if (!token) {
    throw new Error('Unauthorized')
  }
  const decoded = jwt.verify(token, secret) as jwt.JwtPayload
  if (!decoded || typeof decoded !== 'object' || !decoded.id || !decoded.username) {
    throw new Error('Invalid token')
  }
  const user: SocketUser = {
    id: decoded.id as string,
    username: decoded.username as string
  }
  socket.data.user = user
  socket.data.joinedLists = new Set<string>()
  await service.setUserOnline(user.id)
}

const ensureJoined = (socket: Socket, listId: string) => {
  const joined: Set<string> = socket.data.joinedLists || new Set<string>()
  return joined.has(listId)
}

const joinRoom = (socket: Socket, listId: string) => {
  const joined: Set<string> = socket.data.joinedLists || new Set<string>()
  joined.add(listId)
  socket.data.joinedLists = joined
}

const leaveRoom = (socket: Socket, listId: string) => {
  const joined: Set<string> = socket.data.joinedLists || new Set<string>()
  joined.delete(listId)
  socket.data.joinedLists = joined
}

const handleError = (error: unknown) => {
  if (error instanceof Error) {
    return error.message
  }
  return 'Unknown error'
}

export const registerCollaborationHandlers = (io: Server) => {
  const service = new CollaborationService(io)

  io.on('connection', async socket => {
    try {
      await authenticateSocket(socket, service)
    } catch (error) {
      socket.emit('unauthorized', { message: handleError(error) })
      socket.disconnect(true)
      return
    }

    const user: SocketUser | undefined = socket.data.user
    if (!user) {
      socket.disconnect(true)
      return
    }

    socket.on('join-list', async (payload: { listId: string }, callback?: AckResponse) => {
      try {
        if (!payload || typeof payload.listId !== 'string') {
          throw new Error('Invalid payload')
        }
        await service.ensureViewAccess(payload.listId, user.id)
        socket.join(`list-${payload.listId}`)
        joinRoom(socket, payload.listId)
        const snapshot = await service.getListSnapshot(payload.listId)
        const presence = await service.getUserPresence(payload.listId)
        socket.to(`list-${payload.listId}`).emit('user-joined', {
          listId: payload.listId,
          user: {
            id: user.id,
            username: user.username
          }
        })
        if (callback) {
          callback({
            ok: true,
            data: {
              snapshot,
              presence
            }
          })
        }
      } catch (error) {
        if (callback) {
          callback({ ok: false, error: handleError(error) })
        }
      }
    })

    socket.on('leave-list', async (payload: { listId: string }, callback?: AckResponse) => {
      try {
        if (!payload || typeof payload.listId !== 'string') {
          throw new Error('Invalid payload')
        }
        if (ensureJoined(socket, payload.listId)) {
          socket.leave(`list-${payload.listId}`)
          leaveRoom(socket, payload.listId)
          socket.to(`list-${payload.listId}`).emit('user-left', {
            listId: payload.listId,
            userId: user.id
          })
        }
        if (callback) {
          callback({ ok: true })
        }
      } catch (error) {
        if (callback) {
          callback({ ok: false, error: handleError(error) })
        }
      }
    })

    socket.on(
      'operation',
      async (payload: { listId: string; operation: OperationPayload }, callback?: AckResponse) => {
        try {
          if (!payload || typeof payload.listId !== 'string' || !payload.operation) {
            throw new Error('Invalid payload')
          }
          const listId = payload.listId
          const operation: OperationPayload = {
            ...payload.operation,
            userId: user.id
          }
          const result = await service.applyOperation(listId, operation, user.id)
          if (callback) {
            callback({
              ok: true,
              data: result
            })
          }
        } catch (error) {
          if (callback) {
            callback({ ok: false, error: handleError(error) })
          }
        }
      }
    )

    socket.on(
      'request-sync',
      async (payload: { listId: string }, callback?: AckResponse) => {
        try {
          if (!payload || typeof payload.listId !== 'string') {
            throw new Error('Invalid payload')
          }
          const snapshot = await service.getListSnapshot(payload.listId)
          const presence = await service.getUserPresence(payload.listId)
          if (callback) {
            callback({
              ok: true,
              data: {
                snapshot,
                presence,
                serverTime: Date.now()
              }
            })
          }
        } catch (error) {
          if (callback) {
            callback({ ok: false, error: handleError(error) })
          }
        }
      }
    )

    socket.on(
      'add-collaborator',
      async (payload: { listId: string; email: string; role: CollaboratorRole }, callback?: AckResponse) => {
        try {
          if (
            !payload ||
            typeof payload.listId !== 'string' ||
            typeof payload.email !== 'string' ||
            typeof payload.role !== 'string'
          ) {
            throw new Error('Invalid payload')
          }
          const collaborator = await service.addCollaborator(payload.listId, user.id, payload.email, payload.role)
          if (callback) {
            callback({
              ok: true,
              data: collaborator
            })
          }
        } catch (error) {
          if (callback) {
            callback({ ok: false, error: handleError(error) })
          }
        }
      }
    )

    socket.on(
      'get-history',
      async (payload: { listId: string; limit: number; offset: number }, callback?: AckResponse) => {
        try {
          if (
            !payload ||
            typeof payload.listId !== 'string' ||
            typeof payload.limit !== 'number' ||
            typeof payload.offset !== 'number'
          ) {
            throw new Error('Invalid payload')
          }
          const history = await service.getChangeHistory(payload.listId, payload.limit, payload.offset)
          if (callback) {
            callback({
              ok: true,
              data: history
            })
          }
        } catch (error) {
          if (callback) {
            callback({ ok: false, error: handleError(error) })
          }
        }
      }
    )

    socket.on('cursor', (payload: { listId: string; cursor: unknown }) => {
      if (!payload || typeof payload.listId !== 'string') {
        return
      }
      if (!ensureJoined(socket, payload.listId)) {
        return
      }
      socket.to(`list-${payload.listId}`).emit('cursor', {
        listId: payload.listId,
        userId: user.id,
        cursor: payload.cursor
      })
    })

    socket.on('typing', (payload: { listId: string; typing: boolean }) => {
      if (!payload || typeof payload.listId !== 'string') {
        return
      }
      if (!ensureJoined(socket, payload.listId)) {
        return
      }
      socket.to(`list-${payload.listId}`).emit('typing', {
        listId: payload.listId,
        userId: user.id,
        typing: !!payload.typing
      })
    })

    socket.on('conflict-resolution', async (payload: { listId: string; version: number; operations: OperationPayload[] }, callback?: AckResponse) => {
      try {
        if (
          !payload ||
          typeof payload.listId !== 'string' ||
          typeof payload.version !== 'number' ||
          !Array.isArray(payload.operations)
        ) {
          throw new Error('Invalid payload')
        }
        const operations = payload.operations.map(operation => ({
          ...operation,
          userId: operation.userId ?? user.id
        }))
        const result = await service.handleConflict(payload.listId, payload.version, operations)
        if (callback) {
          callback({
            ok: true,
            data: result
          })
        }
      } catch (error) {
        if (callback) {
          callback({ ok: false, error: handleError(error) })
        }
      }
    })

    socket.on('disconnect', async () => {
      const joined: Set<string> = socket.data.joinedLists || new Set<string>()
      joined.forEach(listId => {
        socket.to(`list-${listId}`).emit('user-left', {
          listId,
          userId: user.id
        })
      })
      const stillConnected = Array.from(io.sockets.sockets.values()).some(other => {
        if (other.id === socket.id) {
          return false
        }
        return other.data.user && other.data.user.id === user.id
      })
      if (!stillConnected) {
        await service.setUserOffline(user.id)
      }
    })
  })
}

