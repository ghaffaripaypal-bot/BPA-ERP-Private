import {assemblyModuleFamily} from './assembly-module-eligibility.mjs';
import {normalizeModuleText} from './module-context.mjs';
import {isSharedTrocar} from './production-activity.mjs';
import {isLabelAttachmentModule,READY_PACKAGING_STATISTICS_MODULE} from './ready-packaging-statistics.mjs';

const valvePressStages=[
 {source:'پیش تولید ولو یک تکه',label:'پرس ولو یک‌تکه'},
 {source:'پیش تولید ولو 4 تکه',label:'پرس ولو چهارتکه'},
];
export function hasValvePressStatistics(productName){
 const name=normalizeModuleText(productName);
 return assemblyModuleFamily(name)==='trocar'&&(/(?:^|\D)(?:10|12)(?:\D|$)/.test(name)||/اپتیک|optic/i.test(name));
}
export function isAssemblyStatisticsObservation(productName,moduleName){
 if(isLabelAttachmentModule(moduleName))return Boolean(productName)&&!isSharedTrocar(productName);
 if(moduleName===READY_PACKAGING_STATISTICS_MODULE)return Boolean(assemblyModuleFamily(productName))&&!isSharedTrocar(productName);
 return hasValvePressStatistics(productName)&&valvePressStages.some(stage=>stage.label===moduleName);
}
export function assemblyStatisticsObservations(productName,definitions,{includePackaging=true}={}){
 if(!definitions.length)return [];
 const routes=[];
 if(includePackaging&&isAssemblyStatisticsObservation(productName,READY_PACKAGING_STATISTICS_MODULE)){
  routes.push({label:READY_PACKAGING_STATISTICS_MODULE,title:READY_PACKAGING_STATISTICS_MODULE,group:'packaging',parts:[],observationOnly:true});
 }
 if(hasValvePressStatistics(productName)){
  for(const {source,label} of valvePressStages){
   if(definitions.some(module=>module.name===source))routes.push({label,title:label,group:'main',parts:[],observationOnly:true});
  }
 }
 return routes;
}
