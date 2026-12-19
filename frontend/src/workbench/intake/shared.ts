import { h, type VNodeChild } from 'vue'
// Exact constant legacy SVG geometry (not dynamically generated HTML).
const SVG: Record<string,[string,Record<string,string>][]>= {"mic":[["rect",{"x":"9","y":"3","width":"6","height":"12","rx":"3"}],["path",{"d":"M5 11v1a7 7 0 0 0 14 0v-1M12 19v3m-3 0h6"}]],"folder":[["path",{"d":"M3 7a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1Zm0 3h18"}]],"bolt":[["path",{"d":"m13 2-8 12h6l-1 8 9-12h-6z"}]],"chat":[["path",{"d":"M20 11a7 7 0 0 1-7 7H8l-4 3v-5a7 7 0 0 1 4-12h5a7 7 0 0 1 7 7Zm-11 0h6"}]],"search":[["circle",{"cx":"10.8","cy":"10.8","r":"6.3"}],["path",{"d":"m16 16 4 4"}]],"inbox":[["path",{"d":"M4 5h16l2 10v4H2v-4zM2 15h6l2 2h4l2-2h6"}]],"calendar":[["rect",{"x":"3","y":"5","width":"18","height":"16","rx":"2"}],["path",{"d":"M7 3v4m10-4v4M3 10h18"}]],"layers":[["path",{"d":"m12 3 9 5-9 5-9-5zm-9 9 9 5 9-5M3 16l9 5 9-5"}]],"checkcircle":[["circle",{"cx":"12","cy":"12","r":"9"}],["path",{"d":"m8 12 2.5 2.5L16 9"}]],"plus":[["path",{"d":"M12 5v14M5 12h14"}]],"clock":[["circle",{"cx":"12","cy":"12","r":"9"}],["path",{"d":"M12 7v5l3 2"}]],"down":[["path",{"d":"m6 9 6 6 6-6"}]],"download":[["path",{"d":"M12 3v12m-4-4 4 4 4-4M4 16v4h16v-4"}]],"external":[["path",{"d":"M13 5h6v6m0-6-8 8m7 1v5H5V6h5"}]],"archive":[["rect",{"x":"3","y":"4","width":"18","height":"4","rx":"1"}],["path",{"d":"M5 8v12h14V8m-9 4h4"}]],"restore":[["path",{"d":"M4 5v6h6M4 11a8 8 0 1 1 2 7"}]],"edit":[["path",{"d":"m14 6 4 4M4 20l4.7-1 11-11a2.8 2.8 0 0 0-4-4l-11 11L4 20z"}]],"trash":[["path",{"d":"M4 7h16M9 7V4h6v3m3 0-1 13H7L6 7m4 4v5m4-5v5"}]],"left":[["path",{"d":"m15 6-6 6 6 6"}]],"right":[["path",{"d":"m9 6 6 6-6 6"}]],"board":[["rect",{"x":"3","y":"4","width":"18","height":"16","rx":"2"}],["path",{"d":"M9 4v16m6-16v16"}]],"spark":[["path",{"d":"M12 2 9 9l-7 3 7 3 3 7 3-7 7-3-7-3z"}]],"note":[["path",{"d":"M5 3h14v18H5zM8 8h8m-8 4h8m-8 4h5"}]]}
export function glyph(name?:string) {
  return name&&SVG[name]?h('svg',{viewBox:'0 0 24 24',fill:'none',stroke:'currentColor','stroke-width':1.7,'stroke-linecap':'round','stroke-linejoin':'round','aria-hidden':'true'},SVG[name].map(([tag,attrs])=>h(tag,attrs))):null
}
export function button(label:string, attrs:Record<string,unknown>={}, icon?:string,trailing=false) {
  return h('button',{type:'button',...attrs},trailing?[label,glyph(icon)]:[glyph(icon),label])
}
export function heading(title:string,intro='',action?:VNodeChild,marker?:{icon:string;tone:string}) {
  return h('header',{class:'page-heading'},[h('div',{class:'page-heading-identity'},[
    marker?h('span',{class:'visual-mark visual-mark-module','data-visual-tone':marker.tone,'aria-hidden':'true'},[glyph(marker.icon)]):null,
    h('div',{class:'page-heading-copy'},[h('h1',title),intro?h('p',intro):null])]),
    action?h('div',{class:'page-heading-actions'},[action]):null])
}
export const optionNodes=(rows:[string,string][])=>rows.map(([value,label])=>h('option',{value,key:value},label))
export function field(label:string, attrs:Record<string,unknown>, full=false) {
  return h('label',{class:full?'field full':'field'},[h('span',label),h('input',attrs)])
}
