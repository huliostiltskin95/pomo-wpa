import {copyFile,readFile,writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
import {build, context} from 'esbuild';

const source=fileURLToPath(new URL('./',import.meta.url));
export async function buildPlugin({watch=false,pilot=false,historical=process.env.TEMPVS_HISTORICAL_BUILD==='1'}={}) {
  const options={
    absWorkingDir:resolve(source,'..'),
    entryPoints:[resolve(source,'main.js')],bundle:true,platform:'browser',format:'cjs',target:'es2020',
    external:['obsidian','electron','@codemirror/*','@lezer/*'],outfile:resolve(source,'dist/main.js'),logLevel:'info',
    plugins:[...((pilot||!historical)?[{name:'pilot-profile',setup(builder){
      builder.onLoad({filter:/pilot-profile\.js$/},()=>({contents:'export const PILOT_PROFILE = true; export const DAILY_AUTHORITY = true;',loader:'js'}));
    }}]:[]),{name:'package-obsidian',setup(builder){
      builder.onEnd(async result=>{
        if(result.errors.length)return;
        for(const file of ['styles.css','manifest.json'])await copyFile(resolve(source,file),resolve(source,'dist',file));
        if(pilot){
          const path=resolve(source,'dist/manifest.json');
          const manifest=JSON.parse(await readFile(path,'utf8'));
          manifest.version='1.3.0-beta.5';
          await writeFile(path,JSON.stringify(manifest,null,2)+'\n');
        }
      });
    }}]
  };
  if(watch){const builder=await context(options);await builder.watch();return builder;}
  await build(options);
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))
  await buildPlugin({watch:process.argv.includes('--watch'),pilot:process.argv.includes('--pilot')});
