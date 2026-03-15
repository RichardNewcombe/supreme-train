import { eq, desc, and } from "drizzle-orm";
import { drizzle } from "drizzle-orm/mysql2";
import {
  InsertUser, users, rides, analyses, stravaConnections, athleteProfiles,
  type InsertRide, type Ride, type InsertAnalysis, type Analysis,
  type StravaConnection, type InsertStravaConnection,
  type AthleteProfile, type InsertAthleteProfile,
} from "../drizzle/schema";
import { ENV } from './_core/env';

let _db: ReturnType<typeof drizzle> | null = null;

export async function getDb() {
  if (!_db && process.env.DATABASE_URL) {
    try {
      _db = drizzle(process.env.DATABASE_URL);
    } catch (error) {
      console.warn("[Database] Failed to connect:", error);
      _db = null;
    }
  }
  return _db;
}

// ---- User helpers ----

export async function upsertUser(user: InsertUser): Promise<void> {
  if (!user.openId) {
    throw new Error("User openId is required for upsert");
  }
  const db = await getDb();
  if (!db) {
    console.warn("[Database] Cannot upsert user: database not available");
    return;
  }
  try {
    const values: InsertUser = { openId: user.openId };
    const updateSet: Record<string, unknown> = {};
    const textFields = ["name", "email", "loginMethod"] as const;
    type TextField = (typeof textFields)[number];
    const assignNullable = (field: TextField) => {
      const value = user[field];
      if (value === undefined) return;
      const normalized = value ?? null;
      values[field] = normalized;
      updateSet[field] = normalized;
    };
    textFields.forEach(assignNullable);
    if (user.lastSignedIn !== undefined) {
      values.lastSignedIn = user.lastSignedIn;
      updateSet.lastSignedIn = user.lastSignedIn;
    }
    if (user.role !== undefined) {
      values.role = user.role;
      updateSet.role = user.role;
    } else if (user.openId === ENV.ownerOpenId) {
      values.role = 'admin';
      updateSet.role = 'admin';
    }
    if (!values.lastSignedIn) values.lastSignedIn = new Date();
    if (Object.keys(updateSet).length === 0) updateSet.lastSignedIn = new Date();
    await db.insert(users).values(values).onDuplicateKeyUpdate({ set: updateSet });
  } catch (error) {
    console.error("[Database] Failed to upsert user:", error);
    throw error;
  }
}

export async function getUserByOpenId(openId: string) {
  const db = await getDb();
  if (!db) return undefined;
  const result = await db.select().from(users).where(eq(users.openId, openId)).limit(1);
  return result.length > 0 ? result[0] : undefined;
}

// ---- Ride helpers ----

export async function createRide(ride: InsertRide): Promise<number> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const result = await db.insert(rides).values(ride);
  return Number(result[0].insertId);
}

export async function getUserRides(userId: number): Promise<Ride[]> {
  const db = await getDb();
  if (!db) return [];
  return db.select().from(rides).where(eq(rides.userId, userId)).orderBy(desc(rides.rideDate));
}

export async function getRideById(rideId: number, userId: number): Promise<Ride | undefined> {
  const db = await getDb();
  if (!db) return undefined;
  const result = await db.select().from(rides).where(
    and(eq(rides.id, rideId), eq(rides.userId, userId))
  ).limit(1);
  return result.length > 0 ? result[0] : undefined;
}

export async function getRideByExternalId(externalId: string, userId: number): Promise<Ride | undefined> {
  const db = await getDb();
  if (!db) return undefined;
  const result = await db.select().from(rides).where(
    and(eq(rides.externalId, externalId), eq(rides.userId, userId))
  ).limit(1);
  return result.length > 0 ? result[0] : undefined;
}

export async function updateRide(rideId: number, data: Partial<InsertRide>): Promise<void> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  await db.update(rides).set(data).where(eq(rides.id, rideId));
}

export async function deleteRide(rideId: number, userId: number): Promise<void> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  await db.delete(rides).where(and(eq(rides.id, rideId), eq(rides.userId, userId)));
}

// ---- Analysis helpers ----

export async function createAnalysis(analysis: InsertAnalysis): Promise<number> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const result = await db.insert(analyses).values(analysis);
  return Number(result[0].insertId);
}

export async function getAnalysesByRide(rideId: number, userId: number): Promise<Analysis[]> {
  const db = await getDb();
  if (!db) return [];
  return db.select().from(analyses).where(
    and(eq(analyses.rideId, rideId), eq(analyses.userId, userId))
  ).orderBy(desc(analyses.createdAt));
}

export async function getAnalysisById(analysisId: number, userId: number): Promise<Analysis | undefined> {
  const db = await getDb();
  if (!db) return undefined;
  const result = await db.select().from(analyses).where(
    and(eq(analyses.id, analysisId), eq(analyses.userId, userId))
  ).limit(1);
  return result.length > 0 ? result[0] : undefined;
}

export async function deleteAnalysis(analysisId: number, userId: number): Promise<void> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  await db.delete(analyses).where(and(eq(analyses.id, analysisId), eq(analyses.userId, userId)));
}

// ---- Strava Connection helpers ----

export async function getStravaConnection(userId: number): Promise<StravaConnection | undefined> {
  const db = await getDb();
  if (!db) return undefined;
  const result = await db.select().from(stravaConnections).where(eq(stravaConnections.userId, userId)).limit(1);
  return result.length > 0 ? result[0] : undefined;
}

export async function upsertStravaConnection(conn: InsertStravaConnection): Promise<void> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const existing = await getStravaConnection(conn.userId);
  if (existing) {
    await db.update(stravaConnections).set(conn).where(eq(stravaConnections.userId, conn.userId));
  } else {
    await db.insert(stravaConnections).values(conn);
  }
}

export async function updateStravaTokens(userId: number, accessToken: string, refreshToken: string, expiresAt: Date): Promise<void> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  await db.update(stravaConnections).set({
    accessToken,
    refreshToken,
    tokenExpiresAt: expiresAt,
  }).where(eq(stravaConnections.userId, userId));
}

export async function deleteStravaConnection(userId: number): Promise<void> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  await db.delete(stravaConnections).where(eq(stravaConnections.userId, userId));
}

// ---- Athlete Profile helpers ----

export async function getAthleteProfile(userId: number): Promise<AthleteProfile | undefined> {
  const db = await getDb();
  if (!db) return undefined;
  const result = await db.select().from(athleteProfiles).where(eq(athleteProfiles.userId, userId)).limit(1);
  return result.length > 0 ? result[0] : undefined;
}

export async function upsertAthleteProfile(profile: InsertAthleteProfile): Promise<void> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const existing = await getAthleteProfile(profile.userId);
  if (existing) {
    const { userId, ...updateData } = profile;
    await db.update(athleteProfiles).set(updateData).where(eq(athleteProfiles.userId, userId));
  } else {
    await db.insert(athleteProfiles).values(profile);
  }
}

export async function updateAthleteProfile(userId: number, data: Partial<InsertAthleteProfile>): Promise<void> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  await db.update(athleteProfiles).set(data).where(eq(athleteProfiles.userId, userId));
}
