import { COOKIE_NAME } from "@shared/const";
import { getSessionCookieOptions } from "./_core/cookies";
import { systemRouter } from "./_core/systemRouter";
import { publicProcedure, protectedProcedure, router } from "./_core/trpc";
import { z } from "zod";
import {
  createRide, getUserRides, getRideById, updateRide, deleteRide,
  createAnalysis, getAnalysesByRide, getAnalysisById, deleteAnalysis,
  getZwiftConnection, upsertZwiftConnection, updateZwiftTokens, deleteZwiftConnection,
} from "./db";
import { storagePut } from "./storage";
import { execFile } from "child_process";
import { promisify } from "util";
import * as fs from "fs";
import * as path from "path";
import * as os from "os";
import * as crypto from "crypto";
import { nanoid } from "nanoid";

const execFileAsync = promisify(execFile);

// Use absolute path to system Python to avoid uv-installed Python 3.13 SRE mismatch
const PYTHON_BIN = fs.existsSync("/usr/bin/python3.11") ? "/usr/bin/python3.11" : "/usr/bin/python3";

// Simple encryption for Zwift passwords using JWT_SECRET as key
const ENCRYPTION_KEY = (process.env.JWT_SECRET || "default-key-change-me").padEnd(32, "0").slice(0, 32);

function encrypt(text: string): string {
  const iv = crypto.randomBytes(16);
  const cipher = crypto.createCipheriv("aes-256-cbc", Buffer.from(ENCRYPTION_KEY, "utf-8"), iv);
  let encrypted = cipher.update(text, "utf8", "hex");
  encrypted += cipher.final("hex");
  return iv.toString("hex") + ":" + encrypted;
}

function decrypt(text: string): string {
  const parts = text.split(":");
  const iv = Buffer.from(parts[0], "hex");
  const decipher = crypto.createDecipheriv("aes-256-cbc", Buffer.from(ENCRYPTION_KEY, "utf-8"), iv);
  let decrypted = decipher.update(parts[1], "hex", "utf8");
  decrypted += decipher.final("utf8");
  return decrypted;
}

async function runPythonAnalysis(command: string, args: string[]): Promise<any> {
  const scriptPath = path.join(process.cwd(), "server", "analysis", "fit_parser.py");
  const { stdout, stderr } = await execFileAsync(PYTHON_BIN, [scriptPath, command, ...args], {
    maxBuffer: 100 * 1024 * 1024,
    timeout: 120000,
  });
  if (stderr) console.warn("[Python stderr]:", stderr);
  return JSON.parse(stdout);
}

async function runZwiftApi(command: string, args: string[]): Promise<any> {
  const scriptPath = path.join(process.cwd(), "server", "analysis", "zwift_api.py");
  const { stdout, stderr } = await execFileAsync(PYTHON_BIN, [scriptPath, command, ...args], {
    maxBuffer: 10 * 1024 * 1024,
    timeout: 60000,
  });
  if (stderr) console.warn("[Zwift API stderr]:", stderr);
  return JSON.parse(stdout);
}

