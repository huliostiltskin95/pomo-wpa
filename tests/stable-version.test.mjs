import test from 'node:test';
import assert from 'node:assert/strict';
import {stableVersion,compareStableVersions,assertProgressiveRelease} from '../scripts/stable-version.mjs';

test('stable release policy: only canonical progressive SemVer, no beta or rc',()=>{
 for(const bad of ['1.3.2-beta.10','2.0.0-rc.1','2.0.0-alpha','2.0.0+build','v2.0.0','02.0.0','2.0','2.0.0\n'])assert.throws(()=>stableVersion(bad));
 assert.deepEqual(stableVersion('2.0.0'),[2,0,0]);
 assert.equal(compareStableVersions('1.10.0','1.9.9'),1);
 assert.equal(compareStableVersions('2.0.0','2.0.0'),0);
 assert.equal(compareStableVersions('2.0.0','2.0.1'),-1);
 assert.doesNotThrow(()=>assertProgressiveRelease('2.0.0',['v0.4.0','1.3.1','1.3.2-beta.10']));
 assert.throws(()=>assertProgressiveRelease('1.3.1',['1.3.1']));
 assert.throws(()=>assertProgressiveRelease('1.3.2',['2.0.0']));
});
