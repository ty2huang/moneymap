import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";

// Nothing financial belongs in this database: no account, category or payee names, and no amounts.

const at = (name: string) => timestamp(name, { withTimezone: true });
const createdAt = at("created_at").notNull().defaultNow();
const updatedAt = at("updated_at").notNull().defaultNow();

// Better Auth reads and writes the first four tables, and chose their fields:
// https://better-auth.com/docs/concepts/database#core-schema

export const users = pgTable("users", {
  id: uuid("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").notNull(),
  image: text("image"),
  createdAt,
  updatedAt,
});

export const sessions = pgTable(
  "sessions",
  {
    id: uuid("id").primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    token: text("token").notNull().unique(),
    expiresAt: at("expires_at").notNull(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    createdAt,
    updatedAt,
  },
  (t) => [index("sessions_user").on(t.userId)],
);

export const accounts = pgTable(
  "accounts",
  {
    id: uuid("id").primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    providerId: text("provider_id").notNull(),
    accountId: text("account_id").notNull(),
    // The rest stay empty. See auth.ts.
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: at("access_token_expires_at"),
    refreshTokenExpiresAt: at("refresh_token_expires_at"),
    scope: text("scope"),
    password: text("password"),
    createdAt,
    updatedAt,
  },
  (t) => [
    unique("accounts_provider_account").on(t.providerId, t.accountId),
    index("accounts_user").on(t.userId),
  ],
);

export const verifications = pgTable(
  "verifications",
  {
    id: uuid("id").primaryKey(),
    identifier: text("identifier").notNull(),
    value: text("value").notNull(),
    expiresAt: at("expires_at").notNull(),
    createdAt,
    updatedAt,
  },
  (t) => [index("verifications_identifier").on(t.identifier)],
);

export const role = pgEnum("role", ["owner", "editor", "viewer"]);

export const households = pgTable(
  "households",
  {
    id: uuid("id").primaryKey(),
    name: text("name").notNull(),
    // Never changes, because the household's records are totalled in it.
    currency: text("currency", { enum: ["CAD", "USD"] }).notNull(),
    // The name of its HomeServer object, which has everything else about the server.
    serverId: text("server_id").notNull().unique(),
    serverLabel: text("server_label").notNull(),
    // Null until an owner wants to invite someone.
    inviteCode: text("invite_code").unique(),
    suggestedRole: role("suggested_role").notNull().default("viewer"),
    createdAt,
  },
  (t) => [
    check("households_name", sql`btrim(${t.name}) <> ''`),
    check("households_currency", sql`${t.currency} IN ('CAD', 'USD')`),
    check("households_suggested_role", sql`${t.suggestedRole} <> 'owner'`),
  ],
);

export const members = pgTable(
  "members",
  {
    householdId: uuid("household_id")
      .notNull()
      .references(() => households.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id),
    role: role("role").notNull(),
    joinedAt: at("joined_at").notNull().defaultNow(),
    // People who left keep their row, so that old records can still name them.
    leftAt: at("left_at"),
  },
  (t) => [
    primaryKey({ columns: [t.householdId, t.userId] }),
    index("members_user").on(t.userId).where(sql`${t.leftAt} IS NULL`),
  ],
);

export const joinRequests = pgTable(
  "join_requests",
  {
    householdId: uuid("household_id")
      .notNull()
      .references(() => households.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    askedAt: at("asked_at").notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.householdId, t.userId] }),
    index("join_requests_user").on(t.userId),
  ],
);
