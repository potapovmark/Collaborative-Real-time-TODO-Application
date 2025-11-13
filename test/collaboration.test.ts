import test from 'node:test'
import assert from 'node:assert/strict'
import { Types } from 'mongoose'
import { transform, applyOperation, OperationPayload } from '../src/services/OperationalTransform'
import { TodoItem } from '../src/models/TodoList'

const createItem = (id: string, position: number): TodoItem => {
  const owner = new Types.ObjectId()
  return {
    id,
    text: `Task ${id}`,
    completed: false,
    assignedTo: undefined,
    priority: 'medium',
    dueDate: undefined,
    createdBy: owner,
    position,
    createdAt: new Date(),
    updatedAt: new Date()
  }
}

test('transform resolves concurrent additions by timestamp', () => {
  const op1: OperationPayload = {
    type: 'add',
    itemId: 'a',
    item: {
      ...createItem('a', 0)
    },
    position: 0,
    timestamp: 200,
    version: 1,
    userId: 'user-b'
  }
  const op2: OperationPayload = {
    type: 'add',
    itemId: 'b',
    item: {
      ...createItem('b', 0)
    },
    position: 0,
    timestamp: 100,
    version: 1,
    userId: 'user-a'
  }
  const transformed = transform(op1, op2)
  assert.ok(transformed)
  assert.equal(transformed.position, 1)
})

test('transform nullifies update after delete', () => {
  const updateOp: OperationPayload = {
    type: 'update',
    itemId: 'a',
    fields: { text: 'Updated' },
    timestamp: 200,
    version: 2,
    userId: 'user'
  }
  const deleteOp: OperationPayload = {
    type: 'delete',
    itemId: 'a',
    timestamp: 150,
    version: 2,
    userId: 'other'
  }
  const transformed = transform(updateOp, deleteOp)
  assert.equal(transformed, null)
})

test('applyOperation moves items and recalculates positions', () => {
  const items = [createItem('a', 0), createItem('b', 1), createItem('c', 2)]
  const moveOp: OperationPayload = {
    type: 'move',
    itemId: 'c',
    fromPosition: 2,
    toPosition: 0,
    timestamp: 100,
    version: 1,
    userId: 'user'
  }
  const result = applyOperation(items, moveOp)
  assert.equal(result[0].id, 'c')
  assert.equal(result[0].position, 0)
  assert.equal(result[1].position, 1)
  assert.equal(result[2].position, 2)
})

test('applyOperation adds new item and shifts positions', () => {
  const items = [createItem('a', 0), createItem('b', 1)]
  const addOp: OperationPayload = {
    type: 'add',
    itemId: 'c',
    item: {
      ...createItem('c', 0)
    },
    position: 0,
    timestamp: 100,
    version: 1,
    userId: 'user'
  }
  const result = applyOperation(items, addOp)
  assert.equal(result.length, 3)
  assert.equal(result[0].id, 'c')
  assert.equal(result[1].position, 1)
  assert.equal(result[2].position, 2)
})

