export const normalizeArchiveSearch=text=>text.normalize('NFKC').replace(/\s+/g,' ').trim();
export const archiveSearchTerms=text=>normalizeArchiveSearch(text).toLowerCase().split(/[\s,，、]+/).filter(Boolean);
export function matchArchiveFields(entries,terms,{stripMarkdown=false}={}) {
  const fields=entries.map(([label,value])=>{
    const text=normalizeArchiveSearch(value??'').replace(/\*\*/g,part=>stripMarkdown?"":part);
    const lower=text.toLowerCase();
    return {label,text,positions:terms.map(term=>lower.indexOf(term))};
  });
  if(!terms.every((_,i)=>fields.some(field=>field.positions[i]>=0))) return null;
  const score=field=>field.positions.filter(index=>index>=0).length;
  const match=fields.filter(field=>field.label&&score(field)).sort((a,b)=>score(b)-score(a))[0];
  if(!match) return {};
  const first=Math.min(...match.positions.filter(index=>index>=0));
  const start=Math.max(0,first-16), end=Math.min(match.text.length,start+86);
  return {match:{label:match.label,text:(start?'…':'')+match.text.slice(start,end)+(end<match.text.length?'…':'')}};
}
