export type RequestItem={sku:string;quantity:number}
export type Stock={pharmacy_id:string;code:string;name:string;product_id:string;sku:string;display_name:string;on_hand_qty:number;reserved_qty:number;unit_price_paisa:number;version:number}
export type Allocation={pharmacyId:string;code:string;pharmacy:string;productId:string;sku:string;name:string;quantity:number;unitPricePaisa:number;available:number;version:number}
export type Plan={allocations:Allocation[];route:string[];distanceTenths:number;medicineSubtotalPaisa:number;baseFeePaisa:number;distanceFeePaisa:number;extraPickupFeePaisa:number;deliveryPaisa:number;grandTotalPaisa:number;pickupCount:number}
export type Objective='LOWEST_TOTAL_COST'|'FEWEST_PHARMACIES';
export function permutations<T>(a:T[]):T[][]{return a.length===0?[[]]:a.flatMap((x,i)=>permutations(a.filter((_,j)=>j!==i)).map(y=>[x,...y]))}
export function optimize(items:RequestItem[],stock:Stock[],dist:Record<string,number>,fees:{base_fee:number;per_km_fee:number;extra_pickup_fee:number},objective:Objective){
const codes=[...new Set(stock.map(s=>s.code))].sort();
if(codes.length>6)throw Error('Demo supports at most six pharmacies');
const plans=new Map<string,Plan>();
for(let mask=1;mask<1<<codes.length;mask++){
 const subset=codes.filter((_,i)=>mask&(1<<i));if(subset.length>3)continue;
 const allocations:Allocation[]=[];let valid=true;
 for(const item of items){
 let left=item.quantity;
 for(const s of stock.filter(s=>s.sku===item.sku&&subset.includes(s.code)).sort((a,b)=>a.unit_price_paisa-b.unit_price_paisa||a.code.localeCompare(b.code))){
 const quantity=Math.min(left,s.on_hand_qty-s.reserved_qty);if(quantity<=0)continue;
 allocations.push({pharmacyId:s.pharmacy_id,code:s.code,pharmacy:s.name,productId:s.product_id,sku:s.sku,name:s.display_name,quantity,unitPricePaisa:s.unit_price_paisa,available:s.on_hand_qty-s.reserved_qty,version:s.version});left-=quantity;if(!left)break;
 }if(left){valid=false;break}
 }
 if(!valid)continue;
 const used=[...new Set(allocations.map(a=>a.code))].sort();
 let route:string[]=[];let distanceTenths=Infinity;
 for(const stops of permutations(used)){const r=['DEPOT',...stops,'CUSTOMER-1'];const d=r.slice(1).reduce((sum,b,i)=>sum+(dist[r[i]+':'+b]??Infinity),0);if(d<distanceTenths){route=r;distanceTenths=d}}
 if(!Number.isFinite(distanceTenths))continue;
 const medicineSubtotalPaisa=allocations.reduce((s,a)=>s+a.quantity*a.unitPricePaisa,0),baseFeePaisa=fees.base_fee,distanceFeePaisa=Math.round(fees.per_km_fee*distanceTenths/10),extraPickupFeePaisa=fees.extra_pickup_fee*Math.max(0,used.length-1),deliveryPaisa=baseFeePaisa+distanceFeePaisa+extraPickupFeePaisa;
 const plan={allocations,route,distanceTenths,medicineSubtotalPaisa,baseFeePaisa,distanceFeePaisa,extraPickupFeePaisa,deliveryPaisa,grandTotalPaisa:medicineSubtotalPaisa+deliveryPaisa,pickupCount:used.length};
 plans.set(used.join(','),plan);
}
const ranked=[...plans.values()].sort((a,b)=> (objective==='FEWEST_PHARMACIES'?a.pickupCount-b.pickupCount:0)||a.grandTotalPaisa-b.grandTotalPaisa||a.pickupCount-b.pickupCount||a.distanceTenths-b.distanceTenths||a.route.join().localeCompare(b.route.join()));
const shortages=items.map(item=>({sku:item.sku,missing:Math.max(0,item.quantity-stock.filter(s=>s.sku===item.sku).reduce((sum,s)=>sum+s.on_hand_qty-s.reserved_qty,0))})).filter(s=>s.missing);
return {ranked,shortages,reason:ranked.length?null:shortages.length?'Insufficient available stock':'No complete route within the three-pickup limit'};
}
