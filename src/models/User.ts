import mongoose from 'mongoose'
import bcrypt from 'bcryptjs'

export interface UserPreferences {
  [key: string]: unknown
}

export interface User {
  username: string
  email: string
  password: string
  avatar?: string
  isOnline: boolean
  lastSeen?: Date
  preferences: UserPreferences
}

export interface UserMethods {
  comparePassword(candidate: string): Promise<boolean>
}

export type UserDocument = mongoose.HydratedDocument<User, UserMethods>

type UserModel = mongoose.Model<User, {}, UserMethods>

const userSchema = new mongoose.Schema<User, UserModel, UserMethods>(
  {
    username: { type: String, required: true, unique: true, trim: true },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    password: { type: String, required: true },
    avatar: { type: String },
    isOnline: { type: Boolean, default: false },
    lastSeen: { type: Date },
    preferences: { type: mongoose.Schema.Types.Mixed, default: {} }
  },
  {
    timestamps: true
  }
)

userSchema.pre('save', async function (this: UserDocument, next) {
  if (!this.isModified('password')) {
    return next()
  }
  const salt = await bcrypt.genSalt(10)
  this.password = await bcrypt.hash(this.password, salt)
  next()
})

userSchema.methods.comparePassword = function (this: UserDocument, candidate: string) {
  return bcrypt.compare(candidate, this.password)
}

const UserModel = mongoose.model<User, UserModel>('User', userSchema)

export default UserModel

