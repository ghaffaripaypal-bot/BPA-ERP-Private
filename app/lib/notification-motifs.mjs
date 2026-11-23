export const notificationMotifs=[
 {id:'glass',name:'زنگ شیشه‌ای',description:'دو زنگ روشن و کشیده',duration:1.42,
  notes:[[0,659.25,0.72],[0.34,880,1.08]],partials:[[1,1],[2.01,0.20],[3.96,0.06]],attack:0.012,decay:2.8},
 {id:'marimba',name:'ماریمبا',description:'سه ضربهٔ گرم و پی‌درپی',duration:1.29,
  notes:[[0,392,0.46],[0.23,493.88,0.48],[0.51,587.33,0.78]],partials:[[1,1],[3,0.22],[4.02,0.10]],attack:0.009,decay:4.0},
 {id:'piano',name:'پیانوی آرام',description:'آکورد نرم با پایان بم',duration:1.72,
  notes:[[0,523.25,0.78],[0.035,659.25,0.77],[0.57,392,1.15]],partials:[[1,0.84],[2,0.22],[3,0.12],[4,0.035]],attack:0.026,decay:2.7},
];
export const defaultMotif=notificationMotifs[0].id;
export function motifById(id){return notificationMotifs.find(motif=>motif.id===id)||notificationMotifs[0];}

// Render the entire phrase as a single voice. Its attack and release start and
// end at zero. Peak normalization preserves headroom even for simultaneous notes.
export function renderMotif(id,rate=24000){
 const motif=motifById(id),samples=new Float32Array(Math.ceil(motif.duration*rate));
 for(const [offset,frequency,duration] of motif.notes){
  const start=Math.round(offset*rate),length=Math.min(samples.length-start,Math.round(duration*rate));
  for(let index=0;index<length;index++){
   const time=index/rate,phase=2*Math.PI*frequency*time;
   const envelope=Math.min(1,time/motif.attack)*Math.exp(-motif.decay*time/duration)*Math.min(1,(length-index-1)/(rate*0.09));
   let voice=0;
   for(const [ratio,level] of motif.partials)voice+=level*Math.sin(phase*ratio)*Math.exp(-(ratio-1)*time*1.2);
   samples[start+index]+=voice*envelope;
  }
 }
 let peak=0;for(const sample of samples)peak=Math.max(peak,Math.abs(sample));
 const gain=0.57/peak;
 for(let i=0;i<samples.length;i++)samples[i]*=gain;
 return samples;
}
