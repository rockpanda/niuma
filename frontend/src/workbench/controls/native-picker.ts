import { h, render } from 'vue'
import UiSelect from '../../components/UiSelect.vue'
import UiSchedulePicker from '../../components/UiSchedulePicker.vue'
import Icon from '../core/CoreIcon.vue'
import type { ScheduleKind } from '../../components/schedule-picker-model'

type Source=HTMLSelectElement|HTMLInputElement
const selector='select:not([multiple]):not([size]):not([data-vue-control]),input[type="date"],input[type="time"],input[type="datetime-local"]'
const glyphs=new Set(['filter','sort','inbox','clock','note','checkcircle'])
interface Control {source:Source;wrapper:HTMLElement;host:HTMLElement;id:string;signature:string;tabindex:string|null;ariaHidden:string|null}
const findButton=(c:Control)=>c.host.querySelector<HTMLButtonElement>('.ui-control-trigger')
const selectSource=(source:Source):source is HTMLSelectElement=>source.tagName==='SELECT'
function labelFor(c:Control,fallback:string){
  const source=c.source
  const label=source.labels?.[0]
  const text=label?[...label.childNodes].filter(node=>node!==c.wrapper&&node!==source).map(node=>node.textContent).join('').trim():''
  return source.getAttribute('aria-label')||text||fallback
}
/** A temporary boundary for real native fields, not a duplicate form store.
 * The original element keeps its identity, validation, name, value and events;
 * only the visible picker is rendered by the shared Vue components. */