async function getValidAccessToken(userId: number): Promise<{ accessToken: string; playerId: number }> {
  const conn = await getZwiftConnection(userId);
  if (!conn || !conn.isConnected) {
    throw new Error("Zwift account not connected. Please connect your Zwift account first.");
  }

  // Check if token is still valid (with 5 min buffer)
  const now = new Date();
  if (conn.accessToken && conn.tokenExpiresAt && new Date(conn.tokenExpiresAt.getTime() - 5 * 60 * 1000) > now) {
    return { accessToken: conn.accessToken, playerId: conn.zwiftPlayerId! };
  }

  // Try to refresh the token
  if (conn.refreshToken) {
    const refreshResult = await runZwiftApi("refresh", [conn.refreshToken]);
    if (refreshResult.success) {
      const expiresAt = new Date(Date.now() + (refreshResult.expiresIn || 3600) * 1000);
      await updateZwiftTokens(userId, refreshResult.accessToken, refreshResult.refreshToken, expiresAt);
      return { accessToken: refreshResult.accessToken, playerId: conn.zwiftPlayerId! };
    }
  }

  // Re-authenticate with stored credentials
  const password = decrypt(conn.zwiftPasswordEnc);
  const authResult = await runZwiftApi("auth", [conn.zwiftUsername, password]);
  if (!authResult.success) {
    throw new Error(`Zwift re-authentication failed: ${authResult.error}`);
  }

  const expiresAt = new Date(Date.now() + (authResult.expiresIn || 3600) * 1000);
  await updateZwiftTokens(userId, authResult.accessToken, authResult.refreshToken, expiresAt);
  return { accessToken: authResult.accessToken, playerId: conn.zwiftPlayerId! };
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
      const rides = await getUserRides(ctx.user.id);
      return rides.map(r => ({
        ...r,
        dataPoints: undefined,
        detectedIntervals: undefined,
      }));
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
        const buffer = Buffer.from(input.fileData, "base64");
        const tmpDir = os.tmpdir();
        const tmpFile = path.join(tmpDir, `fit_${nanoid()}.fit`);
        fs.writeFileSync(tmpFile, buffer);

        try {
          const analysis = await runPythonAnalysis("parse", [tmpFile]);
          if (analysis.error) throw new Error(`FIT parse error: ${analysis.error}`);

          const fileKey = `rides/${ctx.user.id}/${nanoid()}-${input.fileName}`;
          const { url } = await storagePut(fileKey, buffer, "application/octet-stream");
          const session = analysis.session || {};

          const rideId = await createRide({
            userId: ctx.user.id,
            name: input.fileName.replace(/\.fit$/i, ""),
            source: "upload",
            fitFileKey: fileKey,
            fitFileUrl: url,
            rideDate: session.startTime ? new Date(session.startTime) : new Date(),
            durationSeconds: session.durationSeconds || null,
            distanceMeters: session.distanceMeters || null,
            avgPower: session.avgPower || null,
            maxPower: session.maxPower || null,
            normalizedPower: session.normalizedPower || null,
            avgHeartRate: session.avgHeartRate || null,
            maxHeartRate: session.maxHeartRate || null,
            avgCadence: session.avgCadence || null,
            totalWork: session.totalWork || null,
            dataPoints: analysis.dataPoints,
            detectedIntervals: analysis.intervals,
          });

          return { rideId, intervalCount: analysis.intervals?.length || 0 };
        } finally {
          try { fs.unlinkSync(tmpFile); } catch { }
        }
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

        const dataPoints = ride.dataPoints as any[];
        const intervals = ride.detectedIntervals as any[];
        if (!dataPoints || !intervals) throw new Error("Ride data not available");

        const tmpDir = os.tmpdir();
        const tmpFile = path.join(tmpDir, `analysis_${nanoid()}.json`);
        fs.writeFileSync(tmpFile, JSON.stringify({ dataPoints, intervals }));

        try {
          const result = await runPythonAnalysis("analyze", [tmpFile, String(input.targetIntervalIdx)]);
          if (result.error) throw new Error(`Analysis error: ${result.error}`);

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
        } finally {
          try { fs.unlinkSync(tmpFile); } catch { }
        }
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

  zwift: router({
    /** Get current Zwift connection status */
    status: protectedProcedure.query(async ({ ctx }) => {
      const conn = await getZwiftConnection(ctx.user.id);
      if (!conn) {
        return { connected: false, username: null, playerName: null, playerId: null, lastSync: null };
      }
      return {
        connected: !!conn.isConnected,
        username: conn.zwiftUsername,
        playerName: conn.zwiftFirstName && conn.zwiftLastName
          ? `${conn.zwiftFirstName} ${conn.zwiftLastName}`
          : conn.zwiftUsername,
        playerId: conn.zwiftPlayerId,
        lastSync: conn.lastSyncAt,
      };
    }),

    /** Connect Zwift account with username/password */
    connect: protectedProcedure
      .input(z.object({
        username: z.string().min(1),
        password: z.string().min(1),
      }))
      .mutation(async ({ ctx, input }) => {
        // Authenticate with Zwift
        const authResult = await runZwiftApi("auth", [input.username, input.password]);
        if (!authResult.success) {
          return { success: false, error: authResult.error };
        }

        // Get profile to get player ID
        const profileResult = await runZwiftApi("profile", [authResult.accessToken]);
        if (!profileResult.success) {
          return { success: false, error: `Authentication succeeded but profile fetch failed: ${profileResult.error}` };
        }

        const profile = profileResult.profile;
        const expiresAt = new Date(Date.now() + (authResult.expiresIn || 3600) * 1000);

        // Store connection
        await upsertZwiftConnection({
          userId: ctx.user.id,
          zwiftUsername: input.username,
          zwiftPasswordEnc: encrypt(input.password),
          zwiftPlayerId: profile.id,
          zwiftFirstName: profile.firstName || null,
          zwiftLastName: profile.lastName || null,
          accessToken: authResult.accessToken,
          refreshToken: authResult.refreshToken,
          tokenExpiresAt: expiresAt,
          isConnected: 1,
          lastSyncAt: new Date(),
        });

        return {
          success: true,
          playerName: `${profile.firstName} ${profile.lastName}`.trim(),
          playerId: profile.id,
        };
      }),

    /** Disconnect Zwift account */
    disconnect: protectedProcedure.mutation(async ({ ctx }) => {
      await deleteZwiftConnection(ctx.user.id);
      return { success: true };
    }),

    /** List activities from Zwift */
    activities: protectedProcedure
      .input(z.object({
        start: z.number().optional().default(0),
        limit: z.number().optional().default(30),
      }))
      .query(async ({ ctx, input }) => {
        const { accessToken, playerId } = await getValidAccessToken(ctx.user.id);
        const result = await runZwiftApi("activities", [
          accessToken,
          String(playerId),
          String(input.start),
          String(input.limit),
        ]);

        if (!result.success) {
          throw new Error(result.error);
        }

        return result.activities;
      }),

    /** Import a specific activity from Zwift */
    importActivity: protectedProcedure
      .input(z.object({
        activityId: z.number(),
        activityName: z.string().optional(),
      }))
      .mutation(async ({ ctx, input }) => {
        const { accessToken, playerId } = await getValidAccessToken(ctx.user.id);

        // Download FIT file
        const tmpDir = os.tmpdir();
        const tmpFile = path.join(tmpDir, `zwift_${nanoid()}.fit`);

        const downloadResult = await runZwiftApi("download", [
          accessToken,
          String(playerId),
          String(input.activityId),
          tmpFile,
        ]);

        if (!downloadResult.success) {
          throw new Error(`Failed to download activity: ${downloadResult.error}`);
        }

        try {
          // Parse the FIT file
          const analysis = await runPythonAnalysis("parse", [tmpFile]);
          if (analysis.error) throw new Error(`FIT parse error: ${analysis.error}`);

          // Upload to S3
          const buffer = fs.readFileSync(tmpFile);
          const fileKey = `rides/${ctx.user.id}/zwift-${input.activityId}-${nanoid()}.fit`;
          const { url } = await storagePut(fileKey, buffer, "application/octet-stream");
          const session = analysis.session || {};

          const rideId = await createRide({
            userId: ctx.user.id,
            name: input.activityName || `Zwift Ride ${input.activityId}`,
            source: "zwift_api",
            fitFileKey: fileKey,
            fitFileUrl: url,
            rideDate: session.startTime ? new Date(session.startTime) : new Date(),
            durationSeconds: session.durationSeconds || null,
            distanceMeters: session.distanceMeters || null,
            avgPower: session.avgPower || null,
            maxPower: session.maxPower || null,
            normalizedPower: session.normalizedPower || null,
            avgHeartRate: session.avgHeartRate || null,
            maxHeartRate: session.maxHeartRate || null,
            avgCadence: session.avgCadence || null,
            totalWork: session.totalWork || null,
            dataPoints: analysis.dataPoints,
            detectedIntervals: analysis.intervals,
          });

          // Update last sync time
          const conn = await getZwiftConnection(ctx.user.id);
          if (conn) {
            await upsertZwiftConnection({ ...conn, lastSyncAt: new Date() });
          }

          return { rideId, intervalCount: analysis.intervals?.length || 0 };
        } finally {
          try { fs.unlinkSync(tmpFile); } catch { }
        }
      }),
  }),
});

export type AppRouter = typeof appRouter;
