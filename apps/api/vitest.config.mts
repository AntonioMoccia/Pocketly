import { fileURLToPath } from "node:url";
import { randomBytes } from "node:crypto";
import { defineConfig } from "vitest/config";
import { testDatabaseUrl } from "./tests/support/test-env";

export default defineConfig({
  resolve: {
    alias: { "@api": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  test: {
    include: ["tests/**/*.test.ts"],
    environment: "node",
    globalSetup: ["tests/support/global-db.ts"],
    // I file di integrazione condividono un database: uno alla volta.
    fileParallelism: false,
    env: {
      DATABASE_URL: testDatabaseUrl(),
      NODE_ENV: "test",
      DISABLE_JOBS: "true",
      BETTER_AUTH_SECRET: "test-secret-test-secret-test-secret-123",
      ENCRYPTION_KEY: randomBytes(32).toString("base64"),
    },
  },
});
