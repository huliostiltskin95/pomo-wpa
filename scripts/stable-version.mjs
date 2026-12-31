import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';

export function stableVersion(value){
 assert.equal(typeof value,'string');
 assert.equal(value,value.trim(),'No leading or trailing whitespace');
 assert.match(value,/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/,'Only stable MAJOR.MINOR.PATCH versions are allowed');
 const parts=value.split('.').map(Number);
 assert.ok(parts.every(Number.isSafeInteger),'Invalid version component');
 return parts;
}
export function compareStableVersions(a,b){
 const left=stableVersion(a),right=stableVersion(b);
 for(let i=0;i<3;i++)if(left[i]!==right[i])return left[i]<right[i]?-1:1;
 return 0;
}
export function assertProgressiveRelease(version,previousTags){
 stableVersion(version);
 for(const tag of previousTags){
  const canonical=tag.replace(/^v/,'');
  if(!/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(canonical))continue;
  assert.ok(compareStableVersions(version,canonical)>0,'New version must exceed existing stable release '+tag);
 }
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 assertProgressiveRelease(process.argv[2],readFileSync(0,'utf8').split(/\r?\n/).filter(Boolean));
}
