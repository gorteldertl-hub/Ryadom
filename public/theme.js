;(()=>{
  const groups={
    'Интерфейс':{
      canvas:['Фон сайта','f3f4fa','11131d'],panel:['Панели и список чатов','ffffff','202332'],
      ink:['Основной текст','1d2036','f3f3ff'],muted:['Подписи','696e85','b2b6cb'],
      accent:['Ссылки и акценты','5843db','bbafff'],soft:['Выделение и аватары','eeebff','383258'],
      line:['Разделители','e6e7ef','36394c']
    },
    'Переписка':{
      chat:['Фон чата','f8f8fd','161824'],bar:['Шапка и панель ввода','ffffff','202332'],
      incoming:['Входящие','ffffff','202332'],inText:['Текст входящих','1d2036','f3f3ff'],
      inTime:['Время входящих','696e85','b2b6cb'],outgoing:['Исходящие','5843db','6550d9'],
      outText:['Текст исходящих','ffffff'],outTime:['Время и галочки','eceaff']
    },
    'Кнопки и ввод':{
      primary:['Кнопки и счётчики','5843db','6550d9'],buttonText:['Текст кнопок','ffffff'],
      field:['Поля ввода','f3f4fa','11131d'],fieldText:['Вводимый текст','1d2036','f3f3ff'],
      placeholder:['Подсказки в полях','696e85','a7abc1'],danger:['Удаление','c33456','ff97ad'],
      errorBg:['Фон ошибки','822545'],errorText:['Текст ошибки','ffffff']
    },
    'Навигация':{
      nav:['Панели навигации','ffffff','202332'],navText:['Неактивные вкладки','696e85','b2b6cb'],
      navActive:['Активная вкладка','5843db','bbafff']
    },
    'Статусы':{
      online:['В сети','087652','52dcb1'],dot:['Индикатор сети','13aa79'],offline:['Был в сети','60677e','b2b6cb']
    },
    'Игры':{
      arena:['Фон комнаты','1c1c38'],glow:['Градиент','51488b'],gameText:['Заголовки и имена','ffffff'],
      gameMuted:['Описания','cecee7'],gameLabel:['Метки','bab4ff'],gameButton:['Кнопки комнаты','494961'],
      gameButtonText:['Текст кнопок комнаты','ffffff'],hangup:['Кнопка выхода','b23854'],hangupText:['Текст выхода','ffffff']
    }
  }
  const fields=Object.assign({},...Object.values(groups))
  const root=document.documentElement,system=matchMedia('(prefers-color-scheme: dark)')
  const valid=value=>typeof value==='string'&&/^#[a-f0-9]{6}$/i.test(value)
  const base=mode=>Object.fromEntries(Object.entries(fields).map(([key,[,light,dark]])=>[key,'#'+(mode==='dark'&&dark||light)]))
  let mode='system',saved,draft,current
  try{
    const data=JSON.parse(localStorage.getItem('ryadom-palette'))
    if(data&&Object.keys(fields).every(k=>valid(data[k])))saved=data
    const pref=localStorage.getItem('ryadom-theme')
    if(['light','dark','system'].includes(pref)||pref==='custom'&&saved)mode=pref
  }catch{}
  function brightness(hex){
    const rgb=hex.slice(1).match(/../g).map(x=>parseInt(x,16)/255)
    return rgb.reduce((sum,c,i)=>sum+[.2126,.7152,.0722][i]*(c<=.04045?c/12.92:((c+.055)/1.055)**2.4),0)
  }
  function contrast(a,b){
    const x=brightness(a),y=brightness(b)
    return (Math.max(x,y)+.05)/(Math.min(x,y)+.05)
  }
  function paint(colors){
    for(const key of Object.keys(fields))root.style.setProperty('--'+key,colors[key])
    root.dataset.theme=brightness(colors.panel)<.3?'dark':'light'
    root.style.colorScheme=root.dataset.theme
  }
  function apply(){
    root.dataset.preference=mode
    current=mode==='custom'?saved:base(mode==='system'?(system.matches?'dark':'light'):mode)
    paint(current)
  }
  apply()
  system.addEventListener('change',()=>{if(mode==='system'&&!draft)apply()})
  document.addEventListener('DOMContentLoaded',()=>{
    const $=id=>document.getElementById(id)
    const dialog=$('palette'),group=$('colorGroup'),list=$('colorFields'),hint=$('paletteHint')
    const modes=[...document.querySelectorAll('#themes button'),$('useCustom')]
    $('useCustom').dataset.mode='custom'
    function highlight(){
      for(const button of modes)button.setAttribute('aria-pressed',String(button.dataset.mode===mode))
      rescue.hidden=mode!=='custom'||[['ink','panel'],['navText','nav'],['navActive','nav'],['buttonText','primary'],['fieldText','field']].every(([a,b])=>contrast(current[a],current[b])>=2)
      const c=saved||current
      $('useCustom').querySelector('i').style.background='linear-gradient(115deg,'+c.accent+' 33%,'+c.soft+' 33% 66%,'+c.outgoing+' 66%)'
    }
    function choose(value){
      mode=value
      apply()
      highlight()
      try{
        if(mode==='custom')localStorage.setItem('ryadom-palette',JSON.stringify(saved))
        localStorage.setItem('ryadom-theme',mode)
        $('themeStatus').textContent='Тема сохранена на этом устройстве.'
      }catch{$('themeStatus').textContent='Хранилище недоступно. Тема действует до перезагрузки.'}
    }
    for(const button of modes)button.onclick=()=>{
      if(button=== $('useCustom')&&!saved)openEditor()
      else choose(button.dataset.mode)
    }
    const rescue=document.createElement('button')
    rescue.id='safeTheme'
    rescue.textContent='Вернуть светлую тему'
    rescue.onclick=()=>choose('light')
    document.body.append(rescue)
    highlight()
    for(const title of Object.keys(groups))group.add(new Option(title,title))
    const pairs={ink:'panel',muted:'panel',accent:'panel',inText:'incoming',outText:'outgoing',inTime:'incoming',outTime:'outgoing',buttonText:'primary',fieldText:'field',placeholder:'field',navText:'nav',navActive:'nav',online:'bar',offline:'bar',gameText:'arena',gameButtonText:'gameButton',hangupText:'hangup',errorText:'errorBg'}
    function preview(){
      paint(draft)
      const invalid=list.querySelector('input:invalid')
      $('saveColors').disabled=!!invalid
      const low=Object.keys(pairs).find(key=>{
        return contrast(draft[key],draft[pairs[key]])<3
      })
      hint.textContent=invalid?'Введи шесть цифр HEX, например #5843DB.':low?'Низкий контраст у цвета «'+fields[low][0]+'».':'Нажми на цвет или введи код HEX.'
    }
    function render(){
      list.replaceChildren()
      $('sample').classList.toggle('interfaceSample',group.value==='Интерфейс')
      $('sample').classList.toggle('statusSample',group.value==='Статусы')
      $('sample').classList.toggle('gameSample',group.value==='Игры')
      for(const [key,[name]] of Object.entries(groups[group.value])){
        const row=document.createElement('div')
        row.className='colorRow'
        const title=document.createElement('label'),picker=document.createElement('input'),hex=document.createElement('input')
        title.textContent=name
        picker.id='pick-'+key
        title.htmlFor=picker.id
        picker.type='color'
        hex.id='hex-'+key
        hex.setAttribute('aria-label',name+' HEX')
        hex.pattern='#?[a-fA-F0-9]{6}'
        hex.required=true
        hex.spellcheck=false
        hex.autocomplete='off'
        picker.value=draft[key]
        hex.value=draft[key].toUpperCase()
        picker.oninput=()=>{
          draft[key]=picker.value
          hex.value=picker.value.toUpperCase()
          preview()
        }
        hex.oninput=()=>{
          if(hex.validity.valid)picker.value=draft[key]='#'+hex.value.replace('#','').toLowerCase()
          preview()
        }
        hex.onblur=()=>{if(hex.validity.valid)hex.value=draft[key].toUpperCase()}
        row.append(title,hex,picker)
        list.append(row)
      }
      list.scrollTop=0
      preview()
    }
    function openEditor(){
      draft={...current}
      group.selectedIndex=0
      render()
      dialog.showModal()
    }
    $('editColors').onclick=openEditor
    group.onchange=render
    $('colorBase').onchange=e=>{
      if(!e.target.value)return
      draft=base(e.target.value)
      e.target.selectedIndex=0
      render()
    }
    $('cancelColors').onclick=$('undoColors').onclick=()=>dialog.close()
    dialog.onclose=()=>{draft=null;apply();highlight()}
    $('saveColors').onclick=()=>{
      saved=draft
      choose('custom')
      dialog.close()
    }
  })
})()
