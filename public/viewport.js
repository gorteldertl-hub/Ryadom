const viewport=window.visualViewport
const shell=document.querySelector('#shell')
const historyBox=document.querySelector('#history')
const input=document.querySelector('#composer textarea')
let frame
function fit(){
  frame=0
  if(viewport&&viewport.scale>1.01)return
  const bottom=historyBox.scrollHeight-historyBox.scrollTop-historyBox.clientHeight
  const height=viewport?.height||window.innerHeight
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
