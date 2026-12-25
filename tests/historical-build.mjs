import {build} from 'esbuild';
export const historicalCode=async pilot=>(await build({
 entryPoints:['tests/historical-entry.mjs'],bundle:true,format:'cjs',platform:'browser',
 target:'es2020',external:['obsidian','electron','@codemirror/*','@lezer/*'],write:false,
 plugins:pilot?[{name:'legacy-pilot',setup(builder){
  builder.onLoad({filter:/pilot-profile\.js$/},()=>({contents:'export const PILOT_PROFILE=true, DAILY_AUTHORITY=true;'}));
 }}]:[]
})).outputFiles[0].text;
