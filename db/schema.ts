import { sqliteTable, text, integer, uniqueIndex } from "drizzle-orm/sqlite-core";
export const exchanges = sqliteTable("exchanges", {
  id: text("id").primaryKey(), title: text("title").notNull(), budget: text("budget").notNull(),
  exchangeDate: text("exchange_date").notNull(), note: text("note").notNull(),
  adminHash: text("admin_hash").notNull().unique(), createdAt: integer("created_at").notNull(),
});
export const participants = sqliteTable("participants", {
  id: text("id").primaryKey(), exchangeId: text("exchange_id").notNull().references(() => exchanges.id),
  name: text("name").notNull(), tokenHash: text("token_hash").notNull().unique(),
  encryptedToken: text("encrypted_token").notNull(), recipientId: text("recipient_id").notNull(),
  revealedAt: integer("revealed_at"),
}, (table) => [uniqueIndex("unique_recipient_per_exchange").on(table.exchangeId, table.recipientId)]);
