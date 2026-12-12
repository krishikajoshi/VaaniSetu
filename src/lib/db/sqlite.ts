import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { authorities, verifiedOn } from "@/lib/routing/catalogue";
import { migrations } from "./schema";

let connection: DatabaseSync | undefined;

export function transaction<T>(db: DatabaseSync, run: () => T): T {
  db.exec("BEGIN IMMEDIATE");
  try {
    const result = run();
    db.exec("COMMIT");
    return result;
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

export function database() {
  if (connection) return connection;

  // The database is created at runtime and belongs outside the standalone bundle.
  const path = resolve(/*turbopackIgnore: true*/ process.env.VAANISETU_DB_PATH || "data/vaanisetu.sqlite");
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(path);
  try {
    db.exec("PRAGMA busy_timeout = 5000; PRAGMA foreign_keys = ON; PRAGMA secure_delete = ON; PRAGMA journal_mode = WAL;");
    transaction(db, () => {
      const { user_version: version } = db.prepare("PRAGMA user_version").get() as { user_version: number };
      if (version > migrations.length) throw new Error("Database schema requires a newer app version.");
      for (const [index, migration] of migrations.entries()) {
        if (index < version) continue;
        db.exec(migration);
        if (index === 3 || index === 6) {
          const insert = db.prepare(`INSERT OR IGNORE INTO authority_mappings (
            id, city, administrative_area, category, authority_name, source_url, validated_at, state, limitations, coverage_url
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
          for (const entry of index === 3 ? authorities.slice(0, 21) : authorities) insert.run(entry.id, entry.city, entry.scope, entry.category, entry.name,
            entry.source, verifiedOn, entry.state, entry.limitations, entry.coverageSource ?? null);
        }
        db.exec(`PRAGMA user_version = ${index + 1}`);
      }
    });
    connection = db;
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}
