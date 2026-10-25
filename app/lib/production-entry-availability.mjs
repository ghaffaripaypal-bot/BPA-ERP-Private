// The caller supplies only orders already visible to the current account.
// Catalog visibility never grants permission to declare unplanned production.
import {isReadyProduct} from './ready-product-identity.mjs';
export function productionEntryAvailability(products, orders) {
  const availableOrders = orders.filter(order => order.status === 'released');
  const names = new Set(availableOrders.map(order => order.productName));
  return {
    availableOrders,
    unavailableProducts: products.filter(product => Boolean(product.isActive) && !isReadyProduct(product) && !names.has(product.name)),
  };
}
