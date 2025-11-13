import { Server } from 'socket.io'
import mongoose, { HydratedDocument, Types } from 'mongoose'
import { v4 as uuidv4 } from 'uuid'
import TodoListModel, {
  CollaboratorRole,
  TodoList,
  TodoItem,
  TodoPriority
} from '../models/TodoList'
import OperationModel, { Operation } from '../models/Operation'
import UserModel from '../models/User'
import { applyOperation, transform, OperationPayload } from './OperationalTransform'

type TodoListDocument = HydratedDocument<TodoList>
type OperationDocument = HydratedDocument<Operation>

const priorityValues: TodoPriority[] = ['low', 'medium', 'high']

const hasEditorAccess = (role: 'owner' | CollaboratorRole | null) => {
  if (!role) {
    return false
  }
  return role === 'owner' || role === 'admin' || role === 'editor'
}

const resolveRole = (list: TodoListDocument, userId: string): 'owner' | CollaboratorRole | null => {
  if (list.owner.toString() === userId) {
    return 'owner'
  }
  const collaborator = list.collaborators.find(item => item.user.toString() === userId)
  return collaborator ? collaborator.role : null
}

const toObjectId = (value: unknown): Types.ObjectId | undefined => {
  if (!value) {
    return undefined
  }
  if (value instanceof Types.ObjectId) {
    return value
  }
  if (typeof value === 'string' && Types.ObjectId.isValid(value)) {
    return new Types.ObjectId(value)
  }
  return undefined
}

const normalizePriority = (value: unknown): TodoPriority => {
  if (typeof value === 'string' && priorityValues.includes(value as TodoPriority)) {
    return value as TodoPriority
  }
  return 'medium'
}

const mapSubdocumentItems = (list: TodoListDocument): TodoItem[] => {
  return list.items.map(item => {
    const source = typeof (item as any).toObject === 'function' ? (item as any).toObject() : item
    return {
      ...source,
      createdBy: new Types.ObjectId(source.createdBy),
      assignedTo: source.assignedTo ? new Types.ObjectId(source.assignedTo) : undefined,
      dueDate: source.dueDate ? new Date(source.dueDate) : undefined,
      createdAt: new Date(source.createdAt),
      updatedAt: new Date(source.updatedAt)
    }
  })
}

const serializeOperationData = (operation: OperationPayload) => {
  return {
    item: operation.item,
    fields: operation.fields,
    position: operation.position,
    fromPosition: operation.fromPosition,
    toPosition: operation.toPosition,
    completed: operation.completed
  }
}

const hydrateStoredOperation = (document: OperationDocument): OperationPayload => {
  const data = (document.data || {}) as Record<string, any>
  const item = data.item
    ? {
        ...data.item,
        createdAt: data.item.createdAt ? new Date(data.item.createdAt) : new Date(document.timestamp),
        updatedAt: data.item.updatedAt ? new Date(data.item.updatedAt) : new Date(document.timestamp),
        dueDate: data.item.dueDate ? new Date(data.item.dueDate) : undefined,
        createdBy: toObjectId(data.item.createdBy) ?? new Types.ObjectId(document.userId),
        assignedTo: toObjectId(data.item.assignedTo),
        position: data.item.position ?? data.position ?? 0
      }
    : undefined
  const fields = data.fields
    ? {
        ...data.fields,
        dueDate: data.fields.dueDate ? new Date(data.fields.dueDate) : undefined,
        assignedTo: toObjectId(data.fields.assignedTo)
      }
    : undefined
  return {
    type: document.type,
    itemId: document.itemId ?? item?.id,
    item,
    fields,
    position: data.position,
    fromPosition: data.fromPosition,
    toPosition: data.toPosition,
    completed: data.completed,
    timestamp: new Date(document.timestamp).getTime(),
    version: document.version,
    userId: document.userId.toString()
  }
}

