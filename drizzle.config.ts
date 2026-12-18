import { defineConfig } from "drizzle-kit";

// drizzle-kit (a dev tool) generates migrations from the schema; the image applies them with Drizzle's
// runtime migrator (`node jobs/run.mjs migrate`). There is no `push`: every change is a reviewed file.
export default defineConfig({
  dialect: "postgresql",
  schema: "./src/adapters/db/schema.ts",
  out: "./src/adapters/db/migrations",
});
