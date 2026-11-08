// Inventory maintenance is a separately authorized owner operation.
export const isAssemblyMaintenanceOwner = user => user?.id === 'usr-milad-zamani';
