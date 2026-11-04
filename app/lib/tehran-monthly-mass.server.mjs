// Server-only report evidence. This is not an operational BOM and is never
// imported by a client component, a migration, a stock writer or an MRP path.
import packet from '../server-data/tehran-monthly-material-mass.json' with {type:'json'};
import {readyProducts} from './ready-product-packaging-policy.mjs';
export const massReferences=packet.definitions.map(reference=>({...reference,
 approvedProductNames:readyProducts.filter(product=>product.code===reference.productCode).map(product=>product.name)}));
