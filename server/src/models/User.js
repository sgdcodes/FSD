import mongoose from "mongoose";

const userSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    usn: { type: String, required: true, unique: true, uppercase: true, trim: true },
    passwordHash: { type: String, required: true },
    resetCodeHash: { type: String },
    resetCodeExpires: { type: Date },
    resetCodeAttempts: { type: Number, default: 0 },
    resetCodeSentAt: { type: Date },
  },
  { timestamps: true },
);

export const User = mongoose.model("User", userSchema);
