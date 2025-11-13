import { OperationType } from '../models/Operation'
import { TodoItem } from '../models/TodoList'

export interface OperationPayload {
  type: OperationType
  itemId?: string
  item?: TodoItem
  fields?: Partial<TodoItem>
  position?: number
  fromPosition?: number
  toPosition?: number
  completed?: boolean
  timestamp: number
  version: number
  userId: string
}

type NullableOperation = OperationPayload | null

const cloneOperation = (operation: OperationPayload): OperationPayload => ({
  ...operation,
  item: operation.item ? { ...operation.item } : undefined,
  fields: operation.fields ? { ...operation.fields } : undefined
})

const getPrimaryPosition = (operation: OperationPayload) => {
  if (operation.position !== undefined) {
    return operation.position
  }
  if (operation.toPosition !== undefined) {
    return operation.toPosition
  }
  if (operation.fromPosition !== undefined) {
    return operation.fromPosition
  }
  if (operation.item?.position !== undefined) {
    return operation.item.position
  }
  return undefined
}

const shouldShiftAdd = (current: OperationPayload, other: OperationPayload) => {
  if (current.timestamp === other.timestamp) {
    return current.userId > other.userId
  }
  return current.timestamp > other.timestamp
}

const adjustForAddition = (position: number, addPosition: number) => {
  return position >= addPosition ? position + 1 : position
}

const adjustForDeletion = (position: number, deletePosition: number) => {
  return position > deletePosition ? position - 1 : position
}

const adjustForMove = (position: number, from: number, to: number) => {
  if (from === to) {
    return position
  }
  if (from < to) {
    if (position > from && position <= to) {
      return position - 1
    }
    if (position === from) {
      return to
    }
    return position
  }
  if (position >= to && position < from) {
    return position + 1
  }
  if (position === from) {
    return to
  }
  return position
}

export const transform = (source: OperationPayload, against: OperationPayload): NullableOperation => {
  const result = cloneOperation(source)
  const sourcePosition = getPrimaryPosition(result)
  const againstPosition = getPrimaryPosition(against)
  if (result.type === 'add' && against.type === 'add' && sourcePosition !== undefined && againstPosition !== undefined) {
    if (sourcePosition > againstPosition || (sourcePosition === againstPosition && shouldShiftAdd(result, against))) {
      const newPosition = sourcePosition + 1
      result.position = newPosition
      if (result.item) {
        result.item.position = newPosition
      }
    }
    return result
  }
  if (result.type === 'add' && against.type === 'move' && sourcePosition !== undefined && against.fromPosition !== undefined && against.toPosition !== undefined) {
    const newPosition = adjustForMove(sourcePosition, against.fromPosition, against.toPosition)
    result.position = newPosition
    if (result.item) {
      result.item.position = newPosition
    }
    return result
  }
  if (result.type === 'add' && against.type === 'delete' && sourcePosition !== undefined && againstPosition !== undefined) {
    const newPosition = adjustForDeletion(sourcePosition, againstPosition)
    result.position = newPosition
    if (result.item) {
      result.item.position = newPosition
    }
    return result
  }
  if (result.type === 'update' && against.type === 'delete' && result.itemId && result.itemId === against.itemId) {
    return null
  }
  if (result.type === 'update' && against.type === 'update' && result.itemId && result.itemId === against.itemId && result.fields && against.fields) {
    if (result.timestamp <= against.timestamp) {
      for (const key of Object.keys(against.fields) as Array<keyof TodoItem>) {
        delete result.fields[key]
      }
      if (Object.keys(result.fields).length === 0) {
        return null
      }
    }
    return result
  }
  if (result.type === 'delete' && against.type === 'update' && result.itemId && result.itemId === against.itemId) {
    return result
  }
  if (result.type === 'delete' && against.type === 'add' && against.item && result.itemId === against.item.id) {
    return null
  }
  if (result.type === 'delete' && against.type === 'move' && result.itemId && result.itemId === against.itemId && against.toPosition !== undefined) {
    result.fromPosition = against.toPosition
    return result
  }
  if (result.type === 'move' && against.type === 'delete' && result.itemId && result.itemId === against.itemId) {
    return null
  }
  if (result.type === 'move' && against.type === 'add' && againstPosition !== undefined) {
    if (result.fromPosition !== undefined) {
      result.fromPosition = adjustForAddition(result.fromPosition, againstPosition)
    }
    if (result.toPosition !== undefined) {
      result.toPosition = adjustForAddition(result.toPosition, againstPosition)
    }
    return result
  }
  if (result.type === 'move' && against.type === 'delete' && againstPosition !== undefined) {
    if (result.fromPosition !== undefined) {
      result.fromPosition = adjustForDeletion(result.fromPosition, againstPosition)
    }
    if (result.toPosition !== undefined) {
      result.toPosition = adjustForDeletion(result.toPosition, againstPosition)
    }
    return result
  }
  if (result.type === 'move' && against.type === 'move') {
    if (result.itemId && result.itemId === against.itemId && against.toPosition !== undefined) {
      result.fromPosition = against.toPosition
      return result
    }
    if (against.fromPosition !== undefined && against.toPosition !== undefined) {
      if (result.fromPosition !== undefined) {
        result.fromPosition = adjustForMove(result.fromPosition, against.fromPosition, against.toPosition)
      }
      if (result.toPosition !== undefined) {
        result.toPosition = adjustForMove(result.toPosition, against.fromPosition, against.toPosition)
      }
    }
    return result
  }
  if (result.type === 'complete' && against.type === 'delete' && result.itemId && result.itemId === against.itemId) {
    return null
  }
  return result
}

