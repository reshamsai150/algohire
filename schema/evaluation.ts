import {pgTable,text,uuid,integer,uniqueIndex,check,primaryKey} from 'drizzle-orm/pg-core';
import {sql} from 'drizzle-orm';
export const uploads=pgTable('uploads',{
  id:uuid().primaryKey(),hub:text().notNull(),exam:text().notNull(),clientKey:text('client_key').notNull(),
  expectedBytes:integer('expected_bytes').notNull(),expectedParts:integer('expected_parts').notNull(),
  expectedSha:text('expected_sha').notNull(),sheet:uuid()
},t=>[uniqueIndex('one_session_per_hub_key').on(t.hub,t.exam,t.clientKey),
  check('positive_upload_limits',sql`${t.expectedBytes}>0 AND ${t.expectedParts}>0`)]);
export const uploadParts=pgTable('upload_parts',{
  upload:uuid().notNull().references(()=>uploads.id),part:integer().notNull(),
  digest:text().notNull(),size:integer().notNull(),objectKey:text('object_key').notNull()
},t=>[primaryKey({columns:[t.upload,t.part]}),check('positive_part',sql`${t.part}>0 AND ${t.size}>0`)]);
export const sheets=pgTable('sheets',{
  id:uuid().primaryKey(),exam:text().notNull(),digest:text().notNull(),objectKey:text('object_key').notNull(),size:integer().notNull()
},t=>[uniqueIndex('one_sheet_per_exam_and_digest').on(t.exam,t.digest)]);

import {jsonb,timestamp} from 'drizzle-orm/pg-core';
import {jobOutbox} from './shared.js';
export const outbox=jobOutbox();
export const revisions=pgTable('revisions',{
  exam:text().notNull(), version:integer().notNull(),digest:text().notNull(),
  input:jsonb().notNull(),status:text().notNull().default('queued'),
  publishAt:timestamp('publish_at',{withTimezone:true}),doneAt:timestamp('done_at',{withTimezone:true})
},t=>[primaryKey({columns:[t.exam,t.version]})]);
export const marks=pgTable('marks',{
  exam:text().notNull(), version:integer().notNull(), candidate:text().notNull(), data:jsonb().notNull()
},t=>[primaryKey({columns:[t.exam,t.version,t.candidate]})]);
