import bcrypt from 'bcrypt';
import { InferSchemaType, Schema, model } from 'mongoose';
const userSchema = new Schema(
  {
    name: { type: String, required: true, trim: true },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    passwordHash: { type: String, required: true, select: false },
    role: { type: String, enum: ['admin', 'member'], default: 'member' },
    avatarUrl: String,
    refreshToken: { type: String, select: false },
  },
  {
    timestamps: true,
    toJSON: {
      transform: (_doc, ret) => {
        Reflect.deleteProperty(ret, 'passwordHash');
        Reflect.deleteProperty(ret, 'refreshToken');
        return ret;
      },
    },
  },
);
// BUG FIXED: removed a duplicate index.
// Original code:
//   userSchema.index({ email: 1 }, { unique: true });
// The `email` field above already has `unique: true`, which makes Mongoose
// create a unique index on it automatically. This extra line created the
// exact same index a second time, causing Mongoose's startup warning:
// "Duplicate schema index on {\"email\":1} found". Not a crash, just redundant
// index metadata - removed since the field-level `unique: true` is enough.
export type User = InferSchemaType<typeof userSchema>;
export const UserModel = model('User', userSchema);
export const hashPassword = (password: string) => bcrypt.hash(password, 12);
export const matchesPassword = (password: string, hash: string) => bcrypt.compare(password, hash);
