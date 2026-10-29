// Fair read-operation/exclusive-snapshot barrier. A queued snapshot cannot starve.
export class OperationBarrier {
 constructor(){this.active=0;this.writer=false;this.queue=[];}
 pump(){
  if(this.writer)return;
  while(this.queue.length){
   const entry=this.queue[0];
   if(entry.exclusive){if(this.active)return;this.queue.shift();this.writer=true;entry.resolve(()=>{this.writer=false;this.pump();});return;}
   this.queue.shift();this.active++;entry.resolve(()=>{this.active--;this.pump();});
  }
 }
 async execute(task,exclusive){const release=await new Promise(resolve=>{this.queue.push({exclusive,resolve});this.pump();});try{return await task();}finally{release();}}
 run(task){return this.execute(task,false);}
 exclusive(task){return this.execute(task,true);}
}
