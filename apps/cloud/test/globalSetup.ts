import type { TestProject } from "vitest/node";
import { startLocalDatabase } from "../scripts/localDatabase.ts";

declare module "vitest" {
  interface ProvidedContext {
    databaseUrl: string;
  }
}

export default async function setup(project: TestProject) {
  const { url, stop } = await startLocalDatabase({ port: 0 });
  project.provide("databaseUrl", url);
  return stop;
}
