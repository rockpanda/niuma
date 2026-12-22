import {test} from 'node:test'
import assert from 'node:assert/strict'
import {pickerBounds,pickerPosition} from '../frontend/src/components/picker-placement.ts'

const options={minWidth:310,maxHeight:480}
test('shared popup clamping respects dialog width and opens upward near viewport bottom',()=>{
  const bounds=pickerBounds({left:700,right:900,top:620,bottom:660},{left:0,right:1024,top:0,bottom:720},{left:100,right:920,top:30,bottom:690},options)
  const placed=pickerPosition(bounds,420)
  assert.equal(placed.width,310);assert.equal(placed.left,602);assert(placed.top+placed.maxHeight<620);assert.equal(placed.maxHeight,420)
})
test('narrow visual viewport and end alignment keep popup inside bounds',()=>{
  const bounds=pickerBounds({left:280,right:320,top:110,bottom:150},{left:15,right:335,top:50,bottom:470},undefined,{...options,alignEnd:true})
  const position=pickerPosition(bounds,440)
  assert.equal(position.left,23);assert.equal(position.width,304);assert(position.top>=58)
  assert(position.top+position.maxHeight<=462)
  assert.equal(pickerBounds({left:100,right:200,top:475,bottom:500},{left:15,right:335,top:50,bottom:470},undefined,options),null)
})
test('popup may overlap the anchor only when neither side has useful space',()=>{
  const bounds=pickerBounds({left:10,right:220,top:95,bottom:135},{left:0,right:260,top:0,bottom:220},undefined,options)
  const placed=pickerPosition(bounds,390)
  assert.equal(placed.top,8);assert.equal(placed.maxHeight,204);assert.equal(placed.width,244)
})

test('calendar keeps its footer visible when each side is shorter than a month',()=>{
  const anchor={left:30,right:345,top:338,bottom:378}
  const viewport={left:0,right:375,top:0,bottom:680}
  const bounds=pickerBounds(anchor,viewport,undefined,{...options,keepWhole:true})
  const placed=pickerPosition(bounds,364)
  assert.equal(placed.maxHeight,364)
  assert(placed.top>=8&&placed.top+placed.maxHeight<=672)
  assert.equal(pickerPosition(pickerBounds(anchor,viewport,undefined,options),364).maxHeight,325)
})
