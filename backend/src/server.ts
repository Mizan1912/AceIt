import { buildApp } from "./app";
import { createDb } from "./db/client";

const { db } = createDb();
const app = await buildApp(db, { logger: true });
const port = Number(process.env.API_PORT ?? 3001);
await app.listen({ port, host: "127.0.0.1" });
