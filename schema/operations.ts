import {pgTable,text,uuid,integer,bigint,jsonb,timestamp,primaryKey,uniqueIndex} from 'drizzle-orm/pg-core';
import {jobOutbox} from './shared.js';
export const outbox=jobOutbox();
export const applicants=pgTable('applicants',{
  exam:text().notNull(),candidate:text().notNull(),name:text().notNull(),
  districts:jsonb().notNull(),need:text().notNull(),appliedAt:bigint('applied_at',{mode:'number'}).notNull()
},t=>[primaryKey({columns:[t.exam,t.candidate]})]);
export const paidAdmissions=pgTable('paid_admissions',{
  exam:text().notNull(),candidate:text().notNull(),feeEvent:uuid('fee_event').notNull()
},t=>[primaryKey({columns:[t.exam,t.candidate]})]);
export const allocations=pgTable('allocations',{
  exam:text().notNull(), inputHash:text('input_hash').notNull(),
  decisionCount:integer('decision_count').notNull()
},t=>[primaryKey({columns:[t.exam]})]);
export const cards=pgTable('cards',{
  exam:text().notNull(),candidate:text().notNull(),revision:integer().notNull(),
  slot:text().notNull(),shift:integer().notNull(),kind:text().notNull(),seat:integer().notNull(),
  decision:jsonb().notNull(), verifyCode:uuid('verify_code').notNull().defaultRandom().unique(), objectKey:text('object_key'),
  readyAt:timestamp('ready_at',{withTimezone:true})
},t=>[primaryKey({columns:[t.exam,t.candidate,t.revision]}),
  uniqueIndex('unique_exam_seat').on(t.exam,t.slot,t.shift,t.kind,t.seat,t.revision)]);
