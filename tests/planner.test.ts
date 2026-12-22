import {describe,it,expect} from 'vitest';
import {optimize,Stock} from '../src/planner';
const s=(code:string,sku:string,qty:number,price:number,res=0):Stock=>({pharmacy_id:code,code,name:'Pharmacy '+code,product_id:sku,sku,display_name:sku,on_hand_qty:qty,reserved_qty:res,unit_price_paisa:price,version:1});
const req=[{sku:'A',quantity:10},{sku:'B',quantity:15},{sku:'C',quantity:10}];
const stock=[s('A','A',20,500),s('B','B',30,800),s('A','C',20,1000),s('B','C',15,1200)];
const dist={'DEPOT:A':12,'A:B':28,'B:CUSTOMER-1':30,'DEPOT:B':30,'B:A':28,'A:CUSTOMER-1':50};
const fees={base_fee:4000,per_km_fee:1200,extra_pickup_fee:1500};
describe('SmartFulfill',()=>{
it('reproduces the SRS Tk 409 quote',()=>{const p=optimize(req,stock,dist,fees,'LOWEST_TOTAL_COST').ranked[0];expect(p.medicineSubtotalPaisa).toBe(27000);expect(p.distanceTenths).toBe(70);expect(p.deliveryPaisa).toBe(13900);expect(p.grandTotalPaisa).toBe(40900);expect(p.route).toEqual(['DEPOT','A','B','CUSTOMER-1'])});
it('reports a shortage and refuses checkout when B is unavailable',()=>{const p=optimize(req,stock.filter(s=>s.sku!=='B'),dist,fees,'LOWEST_TOTAL_COST');expect(p.ranked).toEqual([]);expect(p.shortages).toEqual([{sku:'B',missing:15}])});
it('deducts active reservations',()=>{const p=optimize(req,[...stock.filter(s=>s.sku!=='B'),s('B','B',30,800,20)],dist,fees,'LOWEST_TOTAL_COST');expect(p.shortages[0].missing).toBe(5)});
it('splits exact SKU across suppliers',()=>{const p=optimize([{sku:'A',quantity:12}],[s('A','A',7,500),s('B','A',8,700)],dist,fees,'LOWEST_TOTAL_COST').ranked[0];expect(p.allocations.map(a=>a.quantity)).toEqual([7,5])});
it('uses deterministic tie break',()=>{const p=optimize(req,stock,dist,fees,'LOWEST_TOTAL_COST');expect(optimize(req,[...stock].reverse(),dist,fees,'LOWEST_TOTAL_COST')).toEqual(p)});
it('fewest stops can trade cost for convenience',()=>{const x=[s('A','A',12,5000),s('A','B',12,5000),s('B','A',12,100),s('C','B',12,100)];const d={...dist,'DEPOT:C':10,'C:CUSTOMER-1':10,'B:C':10,'C:B':10};const items=[{sku:'A',quantity:2},{sku:'B',quantity:2}];expect(optimize(items,x,d,fees,'FEWEST_PHARMACIES').ranked[0].pickupCount).toBe(1);expect(optimize(items,x,d,fees,'LOWEST_TOTAL_COST').ranked[0].pickupCount).toBe(2)});
});
