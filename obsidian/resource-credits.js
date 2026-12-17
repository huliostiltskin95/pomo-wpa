// Resource allocations are independent of task states. Resolve aliases before
// dividing integer seconds. A whole-file link subsumes headings of that file;
// otherwise distinct headings keep distinct shares. No credit is multiplied.
export function resourceCredits(notes,gross,resolve=()=>undefined){
 if(!Number.isSafeInteger(gross)||gross<0)throw Error('Durata della risorsa non valida.');
 const scopes=new Map();
 for(const note of notes||[]){
  if(!note?.path)continue;
  const [raw,...parts]=note.path.split('#');
  if(!raw)continue;
  const file=resolve(raw)||raw.replace(/\.md$/i,'')+'.md';
  const scope=parts.join('#').trim().normalize('NFC');
  const group=scopes.get(file)||new Set();group.add(scope);scopes.set(file,group);
 }
 const paths=[...scopes].flatMap(([file,sections])=>sections.has('')?[file]:[...sections].map(s=>file+'#'+s)).sort();
 if(!paths.length)return [];
 const share=Math.floor(gross/paths.length),rest=gross%paths.length;
 return paths.map((path,i)=>({path,seconds:share+Number(i<rest)}));
}
