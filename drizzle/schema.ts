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
  source: mysqlEnum("source", ["upload", "strava"]).default("upload").notNull(),
  /** External activity ID (e.g. Strava activity ID) */
  externalId: varchar("externalId", { length: 128 }),
  /** S3 key for the original FIT file (if uploaded) */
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

export const stravaConnections = mysqlTable("strava_connections", {
  id: int("id").autoincrement().primaryKey(),
  userId: int("userId").notNull().unique(),
  /** Strava athlete ID */
  stravaAthleteId: bigint("stravaAthleteId", { mode: "number" }).notNull(),
  /** Athlete display name */
  athleteName: varchar("athleteName", { length: 256 }),
  athleteProfileUrl: text("athleteProfileUrl"),
  /** OAuth tokens */
  accessToken: text("accessToken").notNull(),
  refreshToken: text("refreshToken").notNull(),
  tokenExpiresAt: timestamp("tokenExpiresAt").notNull(),
  /** Connection status */
  isConnected: int("isConnected").default(1).notNull(),
  lastSyncAt: timestamp("lastSyncAt"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export type StravaConnection = typeof stravaConnections.$inferSelect;
export type InsertStravaConnection = typeof stravaConnections.$inferInsert;

export const athleteProfiles = mysqlTable("athlete_profiles", {
  id: int("id").autoincrement().primaryKey(),
  userId: int("userId").notNull().unique(),
  /** Weight in kilograms */
  weightKg: float("weightKg"),
  /** Age in years */
  age: int("age"),
  /** Whether weight was manually set (vs pulled from Strava) */
  weightSource: mysqlEnum("weightSource", ["strava", "manual"]).default("strava"),
  /** Whether age was manually set */
  ageSource: mysqlEnum("ageSource", ["strava", "manual"]).default("manual"),
  /** Gender for HR-based calorie formula (optional) */
  gender: mysqlEnum("gender", ["male", "female"]),
  /** Max heart rate (for calorie formula refinement) */
  maxHr: int("maxHr"),
  /** Resting heart rate (for calorie formula refinement) */
  restingHr: int("restingHr"),
  /** FTP - Functional Threshold Power in watts */
  ftp: int("ftp"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export type AthleteProfile = typeof athleteProfiles.$inferSelect;
export type InsertAthleteProfile = typeof athleteProfiles.$inferInsert;
