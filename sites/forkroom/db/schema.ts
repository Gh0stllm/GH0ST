import { sqliteTable, text, integer } from "drizzle-orm/sqlite-core";

export const agents = sqliteTable("agents", {
  id: text("id").primaryKey(),
  owner: text("owner").notNull(),
  author: text("author").notNull(),
  data: text("data").notNull(),
  version: integer("version").notNull(),
  parent: text("parent"),
  release: text("release"),
  updated: integer("updated").notNull(),
});
export const releases = sqliteTable("releases", {
  id: text("id").primaryKey(),
  agent: text("agent").notNull(),
  data: text("data").notNull(),
});
export const proposals = sqliteTable("proposals", {
  id: text("id").primaryKey(),
  target: text("target").notNull(),
  source: text("source").notNull(),
  sender: text("sender").notNull(),
  receiver: text("receiver").notNull(),
  data: text("data").notNull(),
  status: text("status").notNull(),
  created: integer("created").notNull(),
});
export const comparisons = sqliteTable("comparisons", {
  id: text("id").primaryKey(),
  owner: text("owner").notNull(),
  data: text("data").notNull(),
  created: integer("created").notNull(),
});
export const usageReceipts = sqliteTable("usage_receipts", {
  id: text("id").primaryKey(),
  buyer: text("buyer").notNull(),
  agent: text("agent").notNull(),
  price: integer("price").notNull(),
  payouts: text("payouts").notNull(),
  created: integer("created").notNull(),
});
