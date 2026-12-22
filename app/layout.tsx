import './globals.css';
import './intelligence.css';

import type {Metadata} from 'next';
export const metadata:Metadata={title:'MediLoop RESCUE | Smart pharmacy coordination',description:'Academic simulation of smart multi-pharmacy fulfillment.'};
export default function Layout({children}:{children:React.ReactNode}){return <html lang="en"><body>{children}</body></html>}
