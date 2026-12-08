import mongoose from "mongoose";
import {
  COLLEGE_DOMAIN,
  DEPOSIT_SHARE,
  MAX_ITEM_VALUE,
  MAX_PHOTOS,
  MAX_RENTAL_DAYS,
  MAX_RENT_SHARE,
  MIN_DEPOSIT,
  MIN_ITEM_VALUE,
  MIN_RENT,
  NEW_USER_VALUE_LIMIT,
  allowedExamples,
  blockedExamples,
} from "../../client/src/data.js";
import { connectDb } from "./db.js";
import { Category } from "./models/Category.js";
import { Club } from "./models/Club.js";
import { Item } from "./models/Item.js";

const MODEL = process.env.GEMINI_MODEL || "gemini-2.5-flash";
const PICKUP = ["Main Block", "Library", "Hostel A", "Hostel B", "Girls Hostel", "Sports Complex", "Auditorium"];

const RULES = `
BorrowBox is a campus-only rental site for BMS College of Engineering (BMSCE) students and clubs. Students list costly gear they rarely use, and other students borrow it for a few days.

Accounts: sign up only with a college email ending in ${COLLEGE_DOMAIN}. USN looks like 1BM25CS001 (1BM, two-digit year, two-letter branch, three digits). Password at least 6 characters. Forgot password: enter only the college email. The server emails a 6-digit code that expires in 10 minutes. The student enters that code and a new password. A USN cannot reset a password.

Listing: item must be worth ₹${MIN_ITEM_VALUE}–₹${MAX_ITEM_VALUE}. Needs 1–${MAX_PHOTOS} real photos (JPEG, PNG, or WebP, at least 400px each side), a specific title, a description of at least 20 characters, a category, a pickup point, and available dates. Owners can edit or delete their own listings from the item page or My Listings on the Dashboard.
Allowed: ${allowedExamples.join("; ")}.
Not allowed: ${blockedExamples.map((entry) => `${entry.what} (${entry.why})`).join("; ")}.

Money: rent starts at ₹${MIN_RENT}/day and can't be more than ${MAX_RENT_SHARE * 100}% of the original price per day. Suggested rent is about 2.5% of the price. Deposit is ${DEPOSIT_SHARE * 100}% of the original price, at least ₹${MIN_DEPOSIT}. Rent and deposit are paid to the owner in cash or UPI at handover. No online payment and no delivery.

Renting: rentals last 1–${MAX_RENTAL_DAYS} days. Pick dates on the item page and send a request. The owner accepts or rejects it; the borrower can cancel while it is pending. Already-booked dates are refused. You can't request your own item. After acceptance you meet at the pickup point; the owner marks it handed over, then returned or disputed.
Pickup points: ${PICKUP.join(", ")}.
New accounts can borrow items worth up to ₹${NEW_USER_VALUE_LIMIT} until two rentals are completed.
Damage: normal wear is free. Minor damage is the repair cost, up to the deposit. Major damage or loss is the depreciated value, up to the original price. Late return costs one extra day's rent per late day. Disputes go to the club coordinator or campus admin. Two unresolved damage or late cases lead to suspension.
Reviews: one review per item after a rental, 1–5 stars and a comment of at least 10 characters.

Site pages: Home, Explore (search and filter items), Categories, Clubs, List (list an item), Dashboard (my requests, requests on my items, my listings), Login / Sign up.
`.trim();

const INSTRUCTIONS = `
You are the Borrowing assistant on the BorrowBox website. Answer like a friendly helper in plain, short English (usually 1–4 sentences, use a short list only when listing items).

- Greetings or small talk (hi, thanks, how are you): reply warmly and briefly, then offer help with BorrowBox.
- Questions about BorrowBox (rules, renting, listing, payments, accounts, pages, items, prices, categories, clubs): answer using only the RULES and LIVE DATA below. Use rupee amounts like ₹150. When recommending items, name the real listings with their rent and pickup point.
- Rent has no fixed upper amount in rupees: it is at most 10% of that item's original price per day. Never state a price range that isn't in the data.
- If LIVE DATA says listings are unavailable, tell the user to check the Explore page instead of naming items.
- If something about BorrowBox isn't covered below, say you don't know that detail and suggest contacting the club coordinator or campus admin. Never invent policies, items, or prices.
- Anything unrelated to BorrowBox (coding help, homework, general knowledge, news, other websites): politely decline in one sentence and say you can help with borrowing, listing, rent, deposit, rental dates, accounts, and items on BorrowBox.
- Don't use markdown headings, bold, or tables.
`.trim();

