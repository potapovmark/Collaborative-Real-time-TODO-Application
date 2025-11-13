import mongoose from 'mongoose'

export type CollaboratorRole = 'viewer' | 'editor' | 'admin'

export interface TodoListMeta {
  title: string
  description?: string
}

export interface TodoListSettings {
  [key: string]: unknown
}

export interface TodoCollaborator {
  user: mongoose.Types.ObjectId
  role: CollaboratorRole
  joinedAt: Date
}

export type TodoPriority = 'low' | 'medium' | 'high'

export interface TodoItem {
  id: string
  text: string
  completed: boolean
  assignedTo?: mongoose.Types.ObjectId
  priority: TodoPriority
  dueDate?: Date
  createdBy: mongoose.Types.ObjectId
  position: number
  createdAt: Date
  updatedAt: Date
}

export interface TodoList {
  meta: TodoListMeta
  owner: mongoose.Types.ObjectId
  collaborators: TodoCollaborator[]
  items: TodoItem[]
  version: number
  lastModified: Date
  lastModifiedBy?: mongoose.Types.ObjectId
  isPublic: boolean
  settings: TodoListSettings
}

type TodoListModel = mongoose.Model<TodoList>

const collaboratorSchema = new mongoose.Schema<TodoCollaborator>(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    role: { type: String, enum: ['viewer', 'editor', 'admin'], required: true },
    joinedAt: { type: Date, default: Date.now }
  },
  { _id: false }
)

const todoItemSchema = new mongoose.Schema<TodoItem>(
  {
    id: { type: String, required: true },
    text: { type: String, required: true },
    completed: { type: Boolean, default: false },
    assignedTo: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    priority: { type: String, enum: ['low', 'medium', 'high'], default: 'medium' },
    dueDate: { type: Date },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    position: { type: Number, required: true }
  },
  {
    _id: false,
    timestamps: true
  }
)

const todoListSchema = new mongoose.Schema<TodoList, TodoListModel>(
  {
    meta: {
      title: { type: String, required: true, trim: true },
      description: { type: String, default: '' }
    },
    owner: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    collaborators: { type: [collaboratorSchema], default: [] },
    items: { type: [todoItemSchema], default: [] },
    version: { type: Number, default: 0 },
    lastModified: { type: Date, default: Date.now },
    lastModifiedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    isPublic: { type: Boolean, default: false },
    settings: { type: mongoose.Schema.Types.Mixed, default: {} }
  },
  {
    timestamps: true
  }
)

todoListSchema.index({ owner: 1 })
todoListSchema.index({ 'collaborators.user': 1 })
todoListSchema.index({ lastModified: -1 })

const TodoListModel = mongoose.model<TodoList, TodoListModel>('TodoList', todoListSchema)

export default TodoListModel

