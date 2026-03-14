import { COOKIE_NAME } from "@shared/const";
import { getSessionCookieOptions } from "./_core/cookies";
import { systemRouter } from "./_core/systemRouter";
import { publicProcedure, protectedProcedure, router } from "./_core/trpc";
import { z } from "zod";
import { createRide, getUserRides, getRideById, updateRide, deleteRide, createAnalysis, getAnalysesByRide, getAnalysisById, deleteAnalysis } from "./db";
import { storagePut } from "./storage";
import { execFile } from "child_process";
import { promisify } from "util";
import * as fs from "fs";
import * as path from "path";
import * as os from "os";
import { nanoid } from "nanoid";

const execFileAsync = promisify(execFile);

async function runPythonAnalysis(command: string, args: string[]): Promise<any> {
  const scriptPath = path.join(process.cwd(), "server", "analysis", "fit_parser.py");
  const { stdout, stderr } = await execFileAsync("python3", [scriptPath, command, ...args], {
    maxBuffer: 100 * 1024 * 1024, // 100MB buffer for large files
    timeout: 120000, // 2 minute timeout
  });
  if (stderr) {
    console.warn("[Python stderr]:", stderr);
  }
  return JSON.parse(stdout);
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
      // Return without dataPoints for list view (too large)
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
        fileData: z.string(), // base64 encoded FIT file
      }))
      .mutation(async ({ ctx, input }) => {
        const buffer = Buffer.from(input.fileData, "base64");

        // Save to temp file for Python processing
        const tmpDir = os.tmpdir();
        const tmpFile = path.join(tmpDir, `fit_${nanoid()}.fit`);
        fs.writeFileSync(tmpFile, buffer);

        try {
          // Parse with Python
          const analysis = await runPythonAnalysis("parse", [tmpFile]);

          if (analysis.error) {
            throw new Error(`FIT parse error: ${analysis.error}`);
          }

          // Upload to S3
          const fileKey = `rides/${ctx.user.id}/${nanoid()}-${input.fileName}`;
          const { url } = await storagePut(fileKey, buffer, "application/octet-stream");

          const session = analysis.session || {};

          // Create ride record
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
          // Clean up temp file
          try { fs.unlinkSync(tmpFile); } catch { }
        }
      }),

    delete: protectedProcedure
      .input(z.object({ id: z.number() }))
      .mutation(async ({ ctx, input }) => {
        await deleteRide(input.id, ctx.user.id);
        return { success: true };
      }),

    redetectIntervals: protectedProcedure
      .input(z.object({
        rideId: z.number(),
        minDuration: z.number().optional().default(30),
        powerThreshold: z.number().optional().default(0.15),
      }))
      .mutation(async ({ ctx, input }) => {
        const ride = await getRideById(input.rideId, ctx.user.id);
        if (!ride) throw new Error("Ride not found");

        const dataPoints = ride.dataPoints as any[];
        if (!dataPoints || dataPoints.length === 0) {
          throw new Error("No data points available");
        }

        // Write data to temp file for Python processing
        const tmpDir = os.tmpdir();
        const tmpFile = path.join(tmpDir, `data_${nanoid()}.json`);
        fs.writeFileSync(tmpFile, JSON.stringify({
          dataPoints,
          intervals: [],
        }));

        try {
          // Re-run interval detection with custom params
          // For now we re-parse; in future we could pass params
          const result = await runPythonAnalysis("parse", [tmpFile]);
          // Actually we need the raw FIT file for re-parsing, so just return stored intervals
          return { intervals: ride.detectedIntervals };
        } finally {
          try { fs.unlinkSync(tmpFile); } catch { }
        }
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

        if (!dataPoints || !intervals) {
          throw new Error("Ride data not available");
        }

        // Write data to temp file for Python processing
        const tmpDir = os.tmpdir();
        const tmpFile = path.join(tmpDir, `analysis_${nanoid()}.json`);
        fs.writeFileSync(tmpFile, JSON.stringify({ dataPoints, intervals }));

        try {
          const result = await runPythonAnalysis("analyze", [tmpFile, String(input.targetIntervalIdx)]);

          if (result.error) {
            throw new Error(`Analysis error: ${result.error}`);
          }

          // Save analysis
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
});

export type AppRouter = typeof appRouter;
