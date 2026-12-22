import {intelligence} from '@/src/intelligence';
import {NextRequest,NextResponse} from 'next/server';
import {createHash,randomBytes} from 'node:crypto';
import {z} from 'zod';
import {ilike,or} from 'drizzle-orm';
import {db,pool,products,pharmacies,transaction} from '@/src/db';
import {verifyPassword} from '@/src/password';
import {optimize,Stock,Objective,Plan} from '@/src/planner';
import {User,HttpError,requireRole,event,movement,cancel,expire,changeMaster,getOrders} from '@/src/orders';
export const runtime='nodejs';export const dynamic='force-dynamic';
const hash=(s:string)=>createHash('sha256').update(s).digest('hex');
const uuid=z.string().uuid();
const quoteSchema=z.object({items:z.array(z.object({sku:z.string().regex(/^DEMO-[A-L]$/),quantity:z.number().int().min(1).max(1000)})).min(1).max(10),objective:z.enum(['LOWEST_TOTAL_COST','FEWEST_PHARMACIES']).default('LOWEST_TOTAL_COST'),destinationId:z.literal('CUSTOMER-1').default('CUSTOMER-1')});
const json=(data:unknown,status=200)=>NextResponse.json(data,{status,headers:{'Cache-Control':'no-store'}});
async function auth(req:NextRequest):Promise<User>{const token=req.cookies.get('mediloop_session')?.value;if(!token)throw new HttpError(401,'Sign in to continue');const u=(await pool().query('SELECT u.id,u.email,u.role,u.pharmacy_id FROM sessions s JOIN users u ON s.user_id=u.id WHERE token_hash=$1 AND expires_at>now()',[hash(token)])).rows[0];if(!u)throw new HttpError(401,'Session expired');return u}
async function handler(req:NextRequest,{params}:{params:Promise<{path:string[]}>}){
 try{
 const path=(await params).path.join('/'),method=req.method;
 if(method!=='GET'){const origin=req.headers.get('origin');if(origin&&new URL(origin).host!==req.headers.get('host'))throw new HttpError(403,'Invalid request origin')}
 if(path==='health'&&method==='GET'){await pool().query('SELECT 1');return json({ok:true,simulation:true,commit:process.env.VERCEL_GIT_COMMIT_SHA||'local'})}
 if(path==='login'&&method==='POST'){
 const {email,password}=z.object({email:z.email(),password:z.string().max(200)}).parse(await req.json());
 const u=(await pool().query('SELECT * FROM users WHERE email=$1',[email.toLowerCase()])).rows[0];if(!u||!verifyPassword(password,u.password_hash))throw new HttpError(401,'Invalid demo credentials');
 const token=randomBytes(32).toString('hex');await pool().query("INSERT INTO sessions VALUES($1,$2,now()+interval '8 hours')",[hash(token),u.id]);const res=json({id:u.id,email:u.email,role:u.role,pharmacy_id:u.pharmacy_id});res.cookies.set('mediloop_session',token,{httpOnly:true,sameSite:'strict',secure:process.env.NODE_ENV==='production'&&req.nextUrl.protocol==='https:',path:'/',maxAge:28800});return res
 }
 if(path==='logout'&&method==='POST'){const token=req.cookies.get('mediloop_session')?.value;if(token)await pool().query('DELETE FROM sessions WHERE token_hash=$1',[hash(token)]);const res=json({ok:true});res.cookies.delete('mediloop_session');return res}
 const u=await auth(req);
 if(path==='me'&&method==='GET')return json(u);
 if(path==='products'&&method==='GET'){const search=req.nextUrl.searchParams.get('search')||'';return json(await db().select().from(products).where(or(ilike(products.sku,'%'+search+'%'),ilike(products.display_name,'%'+search+'%'))).orderBy(products.sku))}
 if(path==='pharmacies'&&method==='GET')return json(await db().select().from(pharmacies).orderBy(pharmacies.code));
 const body=method==='GET'?null:await req.json();
 if(path==='shortage'||path.startsWith('shortage/'))return json(await transaction(c=>intelligence(c,u,path,method,body)));
 // Expiration is committed independently, even if the requested operation fails.
 await transaction(expire);
 return await transaction(async c=>{
 if((path==='dashboard'||path==='admin/dashboard')&&method==='GET'){
 if(path.startsWith('admin'))requireRole(u,'admin');
 const orders=await getOrders(c,u);
 const counts=(await c.query('SELECT (SELECT count(*)::int FROM pharmacies WHERE active) AS pharmacies,(SELECT count(*)::int FROM products) AS medicines')).rows[0];
 const filter=u.role==='patient'?'WHERE patient_id=$1':u.role==='pharmacy'?'WHERE EXISTS(SELECT 1 FROM pharmacy_orders po WHERE po.order_id=orders.id AND po.pharmacy_id=$1)':'';
 const stats=(await c.query("SELECT count(*) FILTER(WHERE status='AWAITING_PHARMACIES')::int AS awaiting,count(*) FILTER(WHERE status='READY_FOR_PICKUP')::int AS ready,count(*) FILTER(WHERE status='DELIVERED')::int AS delivered,count(*)::int AS total FROM orders "+filter,u.role==='admin'?[]:[u.role==='patient'?u.id:u.pharmacy_id])).rows[0];
 return json({counts:{...counts,...stats},orders:orders.slice(0,6)})
 }
 if(path==='plans'&&method==='POST'){
 requireRole(u,'patient');const input=quoteSchema.parse(body);if(new Set(input.items.map(i=>i.sku)).size!==input.items.length)throw new HttpError(400,'Duplicate medicine SKU');
 const stock=(await c.query('SELECT i.*,p.code,p.name,m.sku,m.display_name FROM inventory i JOIN pharmacies p ON i.pharmacy_id=p.id JOIN products m ON i.product_id=m.id WHERE p.active ORDER BY p.code,m.sku')).rows as Stock[];
 const dist=Object.fromEntries((await c.query('SELECT * FROM distance_matrix')).rows.map(r=>[r.from_code+':'+r.to_code,r.distance_tenths]));const fees=(await c.query('SELECT * FROM settings')).rows[0];
 const result=optimize(input.items,stock,dist,fees,input.objective as Objective);
 if(!result.ranked.length)return json({fullyFulfilled:false,...result});
 const revision=stock.filter(s=>input.items.some(i=>i.sku===s.sku)).map(s=>({ph:s.pharmacy_id,product:s.product_id,version:s.version}));
 const quotes=[];for(const plan of result.ranked){const payload={...plan,items:input.items,objective:input.objective};const q=(await c.query("INSERT INTO quotes(patient_id,payload,revision,expires_at) VALUES($1,$2,$3,now()+interval '2 minutes') RETURNING id,expires_at,created_at",[u.id,JSON.stringify(payload),JSON.stringify(revision)])).rows[0];quotes.push({...plan,quoteId:q.id,expiresAt:q.expires_at,createdAt:q.created_at})}
 return json({fullyFulfilled:true,ranked:quotes,shortages:[]})
 }
 if(path.startsWith('plans/')&&method==='GET'){
 requireRole(u,'patient');const id=uuid.parse(path.split('/')[1]);const q=(await c.query('SELECT id,patient_id,payload,expires_at FROM quotes WHERE id=$1',[id])).rows[0];if(!q)throw new HttpError(404,'Quote not found');if(q.patient_id!==u.id)throw new HttpError(403,'Not your quote');if(new Date(q.expires_at)<=new Date())throw new HttpError(409,'Quote expired');return json(q)
 }
 if(path==='orders'&&method==='POST'){
 requireRole(u,'patient');const {quoteId,idempotencyKey}=z.object({quoteId:uuid,idempotencyKey:z.string().min(8).max(128)}).parse(body);
 const old=(await c.query('SELECT id FROM orders WHERE patient_id=$1 AND idempotency_key=$2',[u.id,idempotencyKey])).rows[0];if(old)return json(old);
 const q=(await c.query('SELECT * FROM quotes WHERE id=$1',[quoteId])).rows[0];if(!q)throw new HttpError(404,'Quote not found');if(q.patient_id!==u.id)throw new HttpError(403,'Not your quote');if(new Date(q.expires_at)<=new Date())throw new HttpError(409,'Quote expired. Recalculate.');
 if((await c.query('SELECT id FROM orders WHERE quote_id=$1',[quoteId])).rowCount)throw new HttpError(409,'Quote already used');
 for(const r of q.revision){const v=(await c.query('SELECT version FROM inventory WHERE pharmacy_id=$1 AND product_id=$2',[r.ph,r.product])).rows[0];if(!v||v.version!==r.version)throw new HttpError(409,'Stock or price changed. Recalculate.')}
 const plan=q.payload as Plan;const order=(await c.query("INSERT INTO orders(patient_id,quote_id,idempotency_key,status,payload) VALUES($1,$2,$3,'AWAITING_PHARMACIES',$4) RETURNING id",[u.id,quoteId,idempotencyKey,JSON.stringify(q.payload)])).rows[0];
 for(const ph of [...new Set(plan.allocations.map(a=>a.pharmacyId))]){
 const sub=(await c.query("INSERT INTO pharmacy_orders(order_id,pharmacy_id,status) VALUES($1,$2,'PENDING') RETURNING id",[order.id,ph])).rows[0];
 for(const a of plan.allocations.filter(a=>a.pharmacyId===ph)){await movement(c,ph,a.productId,u.id,order.id,'RESERVE',a.quantity);await c.query('INSERT INTO pharmacy_order_lines(pharmacy_order_id,product_id,qty,unit_price_paisa) VALUES($1,$2,$3,$4)',[sub.id,a.productId,a.quantity,a.unitPricePaisa]);await c.query("INSERT INTO inventory_holds(order_id,pharmacy_id,product_id,qty,status,expires_at) VALUES($1,$2,$3,$4,'ACTIVE',now()+interval '30 minutes')",[order.id,ph,a.productId,a.quantity])}
 }
 await event(c,order.id,u.id,'MASTER',null,'AWAITING_PHARMACIES','Demo stock reserved');return json(order,201)
 }
 if(path==='orders'&&method==='GET')return json(await getOrders(c,u));
 if(path.startsWith('orders/')&&method==='GET'){requireRole(u,'patient','admin');const id=uuid.parse(path.split('/')[1]);const order=(await getOrders(c,u,id))[0];if(!order)throw new HttpError(404,'Order not found');return json(order)}
 if(path==='pharmacy/orders'&&method==='GET'){requireRole(u,'pharmacy');return json(await getOrders(c,u))}
 if(path.startsWith('pharmacy/orders/')&&method==='PATCH'){
 requireRole(u,'pharmacy');const id=uuid.parse(path.split('/')[2]);const {action,reason}=z.object({action:z.enum(['CONFIRMED','REJECTED','READY']),reason:z.string().max(300).optional()}).parse(body);
 const sub=(await c.query('SELECT po.*,o.status AS master_status FROM pharmacy_orders po JOIN orders o ON o.id=po.order_id WHERE po.id=$1',[id])).rows[0];if(!sub)throw new HttpError(404,'Task not found');if(sub.pharmacy_id!==u.pharmacy_id)throw new HttpError(403,'Not your pharmacy task');
 if(sub.master_status==='CANCELED'||!((sub.status==='PENDING'&&['CONFIRMED','REJECTED'].includes(action))||(sub.status==='CONFIRMED'&&action==='READY')))throw new HttpError(409,'Invalid task transition');
 if(action==='REJECTED'&&!reason?.trim())throw new HttpError(400,'Provide a rejection reason');
 await c.query('UPDATE pharmacy_orders SET status=$2 WHERE id=$1',[id,action]);await event(c,sub.order_id,u.id,'PHARMACY',sub.status,action,reason||null);
 if(action==='REJECTED')await cancel(c,sub.order_id,u.id,reason!);else {const statuses=(await c.query('SELECT status FROM pharmacy_orders WHERE order_id=$1',[sub.order_id])).rows.map(s=>s.status);if(statuses.every(s=>s==='READY'))await changeMaster(c,sub.order_id,u.id,sub.master_status,'READY_FOR_PICKUP');else if(statuses.every(s=>['CONFIRMED','READY'].includes(s)))await changeMaster(c,sub.order_id,u.id,sub.master_status,'CONFIRMED')}
 return json({ok:true})
 }
 if(path.startsWith('admin/orders/')&&method==='PATCH'){
 requireRole(u,'admin');const id=uuid.parse(path.split('/')[2]);const {action}=z.object({action:z.enum(['PICKED_UP','DELIVERED','CANCELED'])}).parse(body);const o=(await c.query('SELECT * FROM orders WHERE id=$1',[id])).rows[0];if(!o)throw new HttpError(404,'Order not found');
 if(action==='CANCELED')await cancel(c,id,u.id,'Canceled by demo dispatcher');
 else if(action==='PICKED_UP'&&o.status==='READY_FOR_PICKUP'){const holds=(await c.query("SELECT * FROM inventory_holds WHERE order_id=$1 AND status='ACTIVE'",[id])).rows;for(const h of holds)await movement(c,h.pharmacy_id,h.product_id,u.id,id,'PICKUP',h.qty);await c.query("UPDATE inventory_holds SET status='COMMITTED' WHERE order_id=$1 AND status='ACTIVE'",[id]);await changeMaster(c,id,u.id,o.status,action)}
 else if(action==='DELIVERED'&&o.status==='PICKED_UP')await changeMaster(c,id,u.id,o.status,action);else throw new HttpError(409,'Invalid delivery transition');return json({ok:true})
 }
 if(path==='inventory'&&method==='GET'){requireRole(u,'pharmacy','admin');return json((await c.query('SELECT i.*,p.name,p.code,m.sku,m.display_name FROM inventory i JOIN pharmacies p ON p.id=i.pharmacy_id JOIN products m ON m.id=i.product_id '+(u.role==='pharmacy'?'WHERE i.pharmacy_id=$1':'')+' ORDER BY p.code,m.sku',u.role==='pharmacy'?[u.pharmacy_id]:[])).rows)}
 if(path==='inventory'&&method==='PATCH'){requireRole(u,'pharmacy');const x=z.object({productId:uuid,onHand:z.number().int().min(0).max(100000),pricePaisa:z.number().int().min(0).max(10000000)}).parse(body);await movement(c,u.pharmacy_id!,x.productId,u.id,null,'ADJUST',x.onHand,x.pricePaisa);return json({ok:true})}
 throw new HttpError(404,'Endpoint not found')
 })
 }catch(e){if(e instanceof HttpError)return json({error:e.message},e.status);if(e instanceof z.ZodError||e instanceof SyntaxError)return json({error:'Invalid request data'},400);console.error('MediLoop API error',e instanceof Error?e.message:'Unknown');return json({error:'Service unavailable. Check database setup or retry.'},500)}
}
export {handler as GET,handler as POST,handler as PATCH};
