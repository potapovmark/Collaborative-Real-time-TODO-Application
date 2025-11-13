import { Router } from 'express'
import mongoose, { HydratedDocument } from 'mongoose'
import TodoListModel, { CollaboratorRole, TodoList } from '../models/TodoList'
import auth from '../middleware/auth'

const router = Router()

router.use(auth)

const toObjectId = (id: string) => {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    return null
  }
  return new mongoose.Types.ObjectId(id)
}

const resolveRole = (list: HydratedDocument<TodoList>, userId: string): 'owner' | CollaboratorRole | null => {
  if (list.owner.toString() === userId) {
    return 'owner'
  }
  const collaborator = list.collaborators.find(item => item.user.toString() === userId)
  return collaborator ? collaborator.role : null
}

const ensureAccess = (list: HydratedDocument<TodoList>, userId: string) => {
  if (list.isPublic) {
    return true
  }
  if (list.owner.toString() === userId) {
    return true
  }
  return list.collaborators.some(item => item.user.toString() === userId)
}

router.get('/', async (req, res) => {
  const userId = req.user?.id
  if (!userId) {
    return res.status(401).json({ message: 'Unauthorized' })
  }
  const objectId = toObjectId(userId)
  if (!objectId) {
    return res.status(400).json({ message: 'Invalid user id' })
  }
  const lists = await TodoListModel.find({
    $or: [{ owner: objectId }, { 'collaborators.user': objectId }, { isPublic: true }]
  }).sort({ lastModified: -1 })
  res.json(lists)
})

router.post('/', async (req, res) => {
  const userId = req.user?.id
  if (!userId) {
    return res.status(401).json({ message: 'Unauthorized' })
  }
  const objectId = toObjectId(userId)
  if (!objectId) {
    return res.status(400).json({ message: 'Invalid user id' })
  }
  const title = typeof req.body.title === 'string' ? req.body.title.trim() : ''
  if (!title) {
    return res.status(400).json({ message: 'Title is required' })
  }
  const description = typeof req.body.description === 'string' ? req.body.description : ''
  const settings = req.body.settings && typeof req.body.settings === 'object' ? req.body.settings : {}
  const list = await TodoListModel.create({
    meta: { title, description },
    owner: objectId,
    collaborators: [],
    items: [],
    settings,
    version: 0,
    lastModified: new Date(),
    lastModifiedBy: objectId,
    isPublic: !!req.body.isPublic
  })
  res.status(201).json(list)
})

router.get('/:id', async (req, res) => {
  const userId = req.user?.id
  if (!userId) {
    return res.status(401).json({ message: 'Unauthorized' })
  }
  const listId = toObjectId(req.params.id)
  if (!listId) {
    return res.status(400).json({ message: 'Invalid list id' })
  }
  const list = await TodoListModel.findById(listId)
  if (!list) {
    return res.status(404).json({ message: 'List not found' })
  }
  if (!ensureAccess(list, userId)) {
    return res.status(403).json({ message: 'Forbidden' })
  }
  res.json(list)
})

router.patch('/:id', async (req, res) => {
  const userId = req.user?.id
  if (!userId) {
    return res.status(401).json({ message: 'Unauthorized' })
  }
  const listId = toObjectId(req.params.id)
  if (!listId) {
    return res.status(400).json({ message: 'Invalid list id' })
  }
  const list = await TodoListModel.findById(listId)
  if (!list) {
    return res.status(404).json({ message: 'List not found' })
  }
  const role = resolveRole(list, userId)
  if (role !== 'owner' && role !== 'admin') {
    return res.status(403).json({ message: 'Forbidden' })
  }
  const objectId = toObjectId(userId)
  if (!objectId) {
    return res.status(400).json({ message: 'Invalid user id' })
  }
  if (typeof req.body.title === 'string') {
    const title = req.body.title.trim()
    if (!title) {
      return res.status(400).json({ message: 'Title is required' })
    }
    list.meta.title = title
  }
  if (typeof req.body.description === 'string') {
    list.meta.description = req.body.description
  }
  if (typeof req.body.isPublic === 'boolean') {
    list.isPublic = req.body.isPublic
  }
  if (req.body.settings && typeof req.body.settings === 'object') {
    list.settings = req.body.settings
  }
  list.version += 1
  list.lastModified = new Date()
  list.lastModifiedBy = objectId
  await list.save()
  res.json(list)
})

router.delete('/:id', async (req, res) => {
  const userId = req.user?.id
  if (!userId) {
    return res.status(401).json({ message: 'Unauthorized' })
  }
  const listId = toObjectId(req.params.id)
  if (!listId) {
    return res.status(400).json({ message: 'Invalid list id' })
  }
  const list = await TodoListModel.findById(listId)
  if (!list) {
    return res.status(404).json({ message: 'List not found' })
  }
  if (list.owner.toString() !== userId) {
    return res.status(403).json({ message: 'Forbidden' })
  }
  await list.deleteOne()
  res.status(204).send()
})

router.get('/:id/export', async (req, res) => {
  const userId = req.user?.id
  if (!userId) {
    return res.status(401).json({ message: 'Unauthorized' })
  }
  const listId = toObjectId(req.params.id)
  if (!listId) {
    return res.status(400).json({ message: 'Invalid list id' })
  }
  const list = await TodoListModel.findById(listId)
  if (!list) {
    return res.status(404).json({ message: 'List not found' })
  }
  if (!ensureAccess(list, userId)) {
    return res.status(403).json({ message: 'Forbidden' })
  }
  res.json({
    meta: list.meta,
    items: list.items,
    version: list.version,
    settings: list.settings,
    lastModified: list.lastModified,
    lastModifiedBy: list.lastModifiedBy
  })
})

export default router

