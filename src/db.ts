import {Pool,PoolClient} from 'pg';
import {drizzle} from 'drizzle-orm/node-postgres';
import {pgTable,uuid,text,boolean} from 'drizzle-orm/pg-core';
const g=globalThis as typeof globalThis & {mediPool?:Pool};
export function pool(){if(!process.env.DATABASE_URL)throw new Error('DATABASE_URL is not configured');return g.mediPool??=new Pool({connectionString:process.env.DATABASE_URL,max:5,connectionTimeoutMillis:8000})}
export const products=pgTable('products',{id:uuid().primaryKey(),sku:text().notNull(),display_name:text().notNull(),strength:text().notNull(),form:text().notNull(),sellable_unit:text().notNull()});
export const pharmacies=pgTable('pharmacies',{id:uuid().primaryKey(),code:text().notNull(),name:text().notNull(),simulated_address:text().notNull(),active:boolean().notNull()});
export function db(){return drizzle(pool())}
export async function transaction<T>(fn:(c:PoolClient)=>Promise<T>):Promise<T>{const c=await pool().connect();try{await c.query('BEGIN');await c.query('SELECT pg_advisory_xact_lock(87204011)');const result=await fn(c);await c.query('COMMIT');return result}catch(e){await c.query('ROLLBACK');throw e}finally{c.release()}}
