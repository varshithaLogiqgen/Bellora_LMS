import "dotenv/config";
import session from "express-session";
import connectPgSimple from "connect-pg-simple";
import { pool } from "./db.js";

declare module "express-session" {
  interface SessionData {
    userId: string;
  }
}

const secret = process.env.SESSION_SECRET;

if (!secret || secret.length < 32) {
  throw new Error("Set SESSION_SECRET in .env to a random value.");
}

const PgStore = connectPgSimple(session);

export const sessionMiddleware = session({
  name: "bellora.sid",
  secret,
  store: new PgStore({
    pool,
    tableName: "user_sessions",
    createTableIfMissing: true,
  }),
  resave: false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 8 * 60 * 60 * 1000,
  },
});
