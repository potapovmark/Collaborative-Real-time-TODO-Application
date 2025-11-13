import { Request, Response, NextFunction } from 'express'
import jwt from 'jsonwebtoken'

interface TokenPayload {
  id: string
  username: string
}

const auth = (req: Request, res: Response, next: NextFunction) => {
  const secret = process.env.JWT_SECRET
  if (!secret) {
    return res.status(500).json({ message: 'JWT secret is not configured' })
  }
  const header = req.headers.authorization
  if (!header || !header.startsWith('Bearer ')) {
    return res.status(401).json({ message: 'Authorization header missing' })
  }
  const token = header.slice(7)
  try {
    const decoded = jwt.verify(token, secret) as TokenPayload
    if (!decoded.id || !decoded.username) {
      return res.status(403).json({ message: 'Invalid token payload' })
    }
    req.user = { id: decoded.id, username: decoded.username }
    next()
  } catch (error) {
    return res.status(403).json({ message: 'Invalid token' })
  }
}

export default auth

