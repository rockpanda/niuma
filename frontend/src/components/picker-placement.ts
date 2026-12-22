/** Shared viewport-safe floating-control geometry. Works with the legacy
 * top-layer controls and Vue popovers, including mobile visual viewports. */
export type Rect = {left:number;right:number;top:number;bottom:number}
type PickerOptions = {minWidth:number;maxHeight:number;alignEnd?:boolean;keepWhole?:boolean}
const gap=5,inset=8

export function pickerBounds(anchor:Rect,viewport:Rect,modal:Rect|undefined,options:PickerOptions) {
  if(anchor.bottom<=viewport.top||anchor.top>=viewport.bottom||anchor.right<=viewport.left||anchor.left>=viewport.right)return null
  const left=Math.max(viewport.left,modal?.left??viewport.left)+inset
  const right=Math.min(viewport.right,modal?.right??viewport.right)-inset
  const top=viewport.top+inset,bottom=viewport.bottom-inset
  if(right<=left||bottom<=top)return null
  const width=Math.min(right-left,Math.max(anchor.right-anchor.left,options.minWidth))
  const maxLeft=right-width
  let x=anchor.left
  if(options.alignEnd) {
    const end=anchor.right-width, fits=(value:number)=>value>=left&&value<=maxLeft
    if(fits(end)||!fits(x))x=end
  }
  return {anchor,top,bottom,width,keepWhole:options.keepWhole,left:Math.max(left,Math.min(x,maxLeft)),maxHeight:Math.min(bottom-top,options.maxHeight)}
}

export function pickerPosition(bounds:NonNullable<ReturnType<typeof pickerBounds>>,contentHeight:number,renderedHeight?:number) {
  const {anchor,top,bottom}=bounds
  const preferred=Math.min(contentHeight,bounds.maxHeight)
  const below=Math.max(0,bottom-anchor.bottom-gap),above=Math.max(0,anchor.top-gap-top)
  const upward=below<preferred&&above>below
  const available=upward?above:below,overlap=available<120||(bounds.keepWhole&&preferred>available)
  const maxHeight=Math.max(0,Math.min(preferred,overlap?bottom-top:available))
  const height=Math.min(renderedHeight??maxHeight,maxHeight)
  const y=overlap?Math.min(anchor.bottom+gap,bottom-height):upward?anchor.top-gap-height:anchor.bottom+gap
  return {left:bounds.left,top:Math.max(top,y),width:bounds.width,maxHeight}
}

export function placeWorkspacePicker(trigger:HTMLElement,panel:HTMLElement,options:PickerOptions) {
  if(!trigger.isConnected||!panel.isConnected)return false
  const viewport=window.visualViewport
  const left=viewport?.offsetLeft??0,top=viewport?.offsetTop??0
  const bounds=pickerBounds(trigger.getBoundingClientRect(),{left,top,right:left+(viewport?.width??window.innerWidth),
    bottom:top+(viewport?.height??window.innerHeight)},trigger.closest('dialog')?.getBoundingClientRect(),options)
  if(!bounds)return false
  panel.style.width=bounds.width+'px'
  panel.style.maxHeight=bounds.maxHeight+'px'
  const content=panel.scrollHeight+2
  panel.style.maxHeight=pickerPosition(bounds,content).maxHeight+'px'
  const position=pickerPosition(bounds,content,panel.offsetHeight)
  panel.style.left=position.left+'px'
  panel.style.top=position.top+'px'
  return true
}
