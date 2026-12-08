import crypto from "crypto";
import bcrypt from "bcryptjs";
import { Router } from "express";
import jwt from "jsonwebtoken";
import { COLLEGE_DOMAIN, usnError } from "../../../client/src/data.js";
import { mailConfigured, sendResetCode } from "../mail.js";
import { User } from "../models/User.js";

const CODE_TTL_MS = 10 * 60 * 1000;
const RESEND_COOLDOWN_MS = 60 * 1000;
const MAX_CODE_ATTEMPTS = 5;
const RESET_SENT = "If that college email is registered, a 6-digit code is on its way. It expires in 10 minutes.";
const RESET_REJECTED = "That code is wrong or has expired. Request a new one.";

const router = Router();
const COOKIE = "token";
const WEEK = 7 * 24 * 60 * 60 * 1000;

function publicUser(user) {
  return { id: String(user._id), name: user.name, email: user.email, usn: user.usn };
}

function sign(user) {
  return jwt.sign({ sub: String(user._id) }, process.env.JWT_SECRET, { expiresIn: "7d" });
}

function cookieOptions(extra = {}) {
  return {
    httpOnly: true,
    sameSite: "lax",
    secure: Boolean(process.env.VERCEL),
    path: "/",
    ...extra,
  };
}

function setCookie(res, token) {
  res.cookie(COOKIE, token, cookieOptions({ maxAge: WEEK }));
}

function readUser(req) {
  const token = req.cookies?.[COOKIE];
  if (!token) return null;
  try {
    return jwt.verify(token, process.env.JWT_SECRET);
  } catch {
    return null;
  }
}

export async function requireUser(req, res, next) {
  const payload = readUser(req);
  if (!payload?.sub) return res.status(401).json({ message: "Log in to continue." });
  const user = await User.findById(payload.sub);
  if (!user) return res.status(401).json({ message: "Log in to continue." });
  req.user = user;
  next();
}

function validate({ name, email, usn, password }, { register }) {
  if (register && (!name || name.trim().length < 2)) return "Enter your full name.";
  if (!email || !email.toLowerCase().endsWith(COLLEGE_DOMAIN)) {
    return `Use your college email ending in ${COLLEGE_DOMAIN}.`;
  }
  if (register && usnError(usn)) return usnError(usn);
  if (!password || password.length < 6) return "Password must be at least 6 characters.";
  return "";
}

router.post("/register", async (req, res) => {
  const name = String(req.body.name || "").trim();
  const email = String(req.body.email || "").trim().toLowerCase();
  const usn = String(req.body.usn || "").trim().toUpperCase();
  const { password } = req.body;
  const message = validate({ name, email, usn, password }, { register: true });
  if (message) return res.status(400).json({ message });

  if (await User.findOne({ email })) return res.status(409).json({ message: "An account with this email already exists." });
  if (await User.findOne({ usn })) return res.status(409).json({ message: "An account with this USN already exists." });

  const user = await User.create({
    name,
    email,
    usn,
    passwordHash: await bcrypt.hash(password, 10),
  });
  setCookie(res, sign(user));
  res.status(201).json(publicUser(user));
});

router.post("/login", async (req, res) => {
  const email = String(req.body.email || "").trim().toLowerCase();
  const { password } = req.body;
  const message = validate({ email, password }, { register: false });
  if (message) return res.status(400).json({ message });

  const user = await User.findOne({ email });
  if (!user) return res.status(401).json({ message: "No account with that email yet. Create one on this site first." });
  if (!(await bcrypt.compare(password, user.passwordHash))) {
    return res.status(401).json({ message: "That password doesn't match this account." });
  }
  setCookie(res, sign(user));
  res.json(publicUser(user));
});

function hashCode(code) {
  return crypto.createHmac("sha256", process.env.JWT_SECRET).update(code).digest("hex");
}

function codesMatch(code, hash) {
  const actual = Buffer.from(hashCode(code), "hex");
  const expected = Buffer.from(String(hash || ""), "hex");
  if (!actual.length || actual.length !== expected.length) return false;
  return crypto.timingSafeEqual(actual, expected);
}

function clearReset(user) {
  user.resetCodeHash = null;
  user.resetCodeExpires = null;
  user.resetCodeAttempts = 0;
  user.resetCodeSentAt = null;
}

router.post("/forgot", async (req, res) => {
  const email = String(req.body.email || "").trim().toLowerCase();
  if (!email.endsWith(COLLEGE_DOMAIN)) {
    return res.status(400).json({ message: `Use your college email ending in ${COLLEGE_DOMAIN}.` });
  }
  if (process.env.VERCEL && !mailConfigured()) {
    return res.status(503).json({ message: "Password reset email is not set up on this server yet." });
  }

  const user = await User.findOne({ email });
  if (!user) return res.json({ ok: true, message: RESET_SENT });

  const sentAt = user.resetCodeSentAt ? new Date(user.resetCodeSentAt).getTime() : 0;
  if (user.resetCodeHash && sentAt && Date.now() - sentAt < RESEND_COOLDOWN_MS) {
    return res.json({ ok: true, message: RESET_SENT });
  }

  const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, "0");
  user.resetCodeHash = hashCode(code);
  user.resetCodeExpires = new Date(Date.now() + CODE_TTL_MS);
  user.resetCodeAttempts = 0;
  user.resetCodeSentAt = new Date();
  await user.save();

  try {
    const delivery = await sendResetCode(email, code);
    const payload = { ok: true, message: RESET_SENT };
    if (delivery.demo) payload.demoCode = code;
    res.json(payload);
  } catch (error) {
    console.error("Password reset email failed.", error.message);
    clearReset(user);
    await user.save();
    res.status(503).json({ message: "We couldn't send the reset email. Try again in a moment." });
  }
});

router.post("/reset", async (req, res) => {
  const email = String(req.body.email || "").trim().toLowerCase();
  const code = String(req.body.code || "").trim();
  const password = String(req.body.password || "");
  if (!email.endsWith(COLLEGE_DOMAIN)) {
    return res.status(400).json({ message: `Use your college email ending in ${COLLEGE_DOMAIN}.` });
  }
  if (!/^\d{6}$/.test(code)) return res.status(400).json({ message: "Enter the 6-digit code from your email." });
  if (password.length < 6) return res.status(400).json({ message: "Password must be at least 6 characters." });

  const user = await User.findOne({ email });
  const expires = user?.resetCodeExpires ? new Date(user.resetCodeExpires).getTime() : 0;
  if (!user?.resetCodeHash || !expires || expires <= Date.now()) {
    return res.status(401).json({ message: RESET_REJECTED });
  }
  if (!codesMatch(code, user.resetCodeHash)) {
    user.resetCodeAttempts = (user.resetCodeAttempts || 0) + 1;
    if (user.resetCodeAttempts >= MAX_CODE_ATTEMPTS) clearReset(user);
    await user.save();
    return res.status(401).json({ message: RESET_REJECTED });
  }

  user.passwordHash = await bcrypt.hash(password, 10);
  clearReset(user);
  await user.save();
  res.json({ ok: true, message: "Password updated. Log in with your new password." });
});

router.post("/logout", (_req, res) => {
  res.clearCookie(COOKIE, cookieOptions());
  res.json({ ok: true });
});

router.get("/me", requireUser, (req, res) => {
  res.json(publicUser(req.user));
});

export default router;
