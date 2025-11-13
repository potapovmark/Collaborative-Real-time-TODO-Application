import mongoose from 'mongoose'

export type OperationType = 'add' | 'update' | 'delete' | 'move' | 'complete'

export interface Operation {
  listId: mongoose.Types.ObjectId
  userId: mongoose.Types.ObjectId
  type: OperationType
  itemId?: string
  data: Record<string, unknown>
  version: number
  timestamp: Date
  applied: boolean
}

type OperationModel = mongoose.Model<Operation>

const operationSchema = new mongoose.Schema<Operation, OperationModel>(
  {
    listId: { type: mongoose.Schema.Types.ObjectId, ref: 'TodoList', required: true, index: true },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    type: { type: String, enum: ['add', 'update', 'delete', 'move', 'complete'], required: true },
    itemId: { type: String },
    data: { type: mongoose.Schema.Types.Mixed, required: true },
    version: { type: Number, required: true },
    timestamp: { type: Date, default: Date.now },
    applied: { type: Boolean, default: false }
  },
  {
    timestamps: false
  }
)

operationSchema.index({ listId: 1, version: 1 }, { unique: true })
operationSchema.index({ listId: 1, timestamp: 1 })

const OperationModel = mongoose.model<Operation, OperationModel>('Operation', operationSchema)

export default OperationModel

