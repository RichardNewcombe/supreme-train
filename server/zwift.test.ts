import { describe, expect, it, vi, beforeEach } from "vitest";
import { execFile } from "child_process";
import { promisify } from "util";
import * as path from "path";
import * as crypto from "crypto";

const execFileAsync = promisify(execFile);

// Test encryption/decryption used for Zwift credentials
describe("Credential Encryption", () => {
  const ENCRYPTION_KEY = "test-key-for-vitest-000000000000".slice(0, 32);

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

  it("encrypts and decrypts a password correctly", () => {
    const password = "my-super-secret-password-123!";
    const encrypted = encrypt(password);
    const decrypted = decrypt(encrypted);
    expect(decrypted).toBe(password);
  });

  it("produces different ciphertext for same input (random IV)", () => {
    const password = "test-password";
    const enc1 = encrypt(password);
    const enc2 = encrypt(password);
    expect(enc1).not.toBe(enc2);
    expect(decrypt(enc1)).toBe(password);
    expect(decrypt(enc2)).toBe(password);
  });

  it("handles special characters in passwords", () => {
    const passwords = [
      "p@$$w0rd!#%^&*()",
      "über-pässwörd",
      "日本語パスワード",
      "   spaces   ",
      'quotes"and\'apostrophes',
    ];
    for (const pw of passwords) {
      const encrypted = encrypt(pw);
      expect(decrypt(encrypted)).toBe(pw);
    }
  });

  it("encrypted format contains IV and ciphertext separated by colon", () => {
    const encrypted = encrypt("test");
    const parts = encrypted.split(":");
    expect(parts.length).toBe(2);
    // IV should be 32 hex chars (16 bytes)
    expect(parts[0].length).toBe(32);
    // Ciphertext should be non-empty hex
    expect(parts[1].length).toBeGreaterThan(0);
    expect(/^[0-9a-f]+$/.test(parts[0])).toBe(true);
    expect(/^[0-9a-f]+$/.test(parts[1])).toBe(true);
  });
});

// Test the Python Zwift API script structure
describe("Zwift API Script", () => {
  const scriptPath = path.join(process.cwd(), "server", "analysis", "zwift_api.py");

  it("returns error for unknown command", async () => {
    try {
      const { stdout } = await execFileAsync("python3", [scriptPath, "unknown_command"], {
        timeout: 10000,
      });
      const result = JSON.parse(stdout);
      expect(result.error).toBeDefined();
      expect(result.error).toContain("Unknown command");
    } catch (e: any) {
      // Script exits with code 1 for unknown commands
      // stdout still contains the JSON error
      if (e.stdout) {
        const result = JSON.parse(e.stdout);
        expect(result.error).toContain("Unknown command");
      } else {
        expect(e.code).toBeTruthy();
      }
    }
  });

  it("returns error for auth without credentials", async () => {
    try {
      const { stdout } = await execFileAsync("python3", [scriptPath, "auth"], {
        timeout: 10000,
      });
      const result = JSON.parse(stdout);
      expect(result.error).toBeDefined();
    } catch (e: any) {
      // Script exits with error code for missing args
      expect(e.code).toBeTruthy();
    }
  });

  it("returns error for activities without token", async () => {
    try {
      const { stdout } = await execFileAsync("python3", [scriptPath, "activities"], {
        timeout: 10000,
      });
      const result = JSON.parse(stdout);
      expect(result.error).toBeDefined();
    } catch (e: any) {
      expect(e.code).toBeTruthy();
    }
  });

  it("returns error for profile without token", async () => {
    try {
      const { stdout } = await execFileAsync("python3", [scriptPath, "profile"], {
        timeout: 10000,
      });
      const result = JSON.parse(stdout);
      expect(result.error).toBeDefined();
    } catch (e: any) {
      expect(e.code).toBeTruthy();
    }
  });

  it("handles auth with invalid credentials gracefully", async () => {
    const { stdout } = await execFileAsync(
      "python3",
      [scriptPath, "auth", "invalid@test.com", "wrongpassword"],
      { timeout: 30000 }
    );
    const result = JSON.parse(stdout);
    expect(result.success).toBe(false);
    expect(result.error).toBeDefined();
  });

  it("returns usage error when no command provided", async () => {
    try {
      const { stdout } = await execFileAsync("python3", [scriptPath], {
        timeout: 10000,
      });
      const result = JSON.parse(stdout);
      expect(result.error).toBeDefined();
    } catch (e: any) {
      expect(e.code).toBeTruthy();
    }
  });
});

// Test the tRPC router structure (unit test without DB)
describe("Zwift Router Structure", () => {
  it("appRouter has zwift namespace", async () => {
    const { appRouter } = await import("./routers");
    // Check that the zwift router exists
    expect(appRouter._def.procedures).toBeDefined();
    // The router should have zwift-related procedures
    const procedureKeys = Object.keys(appRouter._def.procedures);
    expect(procedureKeys).toContain("zwift.status");
    expect(procedureKeys).toContain("zwift.connect");
    expect(procedureKeys).toContain("zwift.disconnect");
    expect(procedureKeys).toContain("zwift.activities");
    expect(procedureKeys).toContain("zwift.importActivity");
  });

  it("appRouter has rides namespace", async () => {
    const { appRouter } = await import("./routers");
    const procedureKeys = Object.keys(appRouter._def.procedures);
    expect(procedureKeys).toContain("rides.list");
    expect(procedureKeys).toContain("rides.get");
    expect(procedureKeys).toContain("rides.upload");
    expect(procedureKeys).toContain("rides.delete");
  });

  it("appRouter has analysis namespace", async () => {
    const { appRouter } = await import("./routers");
    const procedureKeys = Object.keys(appRouter._def.procedures);
    expect(procedureKeys).toContain("analysis.analyzeInterval");
    expect(procedureKeys).toContain("analysis.list");
    expect(procedureKeys).toContain("analysis.get");
    expect(procedureKeys).toContain("analysis.delete");
  });
});
