import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync,existsSync,readdirSync} from "node:fs";
import {execFileSync} from "node:child_process";

const read = name => JSON.parse(readFileSync(name,"utf8"));
test("plugin manifests and BRAT version index share same identity and current version",()=>{
  const a=read("manifest.json"),b=read("obsidian/manifest.json"),v=read("versions.json");
  assert.equal(a.id,"tempo-pomodoro");
  assert.equal(a.id,b.id);
  assert.equal(a.version,b.version);
  assert.equal(a.minAppVersion,b.minAppVersion);
  assert.equal(v[a.version],a.minAppVersion);
});
test("retired web entry points and PWA build are absent",()=>{
  for(const name of ["index.html","sw.js","manifest.webmanifest","scripts/build-pwa.mjs","core/tempo-dropbox.js"])
    assert.equal(existsSync(name),false,name+" must not remain in the active source tree");
  assert.equal(read("package.json").scripts["build:pwa"],undefined);
});

test("every Obsidian build entry point preserves source and packages the current plugin",()=>{
  const source=readFileSync('obsidian/main.js','utf8');
  execFileSync(process.execPath,['obsidian/build.mjs'],{stdio:'pipe'});
  const bundle=readFileSync('obsidian/dist/main.js','utf8');
  execFileSync('npm',['run','build'],{cwd:'obsidian',stdio:'pipe'});
  assert.equal(readFileSync('obsidian/dist/main.js','utf8'),bundle);
  assert.ok(bundle.includes('tempvs-timer'));
  execFileSync(process.execPath,['esbuild.config.mjs','production'],{cwd:'obsidian',stdio:'pipe'});
  assert.equal(readFileSync('obsidian/main.js','utf8'),source);
  assert.equal(readFileSync('obsidian/dist/main.js','utf8'),bundle);
  for(const name of ['styles.css','manifest.json'])assert.equal(readFileSync('obsidian/dist/'+name,'utf8'),readFileSync('obsidian/'+name,'utf8'));
});