let lastDbFailure = 0;

async function liveData() {
  if (mongoose.connection.readyState !== 1 && Date.now() - lastDbFailure > 60000) {
    try {
      await connectDb();
    } catch {
      lastDbFailure = Date.now();
    }
  }
  if (mongoose.connection.readyState !== 1) return "Live listings are unavailable right now.";
  const [categories, clubs, items] = await Promise.all([
    Category.find().lean(),
    Club.find().sort({ code: 1 }).lean(),
    Item.find().populate("category club").sort({ code: -1 }).limit(120).lean(),
  ]);
  const categoryLines = categories.map((category) => `- ${category.name}: ${category.description}`);
  const clubLines = clubs.map((club) => `- ${club.name} (${club.category}): ${club.description}`);
  const itemLines = items.map((item) => {
    const from = new Date(item.availableFrom).toISOString().slice(0, 10);
    const to = new Date(item.availableTo).toISOString().slice(0, 10);
    const owner = item.club ? `${item.club.name} club` : item.ownerName;
    return `- #${item.code} ${item.title} | ${item.category?.name ?? "Uncategorised"} | ₹${item.pricePerDay}/day, deposit ₹${item.deposit}, worth ₹${item.originalPrice} | ${item.condition} | ${owner} at ${item.location} | ${item.available ? `free ${from} to ${to}` : "not available"}`;
  });
  return [
    `Categories:\n${categoryLines.join("\n")}`,
    `Clubs:\n${clubLines.join("\n")}`,
    `Items (${items.length}):\n${itemLines.join("\n")}`,
  ].join("\n\n");
}

export function aiEnabled() {
  return Boolean(process.env.GROQ_API_KEY || process.env.GEMINI_API_KEY);
}

async function askGroq(system, question, history) {
  const response = await fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${process.env.GROQ_API_KEY}` },
    body: JSON.stringify({
      model: process.env.GROQ_MODEL || "openai/gpt-oss-120b",
      temperature: 0.4,
      max_tokens: 1500,
      reasoning_effort: "low",
      messages: [
        { role: "system", content: system },
        ...history.map((message) => ({ role: message.role === "user" ? "user" : "assistant", content: message.text })),
        { role: "user", content: question },
      ],
    }),
    signal: AbortSignal.timeout(20000),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error?.message || `Groq returned ${response.status}`);
  const text = data.choices?.[0]?.message?.content?.trim();
  if (!text) throw new Error("Groq returned no answer");
  return text;
}

function plain(text) {
  return text
    .replace(/\*\*(.+?)\*\*/g, "$1")
    .replace(/^#+\s*/gm, "")
    .replace(/[ \t]+$/gm, "");
}

export async function askAi(question, history = []) {
  const today = new Date().toISOString().slice(0, 10);
  const system = `${INSTRUCTIONS}\n\nToday is ${today}.\n\nRULES:\n${RULES}\n\nLIVE DATA:\n${await liveData()}`;
  if (process.env.GROQ_API_KEY) return plain(await askGroq(system, question, history));
  const contents = [
    ...history.map((message) => ({
      role: message.role === "user" ? "user" : "model",
      parts: [{ text: message.text }],
    })),
    { role: "user", parts: [{ text: question }] },
  ];

  const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": process.env.GEMINI_API_KEY },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: system }] },
      contents,
      generationConfig: { temperature: 0.4, maxOutputTokens: 600, thinkingConfig: { thinkingBudget: 0 } },
    }),
    signal: AbortSignal.timeout(20000),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error?.message || `Gemini returned ${response.status}`);
  const text = data.candidates?.[0]?.content?.parts?.map((part) => part.text || "").join("").trim();
  if (!text) throw new Error("Gemini returned no answer");
  return plain(text);
}