const normalizePositions = (items: TodoItem[]) => {
  const sorted = [...items].sort((a, b) => a.position - b.position)
  return sorted.map((item, index) => ({
    ...item,
    position: index
  }))
}

export const applyOperation = (items: TodoItem[], operation: OperationPayload | null) => {
  if (!operation) {
    return items
  }
  const list = items.map(item => ({ ...item }))
  if (operation.type === 'add') {
    if (!operation.item) {
      return list
    }
    const position = operation.position ?? operation.item.position ?? list.length
    const newItem: TodoItem = {
      ...operation.item,
      position,
      createdAt: operation.item.createdAt ?? new Date(),
      updatedAt: operation.item.updatedAt ?? new Date()
    }
    const adjusted = list.map(item =>
      item.position >= position ? { ...item, position: item.position + 1 } : item
    )
    adjusted.push(newItem)
    return normalizePositions(adjusted)
  }
  if (operation.type === 'update' && operation.itemId) {
    const index = list.findIndex(item => item.id === operation.itemId)
    if (index === -1) {
      return list
    }
    const updated: TodoItem = {
      ...list[index],
      ...(operation.fields ?? {}),
      updatedAt: new Date()
    }
    if (operation.completed !== undefined) {
      updated.completed = operation.completed
    }
    list[index] = updated
    return normalizePositions(list)
  }
  if (operation.type === 'delete' && operation.itemId) {
    const index = list.findIndex(item => item.id === operation.itemId)
    if (index === -1) {
      return list
    }
    const removedPosition = list[index].position
    const remaining = list.filter((_, idx) => idx !== index).map(item =>
      item.position > removedPosition ? { ...item, position: item.position - 1 } : item
    )
    return normalizePositions(remaining)
  }
  if (operation.type === 'move' && operation.itemId) {
    const index = list.findIndex(item => item.id === operation.itemId)
    if (index === -1) {
      return list
    }
    const fromPosition = list[index].position
    const target = operation.toPosition ?? operation.position ?? fromPosition
    const boundedTarget = Math.max(0, Math.min(list.length - 1, target))
    const itemsWithout = list.filter((_, idx) => idx !== index)
    const moving = { ...list[index], position: boundedTarget, updatedAt: new Date() }
    const reordered = [
      ...itemsWithout.slice(0, boundedTarget),
      moving,
      ...itemsWithout.slice(boundedTarget)
    ]
    return normalizePositions(reordered)
  }
  if (operation.type === 'complete' && operation.itemId) {
    const index = list.findIndex(item => item.id === operation.itemId)
    if (index === -1) {
      return list
    }
    list[index] = {
      ...list[index],
      completed: operation.completed ?? true,
      updatedAt: new Date()
    }
    return list
  }
  return list
}

