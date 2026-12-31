import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  customType,
  foreignKey,
  index,
  integer,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";

// Nothing financial belongs in this database: no account, category or payee names, and no amounts.

// Drizzle has no column type for bytes.
const bytes = customType<{ data: Uint8Array; driverData: Uint8Array }>({
  dataType: () => "bytea",
  // The database's client gives a Buffer, which isn't equal to a Uint8Array with the same bytes.
  fromDriver: (value) => new Uint8Array(value),
});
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
  // Better Auth needs the column, but a trigger keeps it empty: migrations/0003_erase_pictures.sql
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
    // Not used any more. It goes once no Worker that's online reads it.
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

// The rest is about people's devices, which identity.proto in the contract describes.

export const identities = pgTable(
  "identities",
  {
    id: bytes("id").primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    // From 0. The highest is the newest: the last one that was started, or that a device said is still the person's.
    number: integer("number").notNull(),
    // When it got its number.
    newestSince: at("newest_since").notNull().defaultNow(),
    // Whether a device said so.
    wasKept: boolean("was_kept").notNull().default(false),
  },
  (t) => [unique("identities_user_number").on(t.userId, t.number)],
);

const identityId = bytes("identity_id")
  .notNull()
  .references(() => identities.id, { onDelete: "cascade" });

export const statements = pgTable(
  "statements",
  {
    identityId,
    // From 0.
    number: integer("number").notNull(),
    statement: bytes("statement").notNull(),
    signature: bytes("signature").notNull(),
  },
  (t) => [primaryKey({ columns: [t.identityId, t.number] })],
);

export const deviceKind = pgEnum("device_kind", ["computer", "phone"]);

export const devices = pgTable(
  "devices",
  {
    identityId,
    publicKey: bytes("public_key").notNull(),
    name: text("name").notNull(),
    originalName: text("original_name").notNull(),
    kind: deviceKind("kind").notNull(),
    addedAt: at("added_at").notNull().defaultNow(),
    // To within an hour.
    lastUsedAt: at("last_used_at").notNull().defaultNow(),
    // Removed ones keep their row, because their keys can't be added again.
    removedAt: at("removed_at"),
  },
  (t) => [primaryKey({ columns: [t.identityId, t.publicKey] })],
);

// The sessions that showed which device they're on.
export const deviceSessions = pgTable(
  "device_sessions",
  {
    sessionId: uuid("session_id")
      .primaryKey()
      .references(() => sessions.id, { onDelete: "cascade" }),
    identityId: bytes("identity_id").notNull(),
    publicKey: bytes("public_key").notNull(),
  },
  (t) => [
    foreignKey({
      name: "device_sessions_device",
      columns: [t.identityId, t.publicKey],
      foreignColumns: [devices.identityId, devices.publicKey],
    }).onDelete("cascade"),
    index("device_sessions_of_device").on(t.identityId, t.publicKey),
  ],
);

// New devices that wait for one that's on the list. DeviceService in the contract describes the steps.
export const deviceApprovals = pgTable(
  "device_approvals",
  {
    id: uuid("id").primaryKey(),
    sessionId: uuid("session_id")
      .notNull()
      .unique()
      .references(() => sessions.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    publicKey: bytes("public_key").notNull(),
    name: text("name").notNull(),
    kind: deviceKind("kind").notNull(),
    cpace: bytes("cpace").notNull(),
    askedAt: at("asked_at").notNull().defaultNow(),
    // All three are null until a device answers.
    answer: bytes("answer"),
    identityId: bytes("identity_id").references(() => identities.id, { onDelete: "cascade" }),
    answerConfirmation: bytes("answer_confirmation"),
    confirmation: bytes("confirmation"),
  },
  (t) => [index("device_approvals_user").on(t.userId)],
);

// Each lets one person ask to join.
export const invites = pgTable(
  "invites",
  {
    key: bytes("key").primaryKey(),
    householdId: uuid("household_id")
      .notNull()
      .references(() => households.id, { onDelete: "cascade" }),
    expiresAt: at("expires_at").notNull(),
  },
  (t) => [index("invites_household").on(t.householdId)],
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
    // These three are only null in requests from before invites had keys, which can't be admitted.
    inviteKey: bytes("invite_key")
      .unique()
      .references(() => invites.key, { onDelete: "cascade" }),
    signature: bytes("signature"),
    identityId: bytes("identity_id").references(() => identities.id, { onDelete: "cascade" }),
  },
  (t) => [
    primaryKey({ columns: [t.householdId, t.userId] }),
    index("join_requests_user").on(t.userId),
  ],
);
