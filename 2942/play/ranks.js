const missions=['All missions','Sun Reef','Iron Port','Storm Eye','Inferno Strait','Abyssal Gate','Frozen Dominion']
const ships=['All ships','Halo','Specter','Titan','Nova','Eclipse']
const tiers=['Cadet','Normal','Ace']
const fmt=n=>Number(n).toLocaleString('en-US')
const el=id=>document.getElementById(id)
function node(type,text){
  const n=document.createElement(type)
  n.textContent=text
  return n
}
export function leaderboards(frame,client,owner){
  const dialog=el('board'),stage=el('stage'),craft=el('craft'),tier=el('tier')
  const rows=el('leaders'),mine=el('mine'),result=el('result'),priorButton=el('previous')
  const btn=el('ranks'),join=el('join'),note=el('ranknote')
  let span='all',prior=false,version=0,enabled=false,noticeTimer
  let run=null,chain=Promise.resolve(),status=''
  for(const [select,items,offset] of [[stage,missions,0],[craft,ships,-1],[tier,tiers,0]]){
    items.forEach((name,i)=>select.add(new Option(name,String(i+offset))))
    select.onchange=refresh
  }
  function membership(){
    join.hidden=!owner()
    join.textContent=enabled?'Turn off ranked play':'Enable ranked play'
    btn.classList.toggle('ranked',enabled)
    el('participation').textContent=!owner()?'Sign in to compete and track your personal bests.':
      enabled?(status||'Ranked on this browser. Start a new campaign with Halo to qualify.') :
      'Opt in on this browser to publish your callsign and scores from new campaign runs. Start with Halo on Sun Reef.'
  }
  function notify(message){
    status=message
    membership()
    note.textContent=message
    note.hidden=false
    clearTimeout(noticeTimer)
    noticeTimer=setTimeout(()=>note.hidden=true,4600)
  }
  function stop(){
    enabled=false;run=null;version++;status='';note.hidden=true
    if(dialog.open)dialog.close()
    btn.disabled=true
  }
  function ready(difficulty){
    tier.value=String(difficulty??1)
    btn.disabled=false
    try{enabled=!!owner()&&localStorage.getItem('2942:rank14:'+owner())==='yes'}catch{enabled=false}
    membership()
    if(location.hash==='#ranks'){
      history.replaceState(null,'',location.pathname+location.search)
      btn.click()
    }
  }
  join.onclick=()=>{
    if(!owner())return
    enabled=!enabled
    if(!enabled)run=null
    status=''
    try{localStorage.setItem('2942:rank14:'+owner(),enabled?'yes':'no')}catch{status='Preference applies only to this tab.'}
    membership()
  }
  btn.onclick=()=>{dialog.showModal();dialog.scrollTop=0;membership();refresh()}
  el('dismiss').onclick=()=>dialog.close()
  dialog.onclose=()=>{version++;frame.contentDocument?.querySelector('canvas')?.focus()}
  el('refresh').onclick=refresh
  priorButton.onclick=()=>{prior=!prior;refresh()}
  for(const b of dialog.querySelectorAll('[data-span]'))b.onclick=()=>{
    span=b.dataset.span;prior=false
    for(const option of dialog.querySelectorAll('[data-span]'))option.setAttribute('aria-pressed',String(option===b))
    refresh()
  }
  async function refresh(){
    const id=++version
    rows.replaceChildren();mine.replaceChildren()
    priorButton.hidden=span==='all'
    priorButton.textContent=prior?'Current':'Previous'
    el('dates').textContent=''
    result.textContent='Loading standings…'
    try{
      const {data,error}=await client().rpc('board14',{span,prior,tier:+tier.value,stage:+stage.value,craft:+craft.value}).abortSignal(AbortSignal.timeout(10000))
      if(id!==version)return
      if(error||!Array.isArray(data?.rows))throw Error()
      el('dates').textContent=data.end?data.start+' to '+data.end+' UTC':'Lifetime standings'
      const me=data.personal
      if(me){
        mine.append(node('small','YOUR BEST   /   #'+me.place),node('strong',fmt(me.score)+' pts'))
        for(const [n,score] of Object.entries(me.breakdown))mine.append(node('span',missions[n]+'  '+fmt(score)))
      }else if(owner())mine.append(node('span','No personal best for these filters yet.'))
      result.textContent=data.total?('Top '+data.rows.length+' of '+fmt(data.total)+' · Best per mission'):'No ranked clears here yet.'
      for(const row of data.rows){
        const tr=document.createElement('tr')
        if(row.mine)tr.className='self'
        tr.append(node('td',String(row.place).padStart(2,'0')),node('td',row.name),node('td',row.clears),node('td',fmt(row.score)))
        rows.append(tr)
      }
    }catch{if(id===version)result.textContent='Rankings unavailable. Refresh to retry. Game saves are separate.'}
  }
  async function submit(op,body){
    const {data,error}=await client().rpc('flight14',{op,body}).abortSignal(AbortSignal.timeout(10000))
    if(error)throw error
    return data
  }
  function track(type,data,request,journal){
    if(!enabled||!owner())return
    if(type==='rankStart')run={pilot:owner(),level:data.mission}
    const attempt=run
    if(!attempt)return
    if(type==='clear'||type==='rankEnd')run=null
    if(type==='rankEnd')notify('Ranked run ended. Retries are unranked.')
    chain=chain.then(async()=>{
      if(!enabled||owner()!==attempt.pilot||attempt.failed)return
      if(type==='rankEnd'){
        await submit('end',{ticket:attempt.ticket})
      }else if(type==='rankStart'){
        attempt.ticket=(await submit('start',data)).ticket
        notify('Ranked · '+missions[data.mission]+' / '+tiers[data.difficulty])
      }else if(type==='rankWave'){
        await submit('wave',{...data,ticket:attempt.ticket})
      }else if(type==='clear'){
        await journal.flush()
        if(!request||journal.conflict||journal.stopped||journal.queue.length||!enabled||owner()!==attempt.pilot)throw Error()
        const response=await submit('finish',{...data.report,ticket:attempt.ticket,request})
        notify(missions[attempt.level]+' · '+fmt(response.points)+' ranked points')
        if(dialog.open)refresh()
      }
    }).catch(e=>{
      attempt.failed=true
      if(owner()!==attempt.pilot||!enabled)return
      const hint={prior_clear_required:'Clear the previous ranked mission first.',ship_locked:'Qualify this ship with a ranked clear.',cooldown:'Wait five seconds before retrying.'}
      notify('Unranked · '+(hint[e?.message]||'Run check failed. Normal saves continue.'))
    })
  }
  return {track,ready,stop}
}
