// Recheck the exact reviewed snapshot independently of the current author's working tree.
// This command cannot bind, build, run the app or call a platform.
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { artifacts } from '../dist/artifacts.js';
import { candidate, localPath, scan } from '../dist/registry/files.js';
import { readerCandidate } from '../dist/registry/reader.js';

const base=fileURLToPath(new URL('../',import.meta.url));
const projectId='reader-demo';
const target='xhs';
let step='INPUT';
function requireMatch(condition) { if (!condition) throw Error(); }
try {
  requireMatch(process.argv.length===2);
  const {originalDigest,sourceDigest,artifactDigest,runId,evidenceId,reportHash,resultHash}=
    JSON.parse(readFileSync(localPath(path.join(base,'.local/reader-review.json')),'utf8'));
  requireMatch([runId,evidenceId].every(v=>typeof v==='string' && /^[a-f0-9]{32}$/.test(v)));
  requireMatch([originalDigest,sourceDigest,artifactDigest,reportHash,resultHash].every(v=>typeof v==='string' && /^[a-f0-9]{64}$/.test(v)));
  step='ORIGINAL';
  const original=path.join(base,'.local/phase4/original/games',projectId);
  requireMatch(scan(original,'index.html').digest===originalDigest);
  step='SNAPSHOT';
  const frozen=readerCandidate(projectId,originalDigest,target);
  requireMatch(frozen?.runId===runId && frozen.sourceDigest===sourceDigest && frozen.artifactDigest===artifactDigest);
  step='PACKAGE';
  const check=await artifacts('check',{projectId,targets:[target],runId,sourceDigest});
  const result=check.structuredContent.results[0];
  requireMatch(result?.status==='ok' && result.artifactDigest===artifactDigest);
  const folder=localPath(path.join(base,'.local/phase5/runs',runId,target));
  requireMatch(candidate(folder,'report.json')===reportHash);
  const report=JSON.parse(readFileSync(path.join(folder,'report.json'),'utf8'));
  step='SIMULATOR';
  const evidence=localPath(path.join(folder,'evidence',evidenceId));
  requireMatch(candidate(evidence,'result.json')===resultHash);
  const preview=JSON.parse(readFileSync(path.join(evidence,'result.json'),'utf8'));
  requireMatch(preview.status==='ok' && preview.device===false && preview.previewDigest===artifactDigest);
  const tree=localPath(path.join(evidence,'static'));
  const files=readdirSync(tree,{recursive:true,withFileTypes:true});
  requireMatch(files.every(f=>f.isFile()||f.isDirectory()));
  requireMatch(files.filter(f=>f.isFile()).length===report.entries);
  for (const [name,info] of Object.entries(report.files)) requireMatch(candidate(tree,name)===info.digest);
  step='RECHECK';
  requireMatch(candidate(folder,'package.zip')===artifactDigest);
  console.log(JSON.stringify({status:'ok',scope:'local',projectId,target,runId,originalDigest,sourceDigest,
    artifactDigest,bytes:result.bytes,entries:report.entries,simulatorDigest:preview.previewDigest,
    phonePreviewDigest:null,uploadedDigest:null,writeAuthorized:false}));
} catch {
  console.log(JSON.stringify({status:'blocked',scope:'local',step,writeAuthorized:false}));
  process.exitCode=1;
}
