import {pgTable,text,uuid,timestamp,jsonb} from 'drizzle-orm/pg-core';
export const jobOutbox=()=>pgTable('outbox',{
  id:uuid().primaryKey(),kind:text().notNull(),payload:jsonb().notNull(),
  createdAt:timestamp('created_at',{withTimezone:true}).notNull().defaultNow(),
  publishedAt:timestamp('published_at',{withTimezone:true})
});
