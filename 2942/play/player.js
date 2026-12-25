import {guest} from './services.js'
const $=s=>document.querySelector(s)
const frame=$('#game'), full=$('#full'), status=$('#status')
const pilot=guest(text=>status.textContent=text)
addEventListener('message',e=>{
  if(e.origin===location.origin && e.source===frame.contentWindow)pilot.accept(e.data)
})
const focusGame=()=>frame.contentDocument?.querySelector('canvas')?.focus()
const expanded=()=>!!document.fullscreenElement || document.body.classList.contains('expanded')
function update(){full.textContent=expanded()?'Exit fullscreen':'Fullscreen';focusGame()}
window.toggleScreen=async()=>{
  try{
    if(document.fullscreenElement)await document.exitFullscreen()
    else if(document.body.classList.contains('expanded'))document.body.classList.remove('expanded')
    else if(document.fullscreenEnabled)await document.documentElement.requestFullscreen()
    else document.body.classList.add('expanded')
  }catch{document.body.classList.toggle('expanded')}
  update()
}
full.onclick=window.toggleScreen
full.onpointerdown=e=>e.preventDefault()
document.addEventListener('fullscreenchange',update)
addEventListener('keydown',e=>{if(e.code==='KeyF'&&!e.metaKey&&!e.ctrlKey&&!e.repeat)window.toggleScreen()})
const held=new Set()
function key(code,down){
  const canvas=frame.contentDocument?.querySelector('canvas')
  if(!canvas||held.has(code)===down)return
  if(down)held.add(code);else held.delete(code)
  const key=code==='Space'?' ':code.startsWith('Key')?code.slice(3).toLowerCase():code
  canvas.dispatchEvent(new KeyboardEvent(down?'keydown':'keyup',{code,key,bubbles:true,cancelable:true}))
}
function control(el,start,move,stop){
  let id=null
  el.onpointerdown=e=>{
    e.preventDefault()
    if(id!==null)return
    id=e.pointerId;el.setPointerCapture(id);focusGame();start(e)
  }
  el.onpointermove=e=>{if(id===e.pointerId)move(e)}
  el.onlostpointercapture=el.onpointerup=el.onpointercancel=e=>{if(id===e.pointerId){id=null;stop()}}
}
for(const b of document.querySelectorAll('[data-key]')){
  control(b,()=>key(b.dataset.key,true),()=>{},()=>key(b.dataset.key,false))
}
const stick=$('#stick')
function move(e){
  const r=stick.getBoundingClientRect()
  const dx=e?2*(e.clientX-r.left)/r.width-1:0,dy=e?2*(e.clientY-r.top)/r.height-1:0
  const k=32/Math.max(1,Math.hypot(dx,dy))
  stick.firstChild.style.transform='translate('+dx*k+'px,'+dy*k+'px)'
  for(const [code,value] of [['ArrowRight',dx],['ArrowLeft',-dx],['ArrowUp',-dy],['ArrowDown',dy]])key(code,value>0.27)
}
control(stick,move,move,()=>move(null))
document.addEventListener('visibilitychange',()=>{if(document.hidden)for(const code of held)key(code,false)})
frame.src='game.html'
