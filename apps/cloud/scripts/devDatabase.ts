import { fileURLToPath } from "node:url";
import { startLocalDatabase } from "./localDatabase.ts";

const dir = fileURLToPath(new URL("../data", import.meta.url));
const { url, stop } = await startLocalDatabase({ dir, port: 54329 });
console.log(`Database ready at ${url}`);
process.once("SIGINT", () => void stop().then(() => process.exit()));
