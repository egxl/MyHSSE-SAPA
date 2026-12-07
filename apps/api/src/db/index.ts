import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import * as schema from "./schema";

export function createDb(dbPath = "./data/sapa.db") {
  const sqlite = new Database(dbPath);
  return drizzle(sqlite, { schema });
}