export function installVueNativePickers(showValidation:(message:string)=>void){
  const controls=new Map<Source,Control>();let nextId=0
  const sourceOf=(node:EventTarget|null)=>node instanceof Element&&controls.has(node as Source)?node as Source:undefined
  function commit(c:Control,value:string){
    const source=c.source
    if(!source.isConnected||source.matches(':disabled'))return
    const before=selectSource(source)?String(source.selectedIndex):source.value
    if(selectSource(source)){const index=Number(value),option=source.options[index];if(!option||option.disabled||option.hidden||option.parentElement?.matches('optgroup:disabled'))return;source.selectedIndex=index}
    else source.value=value
    sync(c)
    if(before!==(selectSource(source)?String(source.selectedIndex):source.value)){
      source.dispatchEvent(new Event('input',{bubbles:true}));source.dispatchEvent(new Event('change',{bubbles:true}))
    }
  }
  function sync(c:Control){
    const source=c.source;if(!source.isConnected)return
    c.wrapper.hidden=source.hidden
    const disabled=source.matches(':disabled')||source.hidden||(!selectSource(source)&&source.readOnly)
    const reminder=source.classList.contains('step-alert-time')
    const common={disabled,compact:true,classic:true,embedded:true,controlId:c.id,alignEnd:source.dataset.pickerAlign==='end','onUpdate:modelValue':(value:string)=>commit(c,value)}
    if(selectSource(source)){
      const options=Array.from(source.options,(o,index)=>({value:String(index),label:o.textContent||'',disabled:o.disabled||!!o.parentElement?.matches('optgroup:disabled'),hidden:o.hidden||!!o.parentElement?.matches('optgroup[hidden]')}))
      const props={...common,label:labelFor(c,'请选择'),modelValue:String(source.selectedIndex),options}
      const glyph=source.dataset.controlIcon||''
      const signature=JSON.stringify([props,glyph]);if(signature===c.signature)return;c.signature=signature
      render(h(UiSelect,props,{leading:()=>glyphs.has(glyph)?h(Icon,{name:glyph}):null,chevron:()=>h(Icon,{name:'down'}),check:()=>h(Icon,{name:'check'})}),c.host)
    }else{
      const props={...common,label:labelFor(c,reminder?'提醒':source.type==='time'?'选择时间':'选择日期'),modelValue:source.value,kind:source.type as ScheduleKind,clearable:!source.required,min:source.min,max:source.max,rangeStart:source.dataset.rangeStart,rangeEnd:source.dataset.rangeEnd,todayLabel:source.dataset.todayLabel||'今天',reminder}
      const signature=JSON.stringify(props);if(signature===c.signature)return;c.signature=signature
      render(h(UiSchedulePicker,props),c.host)
    }
  }
  function enhance(source:Source){
    const existing=controls.get(source);if(existing){sync(existing);return}
    if(!source.parentElement)return
    const focused=document.activeElement===source,wrapper=document.createElement('span'),host=document.createElement('span')
    wrapper.className='ui-control';host.className='native-picker-host';wrapper.setAttribute('data-vue-native-picker','')
    const c:Control={source,wrapper,host,id:`native-picker-${++nextId}`,signature:'',tabindex:source.getAttribute('tabindex'),ariaHidden:source.getAttribute('aria-hidden')}
    source.before(wrapper);wrapper.append(source,host);source.classList.add('ui-control-native');source.tabIndex=-1;source.setAttribute('aria-hidden','true')
    controls.set(source,c);sync(c);if(focused)findButton(c)?.focus({preventScroll:true})
  }
  function destroy(c:Control,restore=false){
    controls.delete(c.source);render(null,c.host)
    if(restore&&c.source.isConnected){
      if(c.wrapper.isConnected&&c.wrapper.contains(c.source))c.wrapper.before(c.source);c.source.classList.remove('ui-control-native')
      for(const [name,value] of [['tabindex',c.tabindex],['aria-hidden',c.ariaHidden]] as const){if(value===null)c.source.removeAttribute(name);else c.source.setAttribute(name,value)}
    }
    c.wrapper.remove()
  }
  const scan=(node:Node,pending:Set<Source>)=>{if(!(node instanceof Element))return;if(node.matches(selector))pending.add(node as Source);node.querySelectorAll<Source>(selector).forEach(field=>pending.add(field))}
  const observer=new MutationObserver(records=>{
    const pending=new Set<Source>()
    for(const [source,c] of controls){if(!source.isConnected||!c.wrapper.isConnected||!c.host.isConnected||!c.wrapper.contains(source)){destroy(c,source.isConnected);if(source.isConnected&&source.matches(selector))pending.add(source);continue}if(!source.matches(selector)){destroy(c,true);continue}}
    for(const record of records){
      const target=record.target instanceof Element?record.target:record.target.parentElement
      if(target?.closest('.native-picker-host,.picker-panel'))continue
      const select=target?.closest('select');if(select?.matches(selector))pending.add(select)
      if(record.type==='attributes'&&target){if(target.matches(selector))pending.add(target as Source);else if(target.matches('fieldset'))scan(target,pending)}
      if(record.type==='childList')record.addedNodes.forEach(node=>scan(node,pending))
    }
    pending.forEach(source=>{if(source.isConnected&&source.matches(selector))enhance(source)})
  })
  function onClick(event:MouseEvent){
    const target=event.target;if(!(target instanceof Element))return
    const direct=sourceOf(target);if(direct){event.preventDefault();return}
    const wrapper=target.closest('[data-vue-native-picker]');const source=wrapper?.querySelector<Source>('.ui-control-native')
    if(source){const c=controls.get(source);if(c)sync(c)}
    const label=target.closest('label'),associated=label?.control,field=sourceOf(associated??null)
    if(!field||target.closest('button,input,select,textarea,a'))return
    const c=controls.get(field)!;sync(c);if(findButton(c)?.disabled)return;event.preventDefault();findButton(c)?.click()
  }
  function onKey(event:KeyboardEvent){const source=(event.target as Element)?.closest?.('[data-vue-native-picker]')?.querySelector<Source>('.ui-control-native');if(source&&controls.has(source))sync(controls.get(source)!)}
  function onChange(event:Event){const source=sourceOf(event.target);if(source)sync(controls.get(source)!)}
  function onInvalid(event:Event){const source=sourceOf(event.target);if(!source)return;event.preventDefault();showValidation(source.validationMessage);findButton(controls.get(source)!)?.focus()}
  function onFocus(event:FocusEvent){const source=sourceOf(event.target);if(source){const c=controls.get(source)!;sync(c);findButton(c)?.focus({preventScroll:true})}}
  function onReset(event:Event){const form=event.target;queueMicrotask(()=>{for(const c of controls.values())if(c.source.form===form)sync(c)})}
  observer.observe(document.body,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:['disabled','hidden','required','readonly','value','selected','label','aria-label','min','max','type','multiple','size','data-range-start','data-range-end','data-today-label','data-picker-align','data-control-icon']})
  document.querySelectorAll<Source>(selector).forEach(enhance)
  document.addEventListener('click',onClick,true);document.addEventListener('keydown',onKey,true);document.addEventListener('change',onChange,true);document.addEventListener('input',onChange,true);document.addEventListener('invalid',onInvalid,true);document.addEventListener('focusin',onFocus);document.addEventListener('reset',onReset)
  return ()=>{observer.disconnect();document.removeEventListener('click',onClick,true);document.removeEventListener('keydown',onKey,true);document.removeEventListener('change',onChange,true);document.removeEventListener('input',onChange,true);document.removeEventListener('invalid',onInvalid,true);document.removeEventListener('focusin',onFocus);document.removeEventListener('reset',onReset);for(const c of controls.values())destroy(c,true)}
}
