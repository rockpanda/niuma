import test from 'node:test';
import assert from 'node:assert/strict';
import {materialPage,groupProjectMaterials} from '../frontend/src/workbench/reporting/material-model.ts';
test('report material grouping preserves project IDs, page bounds and an empty period',()=>{
  const rows=Array.from({length:10},(_,i)=>({id:i,projectId:'a',projectName:'同名项目',listId:'l',listName:'客户项目'}));
  rows.push({id:10,projectId:'b',projectName:'同名项目',listId:'l',listName:'客户项目'});
  const groups=groupProjectMaterials(rows);assert.equal(groups.length,2);assert.equal(groups[0].rows.length,10);
  const page=materialPage(groups,'project:a',8,8);assert.equal(page.pages,2);assert.equal(page.page,1);assert.deepEqual(page.rows.map(r=>r.id),[8,9]);
  assert.equal(materialPage(groups,'missing',5,8,'project:b').current.id,'project:b');assert.equal(materialPage(groups,'missing',5,8).page,0);
  assert.deepEqual(materialPage([], 'old',3,8).rows,[]);assert.equal(rows.length,11);
});
