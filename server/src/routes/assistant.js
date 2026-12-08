import { Router } from "express";
import { aiEnabled, askAi } from "../aiAssistant.js";
import { answerQuestion } from "../assistant.js";

const router = Router();

function cleanHistory(history) {
  if (!Array.isArray(history)) return [];
  return history
    .filter((message) => message && (message.role === "user" || message.role === "bot") && typeof message.text === "string")
    .slice(-10)
    .map((message) => ({ role: message.role, text: message.text.slice(0, 1500) }));
}

router.post("/", async (req, res) => {
  const question = String(req.body?.question || "").trim().slice(0, 500);
  if (!question) {
    res.status(400).json({ message: "Type a question first." });
    return;
  }
  if (aiEnabled()) {
    try {
      res.json({ answer: await askAi(question, cleanHistory(req.body?.history)), source: "ai" });
      return;
    } catch (error) {
      console.error("AI assistant failed, using rules instead.", error.message);
    }
  }
  res.json({ answer: answerQuestion(question), source: "rules" });
});

export default router;
