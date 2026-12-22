// Keep the existing desktop CSS reproducible until the final Vue-only switch.
// Only replace the generated marked token block, never the legacy page rules.
import {readFileSync,writeFileSync} from 'node:fs';
const source=new URL('../src/design-tokens.css',import.meta.url);
const target=new URL('../../dist/style.css',import.meta.url);
const begin='/* BEGIN GENERATED DESIGN TOKENS */',end='/* END GENERATED DESIGN TOKENS */';
const css=readFileSync(target,'utf8');
const from=css.indexOf(begin),to=css.indexOf(end);
if(from!==0||to<=from||css.indexOf(begin,begin.length)!==-1||css.indexOf(end,to+end.length)!==-1)throw Error('正式 CSS 缺少唯一的设计变量生成区');
let generated=begin+'\n'+readFileSync(source,'utf8').trimEnd()+'\n'+end+css.slice(to+end.length);
const pickerBegin='/* BEGIN GENERATED SCHEDULE PICKER */',pickerEnd='/* END GENERATED SCHEDULE PICKER */';
const pickerFrom=generated.indexOf(pickerBegin),pickerTo=generated.indexOf(pickerEnd);
if(pickerFrom<0||pickerTo<=pickerFrom||generated.indexOf(pickerBegin,pickerFrom+1)!==-1||generated.indexOf(pickerEnd,pickerTo+1)!==-1)throw Error('正式 CSS 缺少唯一的日程控件生成区');
generated=generated.slice(0,pickerFrom)+pickerBegin+'\n'+readFileSync(new URL('../src/components/schedule-picker.css',import.meta.url),'utf8').trimEnd()+'\n'+pickerEnd+generated.slice(pickerTo+pickerEnd.length);
if(css!==generated){
  if(process.argv.includes('--check'))throw Error('正式 CSS 设计变量不同步，请重新构建前端');
  writeFileSync(target,generated);
}
