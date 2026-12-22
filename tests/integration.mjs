import assert from 'node:assert/strict';
const base=process.env.TEST_URL||'http://127.0.0.1:3005';
const password=process.env.DEMO_PASSWORD;if(!password)throw Error('Set DEMO_PASSWORD for seeded isolated demo');
async function request(path,method='GET',body,cookie,expected=200){const r=await fetch(base+'/api/'+path,{method,headers:{'content-type':'application/json',...(cookie?{cookie}:{})},...(body?{body:JSON.stringify(body)}:{})});const data=await r.json();assert.equal(r.status,expected,JSON.stringify(data));return {data,cookie:r.headers.get('set-cookie')?.split(';')[0]}}
async function login(name){return (await request('login','POST',{email:name+'@mediloop.demo',password})).cookie}
const customer=await login('patient'),a=await login('pharmacya'),b=await login('pharmacyb'),admin=await login('admin');
const req={items:[{sku:'DEMO-A',quantity:10},{sku:'DEMO-B',quantity:15},{sku:'DEMO-C',quantity:10}],objective:'LOWEST_TOTAL_COST'};
const plan=(await request('plans','POST',req,customer)).data.ranked[0];assert.equal(plan.grandTotalPaisa,40900);
const body={quoteId:plan.quoteId,idempotencyKey:crypto.randomUUID()};
const order=(await request('orders','POST',body,customer,201)).data;assert.equal((await request('orders','POST',body,customer)).data.id,order.id);
const detail=(await request('orders/'+order.id,'GET',null,customer)).data;assert.equal(detail.suborders.length,2);
const [ta,tb]=detail.suborders;
await request('pharmacy/orders/'+tb.id,'PATCH',{action:'CONFIRMED'},a,403);
await request('admin/orders/'+order.id,'PATCH',{action:'DELIVERED'},admin,409);
for(const [c,task] of [[a,ta],[b,tb]]){await request('pharmacy/orders/'+task.id,'PATCH',{action:'CONFIRMED'},c);await request('pharmacy/orders/'+task.id,'PATCH',{action:'READY'},c)}
await request('admin/orders/'+order.id,'PATCH',{action:'PICKED_UP'},admin);await request('admin/orders/'+order.id,'PATCH',{action:'DELIVERED'},admin);
assert.equal((await request('orders/'+order.id,'GET',null,customer)).data.status,'DELIVERED');
const inv=(await request('inventory','GET',null,a)).data.find(x=>x.sku==='DEMO-A');assert.equal(inv.on_hand_qty,10);assert.equal(inv.reserved_qty,0);
const p2=(await request('plans','POST',req,customer)).data.ranked[0];await request('inventory','PATCH',{productId:inv.product_id,onHand:10,pricePaisa:501},a);
await request('orders','POST',{quoteId:p2.quoteId,idempotencyKey:crypto.randomUUID()},customer,409);
const p3=(await request('plans','POST',req,customer)).data.ranked[0];const o3=(await request('orders','POST',{quoteId:p3.quoteId,idempotencyKey:crypto.randomUUID()},customer,201)).data;const sub=(await request('orders/'+o3.id,'GET',null,customer)).data.suborders;await request('pharmacy/orders/'+sub[1].id,'PATCH',{action:'REJECTED',reason:'Demo rejection'},b);assert.equal((await request('orders/'+o3.id,'GET',null,customer)).data.status,'CANCELED');assert.equal((await request('inventory','GET',null,a)).data.find(x=>x.sku==='DEMO-A').reserved_qty,0);
console.log('PASS: Tk409, idempotency, ownership, transition protection, delivery, stock commit, stale quote, rejection and release');
const customer2=await login('patient2');
const raceReq={items:[{sku:'DEMO-A',quantity:10}],objective:'LOWEST_TOTAL_COST'};
const [r1,r2]=await Promise.all([request('plans','POST',raceReq,customer),request('plans','POST',raceReq,customer2)]);
const race=await Promise.all([customer,customer2].map((cookie,i)=>fetch(base+'/api/orders',{method:'POST',headers:{'content-type':'application/json',cookie},body:JSON.stringify({quoteId:[r1,r2][i].data.ranked[0].quoteId,idempotencyKey:crypto.randomUUID()})})));
assert.deepEqual(race.map(r=>r.status).sort(),[201,409]);assert.equal((await request('inventory','GET',null,a)).data.find(x=>x.sku==='DEMO-A').reserved_qty,10);
console.log('PASS: concurrent checkout cannot oversell');
