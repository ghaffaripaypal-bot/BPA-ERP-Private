import {createRoot} from 'react-dom/client';
import {InventoryAdjustmentsView} from '../../app/components/workspaces/InventoryAdjustmentsView';
import '../../app/globals.css';
createRoot(document.getElementById('root')!).render(<InventoryAdjustmentsView userId="fixture-manager"/>);
