import Database from 'better-sqlite3';
const parameter=value=>{
 if(value===null||typeof value==='string'||typeof value==='bigint'||Buffer.isBuffer(value))return value;
 if(typeof value==='number'&&Number.isFinite(value))return value;
 if(typeof value==='boolean')return Number(value);
 if(value instanceof ArrayBuffer)return Buffer.from(value);
 if(ArrayBuffer.isView(value))return Buffer.from(value.buffer,value.byteOffset,value.byteLength);
 throw Error('SQLITE_BIND_VALUE_INVALID');
};
export class SqliteBinding {
 constructor(file,{readonly=false}={}){
  this.database=new Database(file,{readonly,fileMustExist:readonly,timeout:10000});
  this.database.pragma('foreign_keys=ON');
  if(!readonly){this.database.pragma('journal_mode=WAL');this.database.pragma('synchronous=FULL');this.database.pragma('wal_autocheckpoint=500');}
 }
 prepare(sql){return new BoundStatement(this,sql);}
 async batch(statements){
  // Every operation is synchronous inside one transaction: no event-loop gaps.
  return this.database.transaction(()=>statements.map(statement=>{
   if(!(statement instanceof BoundStatement)||statement.binding!==this)throw Error('SQLITE_BATCH_BINDING_INVALID');
   return statement.execute();
  })).immediate();
 }
 async exec(sql){const at=performance.now();this.database.exec(sql);return {count:sql.split(';').filter(s=>s.trim()).length,duration:performance.now()-at};}
 // A separate read transaction pins one WAL snapshot while the JSON upload applies
 // backpressure; ordinary writers keep using the original connection.
 async withBackupReader(work){
  const reader=new SqliteBinding(this.database.memory?this.database.serialize():this.database.name,{readonly:true});
  try{reader.database.exec('BEGIN');return await work(reader);}finally{reader.close();}
 }
 *iterateBackupRows(table){
  if(!/^[a-zA-Z_][a-zA-Z_0-9]*$/.test(table))throw Error('BACKUP_TABLE_INVALID');
  yield* this.database.prepare(`SELECT * FROM "${table}"`).iterate();
 }
 async snapshot(file){await this.database.backup(file);}
 close(){this.database.close();}
}
class BoundStatement {
 constructor(binding,sql,values=[]){this.binding=binding;this.sql=sql;this.values=values;}
 bind(...values){return new BoundStatement(this.binding,this.sql,values.map(parameter));}
 execute(){
  const at=performance.now(),db=this.binding.database,statement=db.prepare(this.sql);
  let results=[],changes=0,lastRowId=0;
  if(statement.reader)results=statement.all(...this.values);
  else {const result=statement.run(...this.values);changes=Number(result.changes);lastRowId=Number(result.lastInsertRowid);}
  // RETURNING writes are readers; changes() is read only after a write statement.
  if(statement.reader&&/^\s*(?:INSERT|UPDATE|DELETE|REPLACE)\b/i.test(this.sql)){
   const info=db.prepare('SELECT changes() changes,last_insert_rowid() lastRowId').get();changes=Number(info.changes);lastRowId=Number(info.lastRowId);
  }
  return {success:true,results,meta:{changes,last_row_id:lastRowId,duration:performance.now()-at,rows_read:results.length,rows_written:changes,changed_db:changes>0}};
 }
 async run(){return this.execute();}
 async all(){return this.execute();}
 async first(column){const result=this.execute().results[0];if(!result)return null;if(column!==undefined){if(!(column in result))throw Error('SQLITE_COLUMN_MISSING');return result[column];}return result;}
 async raw(options={}){
  const statement=this.binding.database.prepare(this.sql),columns=statement.columns().map(c=>c.name);
  const rows=statement.raw().all(...this.values);return options.columnNames?[columns,...rows]:rows;
 }
}
