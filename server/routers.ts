import { COOKIE_NAME } from "@shared/const";
import { getSessionCookieOptions } from "./_core/cookies";
import { systemRouter } from "./_core/systemRouter";
import { publicProcedure, protectedProcedure, router } from "./_core/trpc";
import { z } from "zod";
import {
  createRide, getUserRides, getRideById, getRideByExternalId, updateRide, deleteRide,
  createAnalysis, getAnalysesByRide, getAnalysisById, deleteAnalysis,
  getStravaConnection, upsertStravaConnection, updateStravaTokens, deleteStravaConnection,
  getAthleteProfile, upsertAthleteProfile,
} from "./db";
import { storagePut } from "./storage";
import * as fs from "fs";
import * as path from "path";
import * as os from "os";
import { nanoid } from "nanoid";
import axios from "axios";
import { detectIntervals, analyzeIntervalSet, DETECTION_PRESETS } from "./analysis/engine";
import type { DataPoint, Interval, DetectionParams } from "./analysis/engine";
import { estimateCalories, estimateIntervalCalories, estimateRideCalories } from "./analysis/calories";

// Strava OAuth configuration
const STRAVA_CLIENT_ID = process.env.STRAVA_CLIENT_ID || "";
const STRAVA_CLIENT_SECRET = process.env.STRAVA_CLIENT_SECRET || "";
const STRAVA_AUTH_URL = "https://www.strava.com/oauth/authorize";
const STRAVA_TOKEN_URL = "https://www.strava.com/oauth/token";
const STRAVA_API_BASE = "https://www.strava.com/api/v3";

/** Get a valid Strava access token, refreshing if needed */
async function getValidStravaToken(userId: number): Promise<string> {
  const conn = await getStravaConnection(userId);
  if (!conn || !conn.isConnected) {
    throw new Error("Strava account not connected. Please connect your Strava account first.");
  }

  // Check if token is still valid (with 5 min buffer)
  const now = new Date();
  const expiresAt = new Date(conn.tokenExpiresAt);
  if (expiresAt.getTime() - 5 * 60 * 1000 > now.getTime()) {
    return conn.accessToken;
  }

  // Refresh the token
  try {
    const response = await axios.post(STRAVA_TOKEN_URL, {
      client_id: STRAVA_CLIENT_ID,
      client_secret: STRAVA_CLIENT_SECRET,
      grant_type: "refresh_token",
      refresh_token: conn.refreshToken,
    });

    const { access_token, refresh_token, expires_at } = response.data;
    const newExpiresAt = new Date(expires_at * 1000);
    await updateStravaTokens(userId, access_token, refresh_token, newExpiresAt);
    return access_token;
  } catch (error: any) {
    throw new Error(`Failed to refresh Strava token: ${error.message}`);
  }
}

