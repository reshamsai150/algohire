import {sql} from 'drizzle-orm';
import {pgTable, text, uuid, integer, timestamp, check} from 'drizzle-orm/pg-core';
export const ledger = pgTable('gateway_ledger',{
  intent:uuid().primaryKey(), charge:uuid().notNull().unique(),
  amount:integer().notNull(), currency:text().notNull(),
  createdAt:timestamp('created_at',{withTimezone:true}).notNull().defaultNow()
},t=>[check('ledger_amount_positive',sql`${t.amount}>0`),check('ledger_currency_inr',sql`${t.currency}='INR'`)]);