const toOperationPayload = (
  operation: OperationPayload,
  userId: string,
  baseVersion: number,
  list: TodoListDocument
): OperationPayload => {
  const timestamp = operation.timestamp || Date.now()
  const result: OperationPayload = {
    ...operation,
    timestamp,
    version: baseVersion,
    userId
  }
  if (result.type === 'add') {
    const position = result.position ?? result.item?.position ?? list.items.length
    const createdBy = toObjectId(result.item?.createdBy) ?? new Types.ObjectId(userId)
    const assignedTo = toObjectId(result.item?.assignedTo)
    const createdAt = result.item?.createdAt ? new Date(result.item.createdAt) : new Date(timestamp)
    const updatedAt = result.item?.updatedAt ? new Date(result.item.updatedAt) : new Date(timestamp)
    const itemId = result.item?.id ?? result.itemId ?? uuidv4()
    result.itemId = itemId
    result.item = {
      id: itemId,
      text: result.item?.text ?? '',
      completed: result.item?.completed ?? false,
      assignedTo,
      priority: normalizePriority(result.item?.priority),
      dueDate: result.item?.dueDate ? new Date(result.item.dueDate) : undefined,
      createdBy,
      position,
      createdAt,
      updatedAt
    }
    result.position = position
  }
  if (result.type === 'update') {
    const sanitized: Partial<TodoItem> = {}
    if (result.fields) {
      if (typeof result.fields.text === 'string') {
        sanitized.text = result.fields.text
      }
      if (typeof result.fields.completed === 'boolean') {
        sanitized.completed = result.fields.completed
      }
      if (result.fields.priority) {
        sanitized.priority = normalizePriority(result.fields.priority)
      }
      if (result.fields.dueDate) {
        sanitized.dueDate = new Date(result.fields.dueDate)
      }
      if (result.fields.assignedTo) {
        sanitized.assignedTo = toObjectId(result.fields.assignedTo)
      }
    }
    result.fields = sanitized
  }
  if (result.type === 'move') {
    const existing = list.items.find(item => item.id === result.itemId)
    if (result.fromPosition === undefined) {
      result.fromPosition = existing?.position
    }
    if (result.toPosition === undefined && result.position !== undefined) {
      result.toPosition = result.position
    }
    if (result.toPosition === undefined) {
      result.toPosition = result.fromPosition
    }
  }
  if (result.type === 'complete' && result.completed === undefined) {
    result.completed = true
  }
  return result
}

export interface ApplyOperationResult {
  version: number
  operation: OperationPayload | null
  items: TodoItem[]
}

export interface ConflictResolutionResult {
  resolvedOperations: OperationPayload[]
  currentVersion: number
}

export interface PresenceEntry {
  id: string
  username: string
  isOnline: boolean
  lastSeen?: Date
  role: 'owner' | CollaboratorRole
}

export default class CollaborationService {
  private readonly io: Server

  constructor(io: Server) {
    this.io = io
  }

  async applyOperation(listId: string, operation: OperationPayload, userId: string): Promise<ApplyOperationResult> {
    const list = await TodoListModel.findById(listId)
    if (!list) {
      throw new Error('List not found')
    }
    const role = resolveRole(list, userId)
    if (!hasEditorAccess(role)) {
      throw new Error('Forbidden')
    }
    const baseVersion = operation.version ?? list.version
    let transformed: OperationPayload | null = toOperationPayload(operation, userId, baseVersion, list)
    if (baseVersion < list.version) {
      const pending = await OperationModel.find({ listId, version: { $gt: baseVersion } }).sort({ version: 1 })
      for (const existing of pending) {
        const existingPayload = hydrateStoredOperation(existing)
        if (!transformed) {
          break
        }
        transformed = transform(transformed, existingPayload)
      }
    }
    if (!transformed) {
      return {
        version: list.version,
        operation: null,
        items: mapSubdocumentItems(list)
      }
    }
    const currentItems = mapSubdocumentItems(list)
    const updatedItems = applyOperation(currentItems, transformed)
    list.items = updatedItems as any
    list.version += 1
    list.lastModified = new Date()
    list.lastModifiedBy = new Types.ObjectId(userId)
    list.markModified('items')
    await list.save()
    await OperationModel.create({
      listId: list._id,
      userId: new Types.ObjectId(userId),
      type: transformed.type,
      itemId: transformed.itemId,
      data: serializeOperationData(transformed),
      version: list.version,
      timestamp: new Date(transformed.timestamp),
      applied: true
    })
    const payload = { ...transformed, version: list.version }
    this.io.to(`list-${listId}`).emit('operation-applied', {
      listId,
      version: list.version,
      operation: payload
    })
    return {
      version: list.version,
      operation: payload,
      items: updatedItems
    }
  }

