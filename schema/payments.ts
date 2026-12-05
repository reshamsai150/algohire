import {sql} from 'drizzle-orm';
import {pgTable, text, uuid, integer, bigint, boolean, timestamp, jsonb, uniqueIndex, primaryKey, check} from 'drizzle-orm/pg-core';

export const applications = pgTable('applications', {
  exam: text().notNull(), application: text().notNull(),
  identity: text().notNull(), dob: text().notNull(),
  name: text().notNull(), districts: jsonb().notNull(),
  need: text().notNull(), waiver: boolean().notNull().default(false),
  appliedAt: bigint('applied_at', {mode:'number'}).notNull(),
  createdAt: timestamp('created_at', {withTimezone:true}).notNull().defaultNow()
}, t=>[
  primaryKey({columns:[t.exam, t.application]}),
  uniqueIndex('one_application_per_identity').on(t.exam, t.identity)
]);

export const fees = pgTable('fees', {
  exam: text().notNull(), application: text().notNull(),
  intent: uuid().primaryKey(), amount: integer().notNull(),
  status: text().notNull().default('pending'), charge: uuid().unique(),
  createdAt: timestamp('created_at', {withTimezone:true}).notNull().defaultNow(),
  confirmedAt: timestamp('confirmed_at', {withTimezone:true})
}, t=>[
  uniqueIndex('one_fee_per_application').on(t.exam,t.application),
  check('fee_amount_positive',sql`${t.amount}>0`),
  check('fee_state_valid',sql`(${t.status}='pending' AND ${t.charge} IS NULL AND ${t.confirmedAt} IS NULL) OR (${t.status}='confirmed' AND ${t.charge} IS NOT NULL AND ${t.confirmedAt} IS NOT NULL)`)
]);

export const outbox = pgTable('outbox', {
  id: uuid().primaryKey(), kind:text().notNull(), intent:uuid().notNull(),
  payload:jsonb().notNull(), createdAt:timestamp('created_at',{withTimezone:true}).notNull().defaultNow(),
  publishedAt:timestamp('published_at',{withTimezone:true})
},t=>[uniqueIndex('one_event_per_transition').on(t.kind,t.intent)]);

export const callbacks = pgTable('gateway_callbacks',{
  id:uuid().primaryKey(), intent:uuid().notNull().references(()=>fees.intent),
  receivedAt:timestamp('received_at',{withTimezone:true}).notNull().defaultNow()
});
