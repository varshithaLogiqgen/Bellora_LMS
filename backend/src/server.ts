import "dotenv/config";
import authRouter from "./auth.js";
import superAdminRouter from "./super-admin.js";
import { sessionMiddleware } from "./session.js";
import { startDeadlineReminders } from "./deadline-reminders.js";
import { startEmailOutbox } from "./email-outbox.js";
import { startJobsSync } from "./institute-placements-sync.js";
import { startExamExpiry } from "./institute-placement-exams.js";
import { startWhatsAppQueue } from "./whatsapp.js";
import { pool } from "./db.js";
import express, { type ErrorRequestHandler } from "express";
import cors from "cors";
import helmet from "helmet";

const app = express();
const port = Number(process.env.PORT ?? 4000);

if (process.env.NODE_ENV === "production") {
  console.warn(
    "Account invitations and password recovery have no configured email provider. Configure email delivery before enabling these workflows in production.",
  );
}

app.disable("x-powered-by");

app.use(helmet());

app.use(
  cors({
    origin: process.env.FRONTEND_URL ?? "http://localhost:3000",
    credentials: true,
  }),
);

app.set("trust proxy", 1);
app.use(express.json({ limit: "1mb" }));
app.use(sessionMiddleware);
app.use("/api/auth", authRouter);
app.use("/api/super-admin", superAdminRouter);

app.get("/api/health", (_req, res) => {
  res.json({
    success: true,
    service: "Bellora LMS API",
    status: "running",
  });
});

app.get("/api/platform", (_req, res) => {
  res.json({
    name: "Bellora LMS",
    learningAreas: [
      { id: "company", name: "Company LMS" },
      { id: "institute", name: "Institute LMS" },
    ],
  });
});

app.get("/api/database/health", async (_req, res) => {
  try {
    const result = await pool.query(
      "SELECT current_database() AS database, NOW() AS server_time",
    );

    res.json({
      success: true,
      message: "PostgreSQL connected successfully",
      ...result.rows[0],
    });
  } catch (error) {
    console.error("Database connection failed:", error);

    res.status(503).json({
      success: false,
      message: "Database connection failed",
    });
  }
});

app.use((_req, res) => {
  res.status(404).json({
    success: false,
    message: "API endpoint not found",
  });
});

const handleError: ErrorRequestHandler = (error, _req, res, _next) => {
  console.error(error);

  const invalidJson =
    error instanceof SyntaxError &&
    "type" in error &&
    error.type === "entity.parse.failed";

  const isDev = process.env.NODE_ENV !== "production";
  const devMessage =
    isDev && error instanceof Error ? ` [${error.message}]` : "";

  res.status(invalidJson ? 400 : 500).json({
    success: false,
    message: invalidJson
      ? "Invalid JSON request"
      : `An unexpected error occurred${devMessage}`,
  });
};

app.use(handleError);

app.listen(port, () => {
  console.log(`Bellora LMS API: http://localhost:${port}`);
  startDeadlineReminders();
  startEmailOutbox();
  startJobsSync();
  startExamExpiry();
  startWhatsAppQueue();
});