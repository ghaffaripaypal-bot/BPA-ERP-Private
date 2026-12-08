import {exactQuantityDifference, exactQuantitySum, purchaseReceiptOriginalLines} from './purchase-receipts.mjs';

export const receiptDiscrepancyNoteAction = 'receipt-discrepancy-note';
export const receiptDiscrepancyNoteLimit = 2000;

const noteKey = (requestId, receiptId, lineId) => JSON.stringify([requestId, receiptId, lineId]);
const noteData = "CASE WHEN json_valid(after_data) THEN after_data ELSE '{}' END";
const noteScope = `action=? AND purchase_request_id=?
  AND json_extract(${noteData},'$.receiptId')=? AND json_extract(${noteData},'$.lineId')=?`;

export async function readPurchaseReceiptDiscrepancies(db, requests, userId, canBuy) {
 const owned = canBuy ? requests.filter(request =>
  request.buyerUserId === userId && request.receiptState?.receipts.length) : [];
 if (!owned.length) return;

 const {results} = await db.prepare(`SELECT purchase_request_id AS requestId,
   json_extract(${noteData},'$.receiptId') AS receiptId, json_extract(${noteData},'$.lineId') AS lineId,
   json_extract(${noteData},'$.revision') AS revision, comment, created_by_name AS author, created_at AS createdAt
  FROM purchase_request_history WHERE action=? AND purchase_request_id IN (SELECT value FROM json_each(?))
  ORDER BY revision DESC`).bind(receiptDiscrepancyNoteAction, JSON.stringify(owned.map(request => request.id))).all();
 const latestNotes = new Map();
 for (const {requestId, receiptId, lineId, ...note} of results) {
  const key = noteKey(requestId, receiptId, lineId);
  if (!latestNotes.has(key) && Number.isSafeInteger(note.revision) && note.revision > 0) latestNotes.set(key, note);
 }

 for (const request of owned) {
  const items = purchaseReceiptOriginalLines(request.items);
  const purchased = new Map(request.receiptState.lines.map(line => [line.lineId, line.purchasedQuantityText]));
  const totals = new Map();
  for (const [index, receipt] of request.receiptState.receipts.entries()) {
   const received = new Map(receipt.lines.map(line => [line.requestLineId, line.quantityText]));
   receipt.discrepancies = [];
   for (const {lineId, itemName, unit} of items) {
    // Include an omitted item on the first receipt. Subsequent receipts only
    // establish a new discrepancy for items whose received quantity changed.
    if (index > 0 && !received.has(lineId)) continue;
    const receiptQuantityText = received.get(lineId) ?? '0';
    const receivedQuantityText = exactQuantitySum([totals.get(lineId) ?? '0', receiptQuantityText]);
    totals.set(lineId, receivedQuantityText);
    const purchasedQuantityText = purchased.get(lineId);
    const differenceText = exactQuantityDifference(receivedQuantityText, purchasedQuantityText);
    if (differenceText === '0') continue;
    receipt.discrepancies.push({
     lineId, itemName, unit, purchasedQuantityText, receiptQuantityText, receivedQuantityText, differenceText,
     note: latestNotes.get(noteKey(request.id, receipt.id, lineId)) ?? null,
    });
   }
  }
 }
}

export function purchaseReceiptDiscrepancyNoteStatements(db, {request, receipt, discrepancy, comment, user}) {
 const {note, ...quantities} = discrepancy;
 const revision = note?.revision ?? 0;
 const evidence = {receiptId:receipt.id, ...quantities};
 return [
  db.prepare(`SELECT CASE WHEN EXISTS (
    SELECT 1 FROM purchase_requests WHERE id=? AND buyer_user_id=? AND items=? AND receipt_tracking_version=1
   ) AND COALESCE((
    SELECT MAX(json_extract(${noteData},'$.revision')) FROM purchase_request_history WHERE ${noteScope}
   ),0)=? THEN 1 ELSE json('STOCK_TRANSACTION_CONFLICT') END`)
   .bind(request.id, user.id, request.items, receiptDiscrepancyNoteAction, request.id, receipt.id, discrepancy.lineId, revision),
  db.prepare(`INSERT INTO purchase_request_history
   (id,purchase_request_id,request_no,action,comment,before_data,after_data,created_by_user_id,created_by_name)
   VALUES(?,?,?,?,?,?,?,?,?)`)
   .bind(`PRH-${crypto.randomUUID()}`, request.id, request.requestNo, receiptDiscrepancyNoteAction, comment,
    JSON.stringify({...evidence, revision, comment:note?.comment ?? ''}),
    JSON.stringify({...evidence, revision:revision+1, comment}), user.id, user.displayName),
 ];
}
