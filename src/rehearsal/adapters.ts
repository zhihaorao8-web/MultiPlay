// Synthetic protocols only. No executable names, secrets, or network endpoints.
import { platforms } from '../contracts.js';

interface SimulationAdapter {
  upload:string;
  preview:string;
  page:string;
  styleReview:boolean;
  dryRun:boolean;
  prefix:string;
  progress:string;
}

export const adapters = {
  douyin:{upload:'upload',preview:'real-device-preview',page:'publish',styleReview:true,
    dryRun:false,prefix:'',progress:''},
  xhs:{upload:'upload',preview:'preview',page:'creator-page',styleReview:false,
    dryRun:true,prefix:'RESULT_JSON ',progress:'UPLOAD_PROGRESS 100'},
  // Deliberately different protocol to exercise a third adapter without real access.
  sandbox:{upload:'stage',preview:'inspect',page:'editor',styleReview:false,
    dryRun:true,prefix:'SANDBOX ',progress:''},
} as const satisfies Record<string,SimulationAdapter>;
export type SimulationPlatform=keyof typeof adapters;
export const simulationPlatforms=Object.keys(adapters) as SimulationPlatform[];
export const defaults:readonly SimulationPlatform[]=platforms;

export function protocolFor(platform:SimulationPlatform,action:'upload'|'preview'|'submit') {
  const spec=adapters[platform];
  if(action==='submit') return {command:spec.page,manualWeb:true,dryRun:true,automaticSubmission:false};
  // Retain stage 6 upload/preview fingerprints so interrupted jobs can be reconciled.
  return spec.dryRun ? {command:spec[action],dryRun:true,requiresConfirm:true}
    : {command:spec[action],styleReview:action==='upload',manualWeb:false};
}
