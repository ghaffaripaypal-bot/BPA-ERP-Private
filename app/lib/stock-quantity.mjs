// Roll-based BOM quantities can be smaller than 0.001. Keep physical needs
// visible above the stock engine's 1e-7 tolerance without rounding to zero.
const stockQuantityFormatter=new Intl.NumberFormat('fa-IR',{maximumFractionDigits:8});
export const formatStockQuantity=value=>stockQuantityFormatter.format(value);
