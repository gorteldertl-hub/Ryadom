const groups=[
  ['Смайлы','😀 😃 😄 😁 😆 😅 😂 🤣 🥲 😊 😇 🙂 🙃 😉 😌 😍 🥰 😘 😋 😛 😜 🤪 🤔 🫡 🤭 🤫 🫣 🥹 🥺 😢 😭 😔 😤 😠 😡 🤯 😱 🥶 🥵 😴 🤤 😎 🤓 🥳 🙄 😬 😮 😐 🫠 💀 🤡 👽 👻 💩'],
  ['Сердца','❤️ 🧡 💛 💚 💙 💜 🖤 🤍 🤎 🩷 🩵 🩶 💔 ❤️‍🔥 ❤️‍🩹 💕 💞 💓 💗 💖 💘 💝 💟 💋 🫶 🌹 💐 💌'],
  ['Жесты','👍 👎 👊 ✊ 🤝 👋 🤚 ✋ 🖐️ 👌 🤌 🤏 ✌️ 🤞 🫰 🤟 🤘 🤙 👈 👉 👆 👇 ☝️ 🫵 👏 🙌 👐 🤲 🙏 💪 🫂 👀 🤦 🤷'],
  ['Игры','🎮 🕹️ 🎧 🎤 💻 🖥️ 🎲 ♟️ 🃏 🎯 🏆 🥇 🥈 🥉 ⚽ 🏀 🏐 🏓 🎳 ⚔️ 🛡️ 🏹 🧩 🚀 🏁 🔥 💥 ⚡ 💯 ✅ ❌'],
  ['Природа','🐶 🐱 🐭 🐹 🐰 🦊 🐻 🐼 🐨 🐯 🦁 🐸 🐵 🦄 🐥 🦋 🐝 🐙 🐬 🐳 🐾 🌸 🌻 🌷 🌿 🍀 🌲 ☀️ 🌙 ⭐ ✨ 🌈 ☁️ ❄️ 🌊'],
  ['Еда','🍏 🍎 🍐 🍊 🍋 🍌 🍉 🍇 🍓 🍒 🍑 🥭 🍍 🥑 🍅 🥐 🍔 🍟 🍕 🌭 🌮 🍜 🍣 🍦 🍩 🍪 🎂 🍫 ☕ 🧋 🥤'],
  ['Символы','🎉 🎊 🎁 🎈 🎵 🎶 🔔 📌 📷 📱 💡 💎 💰 🕒 ⏳ 🚗 ✈️ 🏠 🌍 💤 ❓ ❗ ⛔ ⚠️ ♻️ ➕ ➖ ⬆️ ⬇️ ⬅️ ➡️ ♾️']
]
const $=id=>document.getElementById(id)
const toggle=$('emojiToggle'),panel=$('emojiPanel'),grid=$('emojiGrid'),tabs=$('emojiGroups')
const input=document.querySelector('#composer textarea')
const mobile=matchMedia('(pointer:coarse)')
const hint=$('emojiHint')
function button(text){
  const b=document.createElement('button')
  b.type='button'
  b.textContent=text
  return b
}
function insert(symbol){
  const start=input.selectionStart,end=input.selectionEnd
  if(input.value.length-end+start+symbol.length>input.maxLength){
    hint.textContent='Достигнут лимит сообщения'
    return
  }
  hint.textContent=''
  input.setRangeText(symbol,start,end,'end')
  input.dispatchEvent(new Event('input',{bubbles:true}))
  input.scrollTop=input.scrollHeight
  if(!mobile.matches)input.focus({preventScroll:true})
}
function select(index){
  for(const [i,b] of [...tabs.children].entries())b.setAttribute('aria-pressed',String(i===index))
  grid.replaceChildren()
  for(const symbol of groups[index][1].split(' ')){
    const b=button(symbol)
    b.onclick=()=>insert(symbol)
    grid.append(b)
  }
  grid.scrollTop=0
}
groups.forEach(([title,symbols],i)=>{
  const b=button(symbols.split(' ')[0])
  b.title=title
  b.setAttribute('aria-label',title)
  b.onclick=()=>select(i)
  tabs.append(b)
})
select(0)
export function closeEmoji(){
  panel.hidden=true
  toggle.setAttribute('aria-expanded','false')
  hint.textContent=''
}
toggle.onclick=()=>{
  if(!panel.hidden)return closeEmoji()
  if(mobile.matches)input.blur()
  panel.hidden=false
  toggle.setAttribute('aria-expanded','true')
}
document.addEventListener('pointerdown',e=>{
  if(!panel.hidden&&!panel.contains(e.target)&&!toggle.contains(e.target))closeEmoji()
})
document.addEventListener('keydown',e=>{
  if(!panel.hidden&&e.key==='Escape'){
    closeEmoji()
    toggle.focus({preventScroll:true})
  }
})
$('composer').addEventListener('submit',closeEmoji)
