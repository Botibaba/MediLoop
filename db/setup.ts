import {Pool} from 'pg';
import {readFileSync} from 'node:fs';
import {hashPassword} from '../src/password';
import {loadEnvFile} from 'node:process';
try{loadEnvFile('.env.local')}catch{}; try{loadEnvFile('.env')}catch{};
async function run(){
if(!process.env.DATABASE_URL)throw Error('Set DATABASE_URL first');
const pool=new Pool({connectionString:process.env.DATABASE_URL}); const c=await pool.connect();
try{
await c.query('BEGIN');
await c.query(readFileSync('db/schema.sql','utf8'));
await c.query(readFileSync('db/shortage.sql','utf8'));
if(process.argv.includes('--reset')) {if(process.env.ALLOW_DEMO_RESET!=='yes')throw Error('Set ALLOW_DEMO_RESET=yes to reset a dedicated demo database');await c.query('TRUNCATE pharmacies, products, users, settings, distance_matrix CASCADE')}
if(process.argv.includes('--seed')||process.argv.includes('--reset')){
const password=process.env.DEMO_PASSWORD;if(!password)throw Error('Set DEMO_PASSWORD');
const ph=[['A','Greenway Pharmacy','Demo zone A'],['B','CarePoint Pharmacy','Demo zone B'],['C','WellSpring Pharmacy','Demo zone C'],['D','CityCare Pharmacy','Demo zone D']];
for(const p of ph)await c.query('INSERT INTO pharmacies(code,name,simulated_address) VALUES($1,$2,$3) ON CONFLICT DO NOTHING',p);
for(let i=0;i<12;i++)await c.query('INSERT INTO products(sku,display_name,strength,form,sellable_unit) VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING',['DEMO-'+String.fromCharCode(65+i),'Medicine '+String.fromCharCode(65+i),'Demo strength',i%2?'Demo capsule':'Demo tablet','unit']);
const ps=(await c.query('SELECT * FROM pharmacies ORDER BY code')).rows, products=(await c.query('SELECT * FROM products ORDER BY sku')).rows;
for(let i=0;i<ps.length;i++)for(let j=0;j<products.length;j++){
let qty=j<3?0:20+i*5, price=600+i*100+j*50;
if(i===0&&j===0){qty=20;price=500}if(i===1&&j===1){qty=30;price=800}if(i===0&&j===2){qty=20;price=1000}if(i===1&&j===2){qty=15;price=1200}
await c.query('INSERT INTO inventory(pharmacy_id,product_id,on_hand_qty,unit_price_paisa) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING',[ps[i].id,products[j].id,qty,price]);
}
const codes=['DEPOT','A','B','C','D','CUSTOMER-1'];
const matrix=[[0,12,30,35,40,65],[12,0,28,23,32,50],[30,28,0,25,18,30],[35,23,25,0,20,35],[40,32,18,20,0,24],[65,50,30,35,24,0]];
for(let i=0;i<codes.length;i++)for(let j=0;j<codes.length;j++) await c.query('INSERT INTO distance_matrix VALUES($1,$2,$3) ON CONFLICT DO NOTHING',[codes[i],codes[j],matrix[i][j]]);
await c.query('INSERT INTO settings VALUES(true,4000,1200,1500) ON CONFLICT DO NOTHING');
for(const [email,role,id] of [['patient@mediloop.demo','patient',null],['patient2@mediloop.demo','patient',null],['admin@mediloop.demo','admin',null],...ps.map(p=>['pharmacy'+p.code.toLowerCase()+'@mediloop.demo','pharmacy',p.id])])await c.query('INSERT INTO users(email,password_hash,role,pharmacy_id) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING',[email,hashPassword(password),role,id]);
}
await c.query('COMMIT');console.log('MediLoop demo database ready');
}catch(e){await c.query('ROLLBACK');throw e}finally{c.release();await pool.end()}
}
run().catch(e=>{console.error(e);process.exitCode=1});
