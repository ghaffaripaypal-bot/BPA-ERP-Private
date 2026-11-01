import {financeMoney} from './finance-money.mjs';
import {displayDigits} from './display-format.mjs';

/** Informational preview only. Server validation and permission checks remain authoritative. */
export function financeTransactionPreview({direction,amount,account,previous,counterparty='',transactionDate='',independentLedger=false}) {
 const parsed=financeMoney(amount),valid=parsed.valid&&(direction==='debit'||direction==='credit');
 const directionLabel=direction==='debit'?'دریافت':direction==='credit'?'پرداخت':'';
 const sign=direction==='debit'?'+':direction==='credit'?'−':'';
 const amountText=valid?displayDigits(parsed.text.replace(/,/g,'٬')):'';
 const delta=valid?(direction==='debit'?parsed.value:-parsed.value):null;
 let projectedBalance=null;
 if(valid&&!independentLedger&&account?.id&&Number.isSafeInteger(account.balance)){
  let oldDelta=0,previousValid=true;
  if(previous&&(previous.status==='cancelled'||previous.cancelledAt))previousValid=false;
  if(previous&&previous.accountId===account.id){
   const {debit,credit}=previous;
   previousValid=previousValid&&Number.isSafeInteger(debit)&&Number.isSafeInteger(credit)&&debit>=0&&credit>=0&&((debit>0&&credit===0)||(credit>0&&debit===0));
   if(previousValid)oldDelta=debit-credit;
  }
  if(previousValid){
   // Calculate exactly before conversion; even a safe final result can have unsafe intermediates.
   const projected=BigInt(account.balance)-BigInt(oldDelta)+BigInt(delta);
   if(projected>=BigInt(Number.MIN_SAFE_INTEGER)&&projected<=BigInt(Number.MAX_SAFE_INTEGER))projectedBalance=Number(projected);
  }
 }
 return {valid,amount:valid?parsed.value:null,delta,directionLabel,sign,signedAmount:valid?sign+amountText:'',
  submitLabel:valid?`ثبت ${directionLabel} ${amountText} ریال`:'ثبت گردش',
  accountName:account?.name||'',counterparty,transactionDate,projectedBalance,negativeBalance:projectedBalance!==null&&projectedBalance<0};
}
