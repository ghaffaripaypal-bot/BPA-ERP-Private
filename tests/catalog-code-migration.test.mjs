import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";

const migrationSql = await readFile(
  new URL("../drizzle/0043_pa_bf_23_catalog_code.sql", import.meta.url),
  "utf8",
);

function createDatabase() {
  const database = new DatabaseSync(":memory:");
  database.exec(`
    CREATE TABLE inventory_catalog (
      id TEXT PRIMARY KEY NOT NULL,
      code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      barcode TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE inventory_items (
      id TEXT PRIMARY KEY NOT NULL,
      catalog_item_id TEXT NOT NULL,
      current_qty REAL NOT NULL,
      lot_number TEXT NOT NULL
    );
    CREATE TABLE stock_reservations (
      id TEXT PRIMARY KEY NOT NULL,
      catalog_item_id TEXT NOT NULL,
      quantity REAL NOT NULL
    );
    CREATE TABLE inventory_movements (
      id TEXT PRIMARY KEY NOT NULL,
      item_id TEXT NOT NULL,
      quantity REAL NOT NULL,
      lot_number TEXT NOT NULL
    );
    CREATE TABLE bom_lines (
      id TEXT PRIMARY KEY NOT NULL,
      catalog_item_id TEXT NOT NULL,
      quantity TEXT NOT NULL
    );
  `);
  return database;
}

function insertCatalogItem(database, { id, code, barcode }) {
  database.prepare(`
    INSERT INTO inventory_catalog (id, code, name, barcode, updated_at)
    VALUES (?, ?, ?, ?, ?)
  `).run(id, code, "Biopsy Forceps 23", barcode, "2026-01-01 00:00:00");
}

function readReferences(database) {
  return {
    inventoryItems: database.prepare("SELECT * FROM inventory_items ORDER BY id").all(),
    movements: database.prepare("SELECT * FROM inventory_movements ORDER BY id").all(),
    reservations: database.prepare("SELECT * FROM stock_reservations ORDER BY id").all(),
    bomLines: database.prepare("SELECT * FROM bom_lines ORDER BY id").all(),
  };
}

test("migrates only the verified PA-BF-23 legacy catalog code and preserves ID-based references", () => {
  const database = createDatabase();
  try {
    insertCatalogItem(database, {
      id: "catalog-forceps-23",
      code: "ITM-E72434FC",
      barcode: "PA-BF-23",
    });
    insertCatalogItem(database, {
      id: "catalog-other",
      code: "OTHER-CODE",
      barcode: "OTHER-BARCODE",
    });
    database.prepare("INSERT INTO inventory_items VALUES (?, ?, ?, ?)")
      .run("inventory-1", "catalog-forceps-23", 17.5, "LOT-23");
    database.prepare("INSERT INTO stock_reservations VALUES (?, ?, ?)")
      .run("reservation-1", "catalog-forceps-23", 3);
    database.prepare("INSERT INTO inventory_movements VALUES (?, ?, ?, ?)")
      .run("movement-1", "inventory-1", 4.5, "LOT-23");
    database.prepare("INSERT INTO bom_lines VALUES (?, ?, ?)")
      .run("bom-line-1", "catalog-forceps-23", "2");
    const referencesBefore = readReferences(database);

    database.exec(migrationSql);

    assert.deepEqual(
      { ...database.prepare("SELECT id, code, barcode FROM inventory_catalog WHERE id = ?").get("catalog-forceps-23") },
      { id: "catalog-forceps-23", code: "PA-BF-23", barcode: "PA-BF-23" },
    );
    assert.deepEqual(
      { ...database.prepare("SELECT id, code, barcode FROM inventory_catalog WHERE id = ?").get("catalog-other") },
      { id: "catalog-other", code: "OTHER-CODE", barcode: "OTHER-BARCODE" },
    );
    assert.deepEqual(readReferences(database), referencesBefore);
  } finally {
    database.close();
  }
});

test("is idempotent when the official catalog code is already present", () => {
  const database = createDatabase();
  try {
    insertCatalogItem(database, {
      id: "catalog-forceps-23",
      code: "PA-BF-23",
      barcode: "PA-BF-23",
    });
    const before = database.prepare("SELECT * FROM inventory_catalog").get();

    database.exec(migrationSql);
    database.exec(migrationSql);

    assert.deepEqual(database.prepare("SELECT * FROM inventory_catalog").get(), before);
  } finally {
    database.close();
  }
});

test("leaves a legacy/official conflict unchanged", () => {
  const database = createDatabase();
  try {
    insertCatalogItem(database, {
      id: "catalog-legacy",
      code: "ITM-E72434FC",
      barcode: "PA-BF-23",
    });
    insertCatalogItem(database, {
      id: "catalog-official",
      code: "PA-BF-23",
      barcode: "PA-BF-23",
    });
    const before = database.prepare("SELECT * FROM inventory_catalog ORDER BY id").all();

    database.exec(migrationSql);

    assert.deepEqual(database.prepare("SELECT * FROM inventory_catalog ORDER BY id").all(), before);
  } finally {
    database.close();
  }
});

test("does not migrate the legacy code when its barcode does not confirm PA-BF-23", () => {
  const database = createDatabase();
  try {
    insertCatalogItem(database, {
      id: "catalog-unverified",
      code: "ITM-E72434FC",
      barcode: "UNVERIFIED",
    });
    const before = database.prepare("SELECT * FROM inventory_catalog").get();

    database.exec(migrationSql);

    assert.deepEqual(database.prepare("SELECT * FROM inventory_catalog").get(), before);
  } finally {
    database.close();
  }
});
