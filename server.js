import { MongoClient } from "mongodb";
import { MongoMemoryServer } from "mongodb-memory-server-core";
import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import { createApp } from "./app.js";

let local;
if (!process.env.MONGODB_URI) {
  const dbPath = resolve(".data");
  await mkdir(dbPath, { recursive: true });
  local = await MongoMemoryServer.create({
    instance: { dbPath, storageEngine: "wiredTiger" },
  });
}
const client = new MongoClient(process.env.MONGODB_URI || local.getUri(), {
  writeConcern: { j: true },
  serverSelectionTimeoutMS: 5000,
});
await client.connect();
const port = Number(process.env.PORT || 3000);
const server = createApp(client.db("shiftlog")).listen(port, "127.0.0.1", () =>
  console.log("http://127.0.0.1:" + port),
);
async function shutdown() {
  server.close();
  await client.close();
  await local?.stop({ doCleanup: false });
}
process.once("SIGINT", shutdown);
process.once("SIGTERM", shutdown);
