import type {PoolClient} from 'pg';
export class HttpError extends Error{constructor(public status:number,message:string){super(message)}}
export type User={id:string;email:string;role:'patient'|'pharmacy'|'admin';pharmacy_id:string|null}
export function requireRole(u:User,...roles:User['role'][]){if(!roles.includes(u.role))throw new HttpError(403,'You do not have access to this action')}
export async function event(c:PoolClient,id:string,actor:string|null,type:string,before:string|null,after:string,reason:string|null=null){await c.query('INSERT INTO order_events(order_id,actor_id,event_type,previous_state,new_state,reason) VALUES($1,$2,$3,$4,$5,$6)',[id,actor,type,before,after,reason])}
export async function movement(c:PoolClient,ph:string,product:string,actor:string|null,order:string|null,kind:string,qty:number,price?:number){
 const before=(await c.query('SELECT * FROM inventory WHERE pharmacy_id=$1 AND product_id=$2 FOR UPDATE',[ph,product])).rows[0];if(!before)throw new HttpError(404,'Inventory not found');
 let on=before.on_hand_qty,res=before.reserved_qty,p=before.unit_price_paisa;
 if(kind==='RESERVE')res+=qty;else if(kind==='RELEASE'||kind==='EXPIRE')res-=qty;else if(kind==='PICKUP'){res-=qty;on-=qty}else if(kind==='ADJUST'){on=qty;p=price!}
 if(res<0||on<res||p<0)throw new HttpError(409,'Inventory conflict: recalculate or adjust above reserved quantity');
 const after=(await c.query('UPDATE inventory SET on_hand_qty=$3,reserved_qty=$4,unit_price_paisa=$5,version=version+1,updated_at=now() WHERE pharmacy_id=$1 AND product_id=$2 RETURNING *',[ph,product,on,res,p])).rows[0];
 await c.query('INSERT INTO inventory_movements(pharmacy_id,product_id,actor_id,order_id,kind,before_value,after_value) VALUES($1,$2,$3,$4,$5,$6,$7)',[ph,product,actor,order,kind,JSON.stringify(before),JSON.stringify(after)]);
}
export async function changeMaster(c:PoolClient,id:string,actor:string|null,previous:string,next:string,reason:string|null=null){if(previous===next)return;await c.query('UPDATE orders SET status=$2,updated_at=now() WHERE id=$1',[id,next]);await event(c,id,actor,'MASTER',previous,next,reason)}
export async function cancel(c:PoolClient,id:string,actor:string|null,reason:string,expired=false){
 const o=(await c.query('SELECT * FROM orders WHERE id=$1 FOR UPDATE',[id])).rows[0];
 if(!o||!['AWAITING_PHARMACIES','CONFIRMED','READY_FOR_PICKUP'].includes(o.status))throw new HttpError(409,'Order cannot be canceled');
 const holds=(await c.query("SELECT * FROM inventory_holds WHERE order_id=$1 AND status='ACTIVE'",[id])).rows;
 for(const h of holds)await movement(c,h.pharmacy_id,h.product_id,actor,id,expired?'EXPIRE':'RELEASE',h.qty);
 await c.query("UPDATE inventory_holds SET status=$2 WHERE order_id=$1 AND status='ACTIVE'",[id,expired?'EXPIRED':'RELEASED']);await changeMaster(c,id,actor,o.status,'CANCELED',reason);
}
export async function expire(c:PoolClient){const r=await c.query("SELECT DISTINCT o.id FROM orders o JOIN inventory_holds h ON h.order_id=o.id WHERE o.status='AWAITING_PHARMACIES' AND h.status='ACTIVE' AND h.expires_at<=now()");for(const o of r.rows)await cancel(c,o.id,null,'Confirmation window expired',true)}
export async function getOrders(c:PoolClient,u:User,id?:string){
 const values:string[]=[];let where='TRUE';
 if(u.role==='patient'){values.push(u.id);where='o.patient_id=$1'}else if(u.role==='pharmacy'){values.push(u.pharmacy_id!);where='EXISTS(SELECT 1 FROM pharmacy_orders po WHERE po.order_id=o.id AND po.pharmacy_id=$1)'}
 if(id){values.push(id);where+=' AND o.id=$'+values.length}
 const rows=(await c.query('SELECT o.id,o.status,o.payload,o.created_at,o.updated_at FROM orders o WHERE '+where+' ORDER BY created_at DESC LIMIT 100',values)).rows;
 for(const o of rows){
 const args=[o.id];let cond='po.order_id=$1';if(u.role==='pharmacy'){args.push(u.pharmacy_id!);cond+=' AND po.pharmacy_id=$2';delete o.payload}
 o.suborders=(await c.query('SELECT po.id,po.status,p.name,p.code FROM pharmacy_orders po JOIN pharmacies p ON p.id=po.pharmacy_id WHERE '+cond+' ORDER BY p.code',args)).rows;
 for(const sub of o.suborders)sub.lines=(await c.query('SELECT l.qty,l.unit_price_paisa,p.sku,p.display_name FROM pharmacy_order_lines l JOIN products p ON p.id=l.product_id WHERE l.pharmacy_order_id=$1',[sub.id])).rows;
 o.events=u.role==='pharmacy'?[]:(await c.query('SELECT e.event_type,e.previous_state,e.new_state,e.reason,e.created_at,COALESCE(u.role,\'system\') AS actor FROM order_events e LEFT JOIN users u ON u.id=e.actor_id WHERE order_id=$1 ORDER BY e.created_at,e.id',[o.id])).rows;
 }return rows
}
