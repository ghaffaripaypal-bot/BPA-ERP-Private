export function MonthlyRecordValue({value,records}:{value:number;records?:number}){
 return records===0?<span className="muted">ثبت نشده</span>:<>{Number(value||0).toLocaleString('fa-IR')}</>;
}