  async handleConflict(listId: string, clientVersion: number, operations: OperationPayload[]): Promise<ConflictResolutionResult> {
    const list = await TodoListModel.findById(listId)
    if (!list) {
      throw new Error('List not found')
    }
    const pending = await OperationModel.find({ listId, version: { $gt: clientVersion } }).sort({ version: 1 })
    const resolved: OperationPayload[] = []
    for (const operation of operations) {
      let candidate: OperationPayload | null = toOperationPayload(operation, operation.userId, operation.version ?? clientVersion, list)
      for (const existing of pending) {
        if (!candidate) {
          break
        }
        const existingPayload = hydrateStoredOperation(existing)
        candidate = transform(candidate, existingPayload)
      }
      if (candidate) {
        resolved.push(candidate)
      }
    }
    return {
      resolvedOperations: resolved,
      currentVersion: list.version
    }
  }

  async getUserPresence(listId: string): Promise<PresenceEntry[]> {
    const list = await TodoListModel.findById(listId)
    if (!list) {
      throw new Error('List not found')
    }
    const ids = [
      list.owner,
      ...list.collaborators.map(collaborator => collaborator.user)
    ]
    const users = await UserModel.find({ _id: { $in: ids } })
    return users.map(user => {
      const role = user._id.toString() === list.owner.toString() ? 'owner' : list.collaborators.find(item => item.user.toString() === user._id.toString())?.role ?? 'viewer'
      return {
        id: user._id.toString(),
        username: user.username,
        isOnline: user.isOnline,
        lastSeen: user.lastSeen ?? undefined,
        role
      }
    })
  }

  async addCollaborator(listId: string, inviterUserId: string, inviteeEmail: string, role: CollaboratorRole) {
    const normalizedEmail = inviteeEmail.trim().toLowerCase()
    const list = await TodoListModel.findById(listId)
    if (!list) {
      throw new Error('List not found')
    }
    const inviterRole = resolveRole(list, inviterUserId)
    if (inviterRole !== 'owner' && inviterRole !== 'admin') {
      throw new Error('Forbidden')
    }
    const invitee = await UserModel.findOne({ email: normalizedEmail })
    if (!invitee) {
      throw new Error('Invitee not found')
    }
    if (list.owner.toString() === invitee._id.toString()) {
      throw new Error('User already owner')
    }
    const alreadyCollaborator = list.collaborators.some(item => item.user.toString() === invitee._id.toString())
    if (alreadyCollaborator) {
      throw new Error('User already collaborator')
    }
    list.collaborators.push({
      user: invitee._id,
      role,
      joinedAt: new Date()
    })
    list.markModified('collaborators')
    await list.save()
    this.io.to(`list-${listId}`).emit('collaborator-added', {
      listId,
      collaborator: {
        id: invitee._id.toString(),
        username: invitee.username,
        role
      }
    })
    return {
      id: invitee._id.toString(),
      username: invitee.username,
      role
    }
  }

  async getChangeHistory(listId: string, limit: number, offset: number) {
    const safeLimit = Math.min(Math.max(limit, 1), 100)
    const safeOffset = Math.max(offset, 0)
    const operations = await OperationModel.find({ listId })
      .sort({ timestamp: -1 })
      .skip(safeOffset)
      .limit(safeLimit)
    return operations.map(item => ({
      id: item._id.toString(),
      type: item.type,
      itemId: item.itemId,
      data: item.data,
      version: item.version,
      timestamp: item.timestamp,
      userId: item.userId.toString()
    }))
  }

  async getListSnapshot(listId: string) {
    const list = await TodoListModel.findById(listId)
    if (!list) {
      throw new Error('List not found')
    }
    return {
      id: list._id.toString(),
      meta: list.meta,
      items: mapSubdocumentItems(list),
      version: list.version,
      isPublic: list.isPublic,
      settings: list.settings,
      owner: list.owner.toString()
    }
  }

  async ensureViewAccess(listId: string, userId: string) {
    const list = await TodoListModel.findById(listId)
    if (!list) {
      throw new Error('List not found')
    }
    if (list.isPublic) {
      return
    }
    const role = resolveRole(list, userId)
    if (!role) {
      throw new Error('Forbidden')
    }
  }

  async setUserOnline(userId: string) {
    await UserModel.findByIdAndUpdate(userId, { isOnline: true })
  }

  async setUserOffline(userId: string) {
    await UserModel.findByIdAndUpdate(userId, { isOnline: false, lastSeen: new Date() })
  }
}

