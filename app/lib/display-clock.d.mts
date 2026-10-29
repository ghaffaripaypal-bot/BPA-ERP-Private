export type ClockReading={epochMs:number;status:'fresh'|'stale'|'device';source:'http-date'|'device';sampledAtUtc:string|null;sampleAgeMs:number|null;uncertaintyMs:number|null;reason:string|null};
export type DisplayClockSample={startMono:number;endMono:number;sequence:number;epoch:number;date?:string|null;cacheControl?:string|null;age?:string|null;cacheStatus?:string|null};
export type DisplayClock={read():ClockReading;beginSample():Omit<DisplayClockSample,'endMono'>;finishSample(sample:Omit<DisplayClockSample,'endMono'>):DisplayClockSample;observe(sample:DisplayClockSample|null):boolean;markUncertain(reason:string):void;reset():void};
export function createDisplayClock(options?:{monotonicNow?:()=>number;wallNow?:()=>number;maxRttMs?:number;maxAgeMs?:number}):DisplayClock;
export function observeDisplayFetch(fetcher:typeof fetch,clock:DisplayClock,options:{origin:string;allowPath:(path:string)=>boolean;allowUnauthorized?:boolean;onSample?:(sample:DisplayClockSample)=>void}):typeof fetch;
export function bindDisplayClockLifecycle(clock:DisplayClock,environment:{window:Window;document:Document}):()=>void;
export function displayClockLabel(reading:Pick<ClockReading,'status'>):string;
