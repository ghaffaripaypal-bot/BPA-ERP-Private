// The same three warehouse identities keep their stock and Lots when their code
// changes. HPA can identify a finished product once the component has its EC code.
// Evidence: docs/operations/cleanroom-reconciliation-2026-10-17.md and the QC catalog audit.
const clips = [
 {moldCode:'CM01',catalogItemId:'CAT-6F8CE2D3-F',legacyCode:'HPA-M',partCode:'EC001'},
 {moldCode:'CM04',catalogItemId:'CAT-1C49E196-B',legacyCode:'HPA-L',partCode:'EC002'},
 {moldCode:'CM07',catalogItemId:'CAT-34145F52-F',legacyCode:'HPA-XL',partCode:'EC003'},
];

export const injectionClipByMold = moldCode => clips.find(clip => clip.moldCode === moldCode);
export const injectionClipByCatalogId = id => clips.find(clip => clip.catalogItemId === id);
export const injectionClipByCode = code => clips.find(clip => code === clip.legacyCode || code === clip.partCode);
export const matchesInjectionClip = (clip, item) => item?.id === clip.catalogItemId
 && (item.code === clip.legacyCode || item.code === clip.partCode);

// This finalized Large inventory identity keeps its legacy warehouse code.
export const isLargeFinishedClipCatalog = item => item.id === 'CAT-a9a859e2-4' || item.code === 'ITM-4E2B5743';