export const appRouter = router({
  system: systemRouter,
  auth: router({
    me: publicProcedure.query(opts => opts.ctx.user),
    logout: publicProcedure.mutation(({ ctx }) => {
      const cookieOptions = getSessionCookieOptions(ctx.req);
      ctx.res.clearCookie(COOKIE_NAME, { ...cookieOptions, maxAge: -1 });
      return { success: true } as const;
    }),
  }),

  rides: router({
    list: protectedProcedure.query(async ({ ctx }) => {
      const allRides = await getUserRides(ctx.user.id);
      return allRides.map(r => {
        const intervals = r.detectedIntervals as any[] | null;
        const workIntervals = Array.isArray(intervals)
          ? intervals.filter((iv: any) => iv.type === "work")
          : [];
        const restIntervals = Array.isArray(intervals)
          ? intervals.filter((iv: any) => iv.type === "rest")
          : [];
        return {
          ...r,
          dataPoints: undefined,
          detectedIntervals: undefined,
          intervalCount: Array.isArray(intervals) ? intervals.length : 0,
          workIntervalCount: workIntervals.length,
          restIntervalCount: restIntervals.length,
        };
      });
    }),

    get: protectedProcedure
      .input(z.object({ id: z.number() }))
      .query(async ({ ctx, input }) => {
        const ride = await getRideById(input.id, ctx.user.id);
        if (!ride) throw new Error("Ride not found");
        return ride;
      }),

    upload: protectedProcedure
      .input(z.object({
        fileName: z.string(),
        fileData: z.string(),
      }))
      .mutation(async ({ ctx, input }) => {
        // For FIT file upload, we still need the Python parser for the binary FIT format
        // But interval detection now uses TypeScript
        const buffer = Buffer.from(input.fileData, "base64");
        const fileKey = `rides/${ctx.user.id}/${nanoid()}-${input.fileName}`;
        const { url } = await storagePut(fileKey, buffer, "application/octet-stream");

        // For now, FIT upload stores raw file and we parse on the client side
        // TODO: Add a JS-based FIT parser (e.g., fit-file-parser npm package)
        // For now, create a ride with basic metadata from the filename
        const rideId = await createRide({
          userId: ctx.user.id,
          name: input.fileName.replace(/\.fit$/i, ""),
          source: "upload",
          fitFileKey: fileKey,
          fitFileUrl: url,
          rideDate: new Date(),
          durationSeconds: null,
          distanceMeters: null,
          avgPower: null,
          maxPower: null,
          normalizedPower: null,
          avgHeartRate: null,
          maxHeartRate: null,
          avgCadence: null,
          totalWork: null,
          dataPoints: [],
          detectedIntervals: [],
        });

        return { rideId, intervalCount: 0 };
      }),

    /** Re-detect intervals using the TypeScript engine with configurable parameters */
    redetectIntervals: protectedProcedure
      .input(z.object({
        id: z.number(),
        preset: z.enum(["short", "standard", "long", "custom"]).optional(),
        minIntervalDuration: z.number().min(5).max(600).optional(),
        minZoneGap: z.number().min(10).max(200).optional(),
        smoothingWindow: z.number().min(3).max(120).optional(),
      }))
      .mutation(async ({ ctx, input }) => {
        const ride = await getRideById(input.id, ctx.user.id);
        if (!ride) throw new Error("Ride not found");

        const dataPoints = ride.dataPoints as DataPoint[];
        if (!dataPoints || dataPoints.length === 0) {
          throw new Error("No data points available for this ride");
        }

        let params: DetectionParams | undefined;
        if (input.preset && input.preset !== "custom" && DETECTION_PRESETS[input.preset]) {
          const { label, description, ...presetParams } = DETECTION_PRESETS[input.preset];
          params = presetParams;
        } else if (input.preset === "custom") {
          params = {
            minIntervalDuration: input.minIntervalDuration,
            minZoneGap: input.minZoneGap,
            smoothingWindow: input.smoothingWindow,
          };
        }

        const intervals = detectIntervals(dataPoints, params);
        await updateRide(input.id, { detectedIntervals: intervals });

        return { success: true, intervalCount: intervals.length };
      }),

    /** Get available detection presets */
    detectionPresets: protectedProcedure.query(() => {
      return DETECTION_PRESETS;
    }),

    delete: protectedProcedure
      .input(z.object({ id: z.number() }))
      .mutation(async ({ ctx, input }) => {
        await deleteRide(input.id, ctx.user.id);
        return { success: true };
      }),
  }),

  analysis: router({
    analyzeInterval: protectedProcedure
      .input(z.object({
        rideId: z.number(),
        targetIntervalIdx: z.number(),
      }))
      .mutation(async ({ ctx, input }) => {
        const ride = await getRideById(input.rideId, ctx.user.id);
        if (!ride) throw new Error("Ride not found");

        const dataPoints = ride.dataPoints as DataPoint[];
        const intervals = ride.detectedIntervals as Interval[];
        if (!dataPoints || !intervals) throw new Error("Ride data not available");

        // Use TypeScript analysis engine directly - no Python subprocess needed
        const result = analyzeIntervalSet(dataPoints, intervals, input.targetIntervalIdx);

        const targetInterval = intervals[input.targetIntervalIdx];
        const analysisId = await createAnalysis({
          rideId: input.rideId,
          userId: ctx.user.id,
          name: `Interval ${input.targetIntervalIdx + 1} Analysis (${targetInterval?.avgPower || 0}W × ${Math.round((targetInterval?.duration || 0) / 60)}min)`,
          intervalPattern: {
            targetIndex: input.targetIntervalIdx,
            avgPower: targetInterval?.avgPower,
            duration: targetInterval?.duration,
            type: targetInterval?.type,
          },
          segments: result.overlayData,
          hrDriftData: result.hrDrift,
          recoveryData: result.recovery,
        });

        return { analysisId, ...result };
      }),

    list: protectedProcedure
      .input(z.object({ rideId: z.number() }))
      .query(async ({ ctx, input }) => {
        return getAnalysesByRide(input.rideId, ctx.user.id);
      }),

    get: protectedProcedure
      .input(z.object({ id: z.number() }))
      .query(async ({ ctx, input }) => {
        const analysis = await getAnalysisById(input.id, ctx.user.id);
        if (!analysis) throw new Error("Analysis not found");
        return analysis;
      }),

    delete: protectedProcedure
      .input(z.object({ id: z.number() }))
      .mutation(async ({ ctx, input }) => {
        await deleteAnalysis(input.id, ctx.user.id);
        return { success: true };
      }),
  }),

  profile: router({
    /** Get athlete profile */
    get: protectedProcedure.query(async ({ ctx }) => {
      const profile = await getAthleteProfile(ctx.user.id);
      return profile || null;
    }),

    /** Update athlete profile */
    update: protectedProcedure
      .input(z.object({
        weightKg: z.number().min(20).max(300).optional().nullable(),
        age: z.number().min(10).max(120).optional().nullable(),
        gender: z.enum(["male", "female"]).optional().nullable(),
        maxHr: z.number().min(100).max(250).optional().nullable(),
        restingHr: z.number().min(30).max(120).optional().nullable(),
        ftp: z.number().min(50).max(600).optional().nullable(),
      }))
      .mutation(async ({ ctx, input }) => {
        await upsertAthleteProfile({
          userId: ctx.user.id,
          weightKg: input.weightKg ?? undefined,
          age: input.age ?? undefined,
          gender: input.gender ?? undefined,
          maxHr: input.maxHr ?? undefined,
          restingHr: input.restingHr ?? undefined,
          ftp: input.ftp ?? undefined,
          weightSource: input.weightKg !== undefined ? "manual" : undefined,
          ageSource: input.age !== undefined ? "manual" : undefined,
        });
        return { success: true };
      }),
  }),

  calories: router({
    /** Estimate calories for a ride */
    estimateForRide: protectedProcedure
      .input(z.object({ rideId: z.number() }))
      .query(async ({ ctx, input }) => {
        const ride = await getRideById(input.rideId, ctx.user.id);
        if (!ride) throw new Error("Ride not found");

        const profile = await getAthleteProfile(ctx.user.id);
        const rideCalories = estimateRideCalories(
          {
            durationSeconds: ride.durationSeconds,
            avgPower: ride.avgPower,
            avgHeartRate: ride.avgHeartRate,
            totalWork: ride.totalWork,
          },
          {
            weightKg: profile?.weightKg,
            age: profile?.age,
            gender: profile?.gender,
          }
        );

        // Also estimate per-interval if intervals exist
        const intervals = ride.detectedIntervals as any[];
        let intervalCalories: any[] = [];
        if (intervals && intervals.length > 0) {
          intervalCalories = estimateIntervalCalories(
            intervals.map((iv: any) => ({
              duration: iv.duration,
              avgPower: iv.avgPower,
              avgHeartRate: iv.avgHeartRate,
              type: iv.type,
            })),
            {
              weightKg: profile?.weightKg,
              age: profile?.age,
              gender: profile?.gender,
              maxHr: profile?.maxHr,
            }
          );
        }

        return {
          ride: rideCalories,
          intervals: intervalCalories,
          hasProfile: !!profile,
          profileWeight: profile?.weightKg || null,
        };
      }),
  }),

  strava: router({
    /** Get Strava connection status */
    status: protectedProcedure.query(async ({ ctx }) => {
      const conn = await getStravaConnection(ctx.user.id);
      if (!conn) {
        return { connected: false, athleteName: null, athleteId: null, profileUrl: null, lastSync: null };
      }
      return {
        connected: !!conn.isConnected,
        athleteName: conn.athleteName,
        athleteId: conn.stravaAthleteId,
        profileUrl: conn.athleteProfileUrl,
        lastSync: conn.lastSyncAt,
      };
    }),

    /** Get the Strava OAuth authorization URL */
    getAuthUrl: protectedProcedure
      .input(z.object({ origin: z.string() }))
      .query(({ input }) => {
        const redirectUri = `${input.origin}/api/strava/callback`;
        const params = new URLSearchParams({
          client_id: STRAVA_CLIENT_ID,
          redirect_uri: redirectUri,
          response_type: "code",
          approval_prompt: "auto",
          scope: "activity:read_all",
        });
        return { url: `${STRAVA_AUTH_URL}?${params.toString()}` };
      }),

    /** Exchange Strava OAuth code for tokens */
    exchangeCode: protectedProcedure
      .input(z.object({
        code: z.string(),
      }))
      .mutation(async ({ ctx, input }) => {
        try {
          const response = await axios.post(STRAVA_TOKEN_URL, {
            client_id: STRAVA_CLIENT_ID,
            client_secret: STRAVA_CLIENT_SECRET,
            code: input.code,
            grant_type: "authorization_code",
          });

          const { access_token, refresh_token, expires_at, athlete } = response.data;
          const expiresAtDate = new Date(expires_at * 1000);

          await upsertStravaConnection({
            userId: ctx.user.id,
            stravaAthleteId: athlete.id,
            athleteName: `${athlete.firstname || ""} ${athlete.lastname || ""}`.trim() || athlete.username || "Athlete",
            athleteProfileUrl: athlete.profile || null,
            accessToken: access_token,
            refreshToken: refresh_token,
            tokenExpiresAt: expiresAtDate,
            isConnected: 1,
            lastSyncAt: new Date(),
          });

          return {
            success: true,
            athleteName: `${athlete.firstname || ""} ${athlete.lastname || ""}`.trim(),
            athleteId: athlete.id,
          };
        } catch (error: any) {
          const msg = error.response?.data?.message || error.message;
          return { success: false, error: `Strava authentication failed: ${msg}` };
        }
      }),

    /** Disconnect Strava account */
    disconnect: protectedProcedure.mutation(async ({ ctx }) => {
      try {
        const conn = await getStravaConnection(ctx.user.id);
        if (conn?.accessToken) {
          await axios.post("https://www.strava.com/oauth/deauthorize", null, {
            headers: { Authorization: `Bearer ${conn.accessToken}` },
          });
        }
      } catch { /* ignore deauth errors */ }

      await deleteStravaConnection(ctx.user.id);
      return { success: true };
    }),

    /** List activities from Strava */
    activities: protectedProcedure
      .input(z.object({
        page: z.number().optional().default(1),
        perPage: z.number().optional().default(30),
      }))
      .query(async ({ ctx, input }) => {
        const accessToken = await getValidStravaToken(ctx.user.id);

        const response = await axios.get(`${STRAVA_API_BASE}/athlete/activities`, {
          headers: { Authorization: `Bearer ${accessToken}` },
          params: {
            page: input.page,
            per_page: input.perPage,
          },
        });

        return response.data.map((activity: any) => ({
          id: activity.id,
          name: activity.name,
          type: activity.type,
          sportType: activity.sport_type,
          startDate: activity.start_date_local,
          distance: activity.distance,
          movingTime: activity.moving_time,
          elapsedTime: activity.elapsed_time,
          totalElevationGain: activity.total_elevation_gain,
          averageWatts: activity.average_watts,
          maxWatts: activity.max_watts,
          weightedAverageWatts: activity.weighted_average_watts,
          hasHeartrate: activity.has_heartrate,
          averageHeartrate: activity.average_heartrate,
          maxHeartrate: activity.max_heartrate,
          averageCadence: activity.average_cadence,
          deviceWatts: activity.device_watts,
          kilojoules: activity.kilojoules,
        }));
      }),

    /** Import a Strava activity by fetching its streams */
    importActivity: protectedProcedure
      .input(z.object({
        activityId: z.number(),
        activityName: z.string().optional(),
      }))
      .mutation(async ({ ctx, input }) => {
        // Check if already imported
        const existing = await getRideByExternalId(String(input.activityId), ctx.user.id);
        if (existing) {
          return { rideId: existing.id, intervalCount: (existing.detectedIntervals as any[])?.length || 0, alreadyImported: true };
        }

        const accessToken = await getValidStravaToken(ctx.user.id);

        // Fetch activity details
        const activityResponse = await axios.get(`${STRAVA_API_BASE}/activities/${input.activityId}`, {
          headers: { Authorization: `Bearer ${accessToken}` },
        });
        const activity = activityResponse.data;

        // Fetch streams (time, watts, heartrate, cadence, distance, altitude)
        let streams: Record<string, number[]> = {};
        try {
          const streamsResponse = await axios.get(`${STRAVA_API_BASE}/activities/${input.activityId}/streams`, {
            headers: { Authorization: `Bearer ${accessToken}` },
            params: {
              keys: "time,watts,heartrate,cadence,distance,altitude",
              key_by_type: "true",
            },
          });
          const raw = streamsResponse.data;
          if (Array.isArray(raw)) {
            for (const stream of raw) {
              if (stream.type && Array.isArray(stream.data)) {
                streams[stream.type] = stream.data;
              }
            }
          } else if (raw && typeof raw === "object") {
            for (const [key, value] of Object.entries(raw)) {
              if (value && typeof value === "object" && Array.isArray((value as any).data)) {
                streams[key] = (value as any).data;
              } else if (Array.isArray(value)) {
                streams[key] = value as number[];
              }
            }
          }
          console.log(`[Strava] Fetched streams: ${Object.keys(streams).join(", ")} (${streams.time?.length || 0} points)`);
        } catch (error: any) {
          console.warn("[Strava] Failed to fetch streams:", error.message);
        }

        // Convert Strava streams to our data points format
        const timeData: number[] = streams.time || [];
        const powerData: number[] = streams.watts || [];
        const hrData: number[] = streams.heartrate || [];
        const cadenceData: number[] = streams.cadence || [];
        const distanceData: number[] = streams.distance || [];
        const altitudeData: number[] = streams.altitude || [];

        if (timeData.length === 0) {
          throw new Error("No time stream data available for this activity. The activity may not have detailed recording data.");
        }

        const dataPoints: DataPoint[] = timeData.map((t: number, i: number) => ({
          timestamp: t,
          power: powerData[i] ?? undefined,
          heartRate: hrData[i] ?? undefined,
          cadence: cadenceData[i] ?? undefined,
          distance: distanceData[i] ?? undefined,
          altitude: altitudeData[i] ?? undefined,
        }));

        // Run interval detection using TypeScript engine directly
        let intervals: Interval[] = [];
        if (dataPoints.length > 0 && powerData.length > 0) {
          try {
            intervals = detectIntervals(dataPoints);
          } catch (e: any) {
            console.warn("[Strava] Interval detection failed:", e.message);
          }
        }

        const rideId = await createRide({
          userId: ctx.user.id,
          name: input.activityName || activity.name || `Strava Activity ${input.activityId}`,
          source: "strava",
          externalId: String(input.activityId),
          rideDate: activity.start_date ? new Date(activity.start_date) : new Date(),
          durationSeconds: activity.elapsed_time || null,
          distanceMeters: activity.distance || null,
          avgPower: activity.average_watts || null,
          maxPower: activity.max_watts || null,
          normalizedPower: activity.weighted_average_watts || null,
          avgHeartRate: activity.average_heartrate || null,
          maxHeartRate: activity.max_heartrate || null,
          avgCadence: activity.average_cadence || null,
          totalWork: activity.kilojoules ? activity.kilojoules * 1000 : null,
          dataPoints,
          detectedIntervals: intervals,
        });

        return { rideId, intervalCount: intervals.length, alreadyImported: false };
      }),
  }),
});

export type AppRouter = typeof appRouter;
