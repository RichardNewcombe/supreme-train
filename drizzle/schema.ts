import { int, mysqlEnum, mysqlTable, text, timestamp, varchar, json, float, bigint } from "drizzle-orm/mysql-core";

export const users = mysqlTable("users", {
  id: int("id").autoincrement().primaryKey(),
  openId: varchar("openId", { length: 64 }).notNull().unique(),
  name: text("name"),
  email: varchar("email", { length: 320 }),
  loginMethod: varchar("loginMethod", { length: 64 }),
  role: mysqlEnum("role", ["user", "admin"]).default("user").notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  lastSignedIn: timestamp("lastSignedIn").defaultNow().notNull(),
});

export type User = typeof users.$inferSelect;
export type InsertUser = typeof users.$inferInsert;

export const rides = mysqlTable("rides", {
  id: int("id").autoincrement().primaryKey(),
  userId: int("userId").notNull(),
  name: varchar("name", { length: 512 }).notNull(),
  source: mysqlEnum("source", ["upload", "zwift_api"]).default("upload").notNull(),
  /** S3 key for the original FIT file */
  fitFileKey: varchar("fitFileKey", { length: 512 }),
  fitFileUrl: text("fitFileUrl"),
  /** Ride metadata */
  rideDate: timestamp("rideDate"),
  durationSeconds: int("durationSeconds"),
  distanceMeters: float("distanceMeters"),
  avgPower: float("avgPower"),
  maxPower: int("maxPower"),
  normalizedPower: float("normalizedPower"),
  avgHeartRate: float("avgHeartRate"),
  maxHeartRate: int("maxHeartRate"),
  avgCadence: float("avgCadence"),
  totalWork: float("totalWork"),
  /** Full parsed data points stored as JSON */
  dataPoints: json("dataPoints"),
  /** Detected intervals stored as JSON */
  detectedIntervals: json("detectedIntervals"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export type Ride = typeof rides.$inferSelect;
export type InsertRide = typeof rides.$inferInsert;

export const analyses = mysqlTable("analyses", {
  id: int("id").autoincrement().primaryKey(),
  rideId: int("rideId").notNull(),
  userId: int("userId").notNull(),
  name: varchar("name", { length: 256 }).notNull(),
  /** The selected interval pattern */
  intervalPattern: json("intervalPattern"),
  /** Segmented interval groups with analysis results */
  segments: json("segments"),
  /** Heart rate drift metrics */
  hrDriftData: json("hrDriftData"),
  /** Recovery metrics */
  recoveryData: json("recoveryData"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export type Analysis = typeof analyses.$inferSelect;
export type InsertAnalysis = typeof analyses.$inferInsert;

export const zwiftConnections = mysqlTable("zwift_connections", {
  id: int("id").autoincrement().primaryKey(),
  userId: int("userId").notNull().unique(),
  zwiftUsername: varchar("zwiftUsername", { length: 320 }).notNull(),
  /** Encrypted password stored securely */
  zwiftPasswordEnc: text("zwiftPasswordEnc").notNull(),
  /** Zwift player ID from profile */
  zwiftPlayerId: bigint("zwiftPlayerId", { mode: "number" }),
  zwiftFirstName: varchar("zwiftFirstName", { length: 128 }),
  zwiftLastName: varchar("zwiftLastName", { length: 128 }),
  /** Token data */
  accessToken: text("accessToken"),
  refreshToken: text("refreshToken"),
  tokenExpiresAt: timestamp("tokenExpiresAt"),
  /** Connection status */
  isConnected: int("isConnected").default(0).notNull(),
  lastSyncAt: timestamp("lastSyncAt"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export type ZwiftConnection = typeof zwiftConnections.$inferSelect;
export type InsertZwiftConnection = typeof zwiftConnections.$inferInsert;
