import type { Express, Request, Response } from "express";
import { COOKIE_NAME } from "@shared/const";
import axios from "axios";
import { sdk } from "./_core/sdk";
import { upsertStravaConnection, upsertAthleteProfile, getAthleteProfile } from "./db";

const STRAVA_CLIENT_ID = process.env.STRAVA_CLIENT_ID || "";
const STRAVA_CLIENT_SECRET = process.env.STRAVA_CLIENT_SECRET || "";
const STRAVA_TOKEN_URL = "https://www.strava.com/oauth/token";

export function registerStravaOAuthRoutes(app: Express) {
  /**
   * Server-side Strava OAuth callback handler.
   * Strava redirects here with ?code=xxx&scope=xxx after user authorizes.
   * We exchange the code for tokens, save them, and redirect to /strava?connected=1
   */
  app.get("/api/strava/callback", async (req: Request, res: Response) => {
    const code = req.query.code as string | undefined;
    const error = req.query.error as string | undefined;

    if (error) {
      console.error("[Strava OAuth] User denied access:", error);
      res.redirect("/strava?error=access_denied");
      return;
    }

    if (!code) {
      console.error("[Strava OAuth] No code in callback");
      res.redirect("/strava?error=no_code");
      return;
    }

    // Authenticate the user from the session cookie
    let user;
    try {
      user = await sdk.authenticateRequest(req);
    } catch (err) {
      console.error("[Strava OAuth] User not authenticated:", err);
      res.redirect("/strava?error=not_authenticated");
      return;
    }

    // Exchange the code for Strava tokens
    try {
      // Build the redirect_uri to match what was sent to Strava
      const protocol = req.headers["x-forwarded-proto"] || req.protocol;
      const host = req.headers["x-forwarded-host"] || req.headers.host;
      const redirectUri = `${protocol}://${host}/api/strava/callback`;

      const response = await axios.post(STRAVA_TOKEN_URL, {
        client_id: STRAVA_CLIENT_ID,
        client_secret: STRAVA_CLIENT_SECRET,
        code,
        grant_type: "authorization_code",
        redirect_uri: redirectUri,
      });

      const { access_token, refresh_token, expires_at, athlete } = response.data;
      const expiresAtDate = new Date(expires_at * 1000);

      const athleteName = `${athlete.firstname || ""} ${athlete.lastname || ""}`.trim() || athlete.username || "Athlete";

      await upsertStravaConnection({
        userId: user.id,
        stravaAthleteId: athlete.id,
        athleteName,
        athleteProfileUrl: athlete.profile || null,
        accessToken: access_token,
        refreshToken: refresh_token,
        tokenExpiresAt: expiresAtDate,
        isConnected: 1,
        lastSyncAt: new Date(),
      });

      // Capture athlete weight if available from Strava profile
      if (athlete.weight && athlete.weight > 0) {
        try {
          const existingProfile = await getAthleteProfile(user.id);
          // Only update weight from Strava if not manually overridden
          if (!existingProfile || existingProfile.weightSource !== 'manual') {
            await upsertAthleteProfile({
              userId: user.id,
              weightKg: athlete.weight,
              weightSource: 'strava',
            });
            console.log(`[Strava OAuth] Saved athlete weight: ${athlete.weight}kg`);
          }
        } catch (profileErr: any) {
          console.warn(`[Strava OAuth] Failed to save athlete weight:`, profileErr.message);
        }
      }

      console.log(`[Strava OAuth] Successfully connected user ${user.id} as ${athleteName}`);
      res.redirect(`/strava?connected=1&athlete=${encodeURIComponent(athleteName)}`);
    } catch (err: any) {
      const msg = err.response?.data?.message || err.message;
      console.error("[Strava OAuth] Token exchange failed:", msg);
      res.redirect(`/strava?error=${encodeURIComponent(msg)}`);
    }
  });
}
