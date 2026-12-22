// Only legacy user-visible layout preferences are carried into the independent workbench.
export function legacyLayoutPreference(settings) {
  if(!settings||typeof settings!=='object'||Array.isArray(settings)) return null;
  const result={};
  if(typeof settings.name==='string'&&settings.name.trim()) result.workspaceName=settings.name.trim().slice(0,60);
  if(typeof settings.showMetrics==='boolean') result.showStats=settings.showMetrics;
  if(typeof settings.showSidebar==='boolean') result.showSidebar=settings.showSidebar;
  if(['priority','date','newest'].includes(settings.sort)) result.sort=settings.sort;
  return Object.keys(result).length?result:null;
}
export function readLegacyLayoutPreference(db) {
  const row=db.prepare("SELECT detail_json FROM audit_logs WHERE id='migration:legacy-layout' AND operation='import'").get();
  return row?JSON.parse(row.detail_json):null;
}
export function addLegacyLayoutPreference(db,value) {
  if(!value)return;
  db.prepare("INSERT INTO audit_logs VALUES('migration:legacy-layout','import','workspace','legacy-browser',0,?) ON CONFLICT(id) DO NOTHING")
    .run(JSON.stringify(value));
}
