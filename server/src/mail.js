import nodemailer from "nodemailer";

export function mailConfigured() {
  return Boolean(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS);
}

export async function sendResetCode(email, code) {
  if (!mailConfigured()) {
    console.log(
      `[password-reset] ${email} code ${code} expires in 10 minutes. SMTP is not set, so this code is only in the server log.`,
    );
    return { demo: !process.env.VERCEL };
  }

  const port = Number(process.env.SMTP_PORT) || 587;
  const transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port,
    secure: port === 465,
    auth: {
      user: process.env.SMTP_USER,
      pass: process.env.SMTP_PASS,
    },
  });

  await transporter.sendMail({
    from: process.env.SMTP_FROM || process.env.SMTP_USER,
    to: email,
    subject: "Your BorrowBox password reset code",
    text: [
      `Your BorrowBox password reset code is ${code}.`,
      "It expires in 10 minutes.",
      "If you did not ask to reset your password, you can ignore this email.",
    ].join("\n"),
  });

  return { demo: false };
}
