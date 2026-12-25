const viewport=window.visualViewport
const shell=document.querySelector('#shell')
const historyBox=document.querySelector('#history')
const input=document.querySelector('#composer textarea')
const touch=matchMedia('(pointer:coarse)')
let frame,fullHeight=viewport?.height||innerHeight,shrunk=false
function keyboard(height){
  const field=document.activeElement
  const editing=shell.contains(field)&&field.matches('textarea,input:not([type=range]):not([type=color]):not([type=file])')
  const reduced=Math.max(fullHeight,innerHeight)-height>100
  if(!editing){
    shell.classList.remove('typing')
    if(!reduced||!shrunk)fullHeight=height
    shrunk=false
  }else if(reduced){
    shrunk=true
    shell.classList.add('typing')
  }else if(shrunk){
    // Android can dismiss the keyboard without blurring the textarea.
    shell.classList.remove('typing')
    shrunk=false
    fullHeight=height
  }
}
shell.addEventListener('focusin',event=>{
  if(touch.matches&&event.target.matches('textarea,input[type=search],input:not([type])'))shell.classList.add('typing')
  schedule()
})
shell.addEventListener('focusout',schedule)
window.addEventListener('orientationchange',()=>{fullHeight=0;shrunk=false;schedule()})
function fit(){
  frame=0
  if(viewport&&viewport.scale>1.01)return
  const bottom=historyBox.scrollHeight-historyBox.scrollTop-historyBox.clientHeight
  const height=viewport?.height||window.innerHeight
  keyboard(height)
  const offset=viewport?.offsetTop||0
  shell.style.setProperty('--visible-height',height+'px')
  shell.style.setProperty('--visible-top',offset+'px')
  if(bottom<75||document.activeElement===input)historyBox.scrollTop=historyBox.scrollHeight
}
function schedule(){
  if(!frame)frame=requestAnimationFrame(fit)
}
for(const target of [window,viewport])target?.addEventListener('resize',schedule)
viewport?.addEventListener('scroll',schedule)
for(const name of ['focus','blur'])input.addEventListener(name,()=>{
  schedule()
  setTimeout(schedule,350)
})
window.addEventListener('pageshow',schedule)
fit()
