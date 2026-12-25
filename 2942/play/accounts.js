import {leaderboards} from './ranks.js?v=15'
import {project} from './config.js'
import {Journal,empty,summary,apply,validate} from './pilot-services.js?v=14'
const $=s=>document.querySelector(s)
const panel=$('#panel'),button=$('#pilot'),fields=$('#fields'),copy=$('#copy'),choices=$('#choices')
const note=text=>$('#problem').textContent=text
const reason=e=>e.code==='otp_expired'?'That code is invalid or expired. Use the newest code or request another.':
  e.code==='23505'?'That callsign is taken. Choose another.':
  e.message==='revision_conflict'?'The save changed on another device. Reload before continuing.':
  e.status===429?'Too many attempts. Wait a minute before trying again.':
  e.name==='AuthApiError'?e.message:e.publicMessage||'Unable to connect. Your progress has not been replaced. Try again.'
const issue=publicMessage=>Object.assign(Error(publicMessage),{publicMessage})
function page(title,...lines){
  $('#heading').textContent=title;copy.replaceChildren();choices.replaceChildren();note('')
  for(const line of lines){const p=document.createElement('p');p.textContent=line;copy.append(p)}
  if(!panel.open)panel.showModal()
  panel.scrollTop=0
  fields.onsubmit=e=>e.preventDefault()
}
function action(label,fn,submit=false){
  const b=document.createElement('button');b.type=submit?'submit':'button';b.textContent=label;choices.append(b)
  const invoke=async e=>{
    e.preventDefault()
    if(fields.inert)return
    fields.inert=true;note('')
    try{await fn()}catch(err){note(reason(err))}
    finally{fields.inert=false;copy.querySelector('input')?.focus()}
  }
  if(submit)fields.onsubmit=invoke;else b.onclick=invoke
}
function input(label,autocomplete,pattern){
  const l=document.createElement('label'),i=document.createElement('input')
  l.textContent=label;i.required=true;i.autocomplete=autocomplete
  if(autocomplete==='email'){i.type='email';i.maxLength=254}
  if(autocomplete==='one-time-code'){i.inputMode='numeric';i.maxLength=10}
  if(pattern)i.pattern=pattern
  l.append(i);copy.append(l);i.focus()
  return ()=>i.value.trim()
}
export function setup(frame,status){
  let client,owner=null,journal=null,guest=null,expected=null,loaded=false,verifying=false,returning=false
  const ranks=leaderboards(frame,()=>client,()=>expected&&loaded?owner:null)
  const notify=t=>status.textContent=t
  const close=()=>{panel.close();frame.contentDocument?.querySelector('canvas')?.focus()}
  const back=()=>action('Back to game',close)
  const reload=()=>location.reload()
  const leave=async()=>{
    if(journal){await journal.flush();if(journal.queue.length)throw issue('Sync pending. Resolve the save before signing out.')}
    const {error}=await client.auth.signOut({scope:'local'})
    if(error)throw error
    journal?.stop()
    reload()
  }
  const rpc=async params=>{
    const {data,error}=await client.rpc('pilot_2942',{...params,p_owner:owner}).abortSignal(AbortSignal.timeout(12000))
    if(error)throw error
    if(data?.save)validate(data.save)
    return data
  }
  const read=()=>rpc({p_op:'read'})
  function launch(state=null){
    expected=!!state
    window.flightSeed=state?JSON.stringify(validate(state)):''
    frame.src='pilot-game.html?v=15'
  }
  function accept(event){
    if(event?.v!==1||event.game!=='2942'||!event.data)return
    const {type,data}=event
    if(type==='failure'){notify('Load failed');return}
    try{
      if(type==='ready'){
        if(data.account!==expected)throw Error('Unexpected save scope')
        loaded=true
        ranks.ready(data.difficulty)
        if(!expected)guest=validate(data.snapshot)
        notify(expected?(journal.queue.length?'Sync pending':'Cloud ready'):data.persistent?'Local saves':'Session only')
        if(returning&&!expected&&owner){
          returning=false
          page('Loading pilot…')
          signedIn(true).catch(unavailable)
        }else if(project)button.hidden=false
      }else if(loaded){
        if(['rankStart','rankWave','rankEnd'].includes(type)){
          if(expected)ranks.track(type,data)
          return
        }
        if(expected){
          const request=journal.accept(event)
          if(type==='clear')ranks.track(type,data,request,journal)
        }
        else apply(guest,event)
      }
    }catch{notify('Invalid save');page('Save unavailable','Your previous save is unchanged.');action('Reload',reload)}
  }
  function login(){
    page('Pilot sign-in','Enter your email to sign in or create an account. Switching pilots restarts the game at the menu. Only mission checkpoints carry over.')
    const email=input('Email address','email')
    action('Send sign-in code',async()=>{
      const address=email()
      const {error}=await client.auth.signInWithOtp({email:address,options:{shouldCreateUser:true,emailRedirectTo:location.origin+'/2942/play/'}})
      if(error)throw error
      codeForm(address)
    },true)
    back()
  }
  function codeForm(address){
      page('Enter your code','Enter the latest code sent to '+address+'. You can check your email on any device.')
      const token=input('Email code','one-time-code','[0-9]{6,10}')
      action('Verify code',async()=>{
        verifying=true
        try{
          const {data,error}=await client.auth.verifyOtp({email:address,token:token(),type:'email'})
          if(error)throw error
          owner=data.user.id
          try{await signedIn(true)}catch(e){unavailable(e)}
        }finally{verifying=false}
      },true)
      action('Change email or resend',login);back()
  }
  function nameForm(row,after){
    page(row?'Edit pilot':'Choose a callsign','Use 3–20 letters, numbers or underscores. Callsigns are unique regardless of capitalization.')
    const name=input('Pilot callsign','nickname','[A-Za-z0-9_]{3,20}')
    action(row?'Save callsign':'Create pilot',async()=>{
      const result=await rpc({p_op:row?'rename':'create',p_name:name()})
      if(row){journal.row.name=result.name;button.textContent=result.name;profile()}
      else after(result)
    },true)
    if(row)back();else action('Sign out',leave)
  }
  async function replace(row,op,save){
    const result=await rpc({p_op:op,p_request:crypto.randomUUID(),p_revision:row.revision,p_save:save})
    if(!result.save)throw issue('Save unavailable.')
    if(journal){journal.stop();localStorage.removeItem(journal.key)}
    reload()
  }
  function choose(row){
    if(!guest||(!Object.keys(guest.profile.records).length&&!Object.keys(guest.arrivals).length&&
      guest.profile.music===7&&guest.profile.effects===7&&guest.profile.difficulty===1)){reload();return}
    if(localStorage.getItem('2942:outbox:1:'+owner)){reload();return}
    page('Welcome, '+row.name,'Guest on this device',''+summary(guest),row.save?'Your cloud save':'No cloud progress yet',row.save?summary(row.save):'',
      'Copying guest progress leaves the guest copy here.'+(row.save?' Your current cloud save will be available to restore.':''))
    action(row.save?'Keep cloud progress':'Copy guest progress',row.save?reload:()=>replace(row,'transfer',guest))
    if(row.save)action('Replace cloud with guest…',()=>{
      page('Replace cloud save?',summary(guest),'This replaces your pilot’s campaign, upgrades, scores and settings. One previous version is kept.')
      action('Cancel',()=>choose(row));action('Confirm transfer',()=>replace(row,'transfer',guest))
    })
    else action('Start a new pilot instead',reload)
    action('Sign out',leave)
  }
  async function conflict(){
    const row=await read()
    const detail=s=>summary(s)+' · Music '+s.profile.music*10+'% · Effects '+s.profile.effects*10+'% · '+['Cadet','Normal','Ace'][s.profile.difficulty]
    page('Two saves found','Cloud • '+detail(row.save||empty()),'This device • '+detail(journal.state),'Choose which version to keep. The other device may still be playing.')
    action('Compare again',conflict)
    action('Use cloud and discard pending changes',()=>{
      page('Discard unsynced progress?','Only the cloud version will remain.')
      action('Cancel',conflict);action('Discard changes',()=>{journal.stop();localStorage.removeItem(journal.key);reload()})
    })
    action('Keep this device and back up cloud',()=>replace(row,'transfer',journal.state))
  }
  function profile(){
    if(journal.conflict){page('Checking cloud save…');conflict().catch(e=>{note(reason(e));action('Retry',conflict)});return}
    const row=journal.row
    page(row.name,summary(journal.state),'Joined '+new Date(row.joined).toLocaleDateString(),
      journal.queue.length?'Changes pending':row.saved?'Cloud save • '+new Date(row.saved).toLocaleString():'Play to create your first save.',
      'To bring in another guest save, sign out and sign back in from that guest game.')
    back()
    if(journal.queue.length)action('Retry sync',async()=>{await journal.flush();profile()})
    action('Edit callsign',()=>nameForm(row))
    if(row.backup&&!journal.queue.length)action('Restore previous save…',()=>{
      page('Restore previous save?','This swaps the current save with the copy kept before your last transfer.')
      action('Cancel',profile);action('Restore and restart',()=>replace(row,'undo',null))
    })
    action('Sign out on this device',leave)
  }
  async function signedIn(justVerified){
    const row=await read()
    if(!row){nameForm(null,justVerified?choose:reload);return}
    if(justVerified){choose(row);return}
    button.textContent=row.name;button.onclick=profile
    journal=new Journal(owner,row,localStorage,rpc,notify)
    if(journal.conflict){await conflict();return}
    await journal.flush()
    if(journal.conflict){await conflict();return}
    launch(journal.state)
    window.addEventListener('online',()=>journal.flush())
    document.addEventListener('visibilitychange',()=>journal.flush())
    setInterval(()=>{if(journal.queue.length)journal.flush()},15000)
  }
  panel.oncancel=e=>{e.preventDefault();if(!fields.inert&&loaded&&(!owner||expected&&!journal?.conflict))close()}
  function blocked(expired){
    journal?.stop();frame.removeAttribute('src');loaded=false
    ranks.stop()
    window.flightSeed=''
    button.hidden=true
    page(expired?'Signed out':'Session changed',expired?'Reload and sign in again to resume. Pending saves stay on this browser for the original pilot.':'Reload to load the current pilot. Pending saves remain with the original account.')
    action('Reload',reload)
  }
  async function start(){
    if(!project){launch();return}
    try{
      const {createClient}=await import('./supabase.js')
      client=createClient(project.url,project.key,{auth:{flowType:'pkce',persistSession:true,autoRefreshToken:true,detectSessionInUrl:false,storageKey:'2942-pilot-auth-v1'}})
      const params=new URLSearchParams(location.search)
      if(params.has('code')||params.has('error')||location.hash.includes('error=')){
        history.replaceState(null,'',location.pathname)
        const existing=await client.auth.getSession()
        if(!existing.data.session){
          const fail=()=>{
            page('Sign-in link unavailable','Return to the game and choose Sign in to request a fresh email code.')
            action('Return to game',reload)
          }
          if(!params.get('code'))return fail()
          const exchange=await client.auth.exchangeCodeForSession(params.get('code'))
          if(exchange.error||!exchange.data.session)return fail()
          returning=true
        }
      }
      const {data,error}=await client.auth.getSession()
      if(error)throw error
      if(data.session){
        const result=await client.auth.getUser()
        if(result.error)throw result.error
        owner=result.data.user.id
      }
      client.auth.onAuthStateChange((event,session)=>{
        if(!verifying&&event!=='INITIAL_SESSION'&&(session?.user.id??null)!==owner)blocked(event==='SIGNED_OUT')
      })
      if(!owner){button.onclick=login;launch();return}
      if(returning){launch();return}
      if(!navigator.locks)throw issue('This browser does not support safe save locking. Try a current browser.')
      navigator.locks.request('2942-save-'+owner,{ifAvailable:true},async lock=>{
        if(!lock){page('Pilot already active','Close your other game tab, then reload.');action('Reload',reload);return}
        try{await signedIn(false)}catch(e){unavailable(e)}
        await new Promise(resolve=>addEventListener('pagehide',resolve,{once:true}))
      }).catch(unavailable)
    }catch(e){unavailable(e)}
  }
  function unavailable(e){
    page('Pilot unavailable',reason(e))
    action('Retry',reload)
    if(client)action('Sign out and play as guest',leave)
  }
  addEventListener('pageshow',e=>{if(e.persisted)reload()})
  return {accept,start}
}
