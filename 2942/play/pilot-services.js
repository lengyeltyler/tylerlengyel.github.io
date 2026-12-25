export const empty=()=>({v:1,profile:{records:{},music:7,effects:7,difficulty:1},arrivals:{}})
const object=x=>x!==null&&typeof x==='object'&&!Array.isArray(x)
function check(ok){if(!ok)throw Error('Invalid save. Your existing progress has been left unchanged.')}
function num(x,max=2147483647,min=0){check(Number.isInteger(x)&&x>=min&&x<=max)}
export function validate(state){
  check(state?.v===1&&object(state.profile)&&object(state.arrivals)&&JSON.stringify(state).length<=48000)
  const p=state.profile
  num(p.music,10);num(p.effects,10);num(p.difficulty,2)
  check(object(p.records))
  for(const [k,v] of Object.entries(p.records)){
    check(/^(flux|craft|[0-2]_[0-7]|(shipbest|paint|clears|unlock)[0-4]|mod[0-4]_[0-3])$/.test(k))
    num(v,k==='craft'?4:k.startsWith('paint')?5:k.startsWith('mod')?3:k.startsWith('unlock')?1:2147483647)
  }
  for(const [slot,d] of Object.entries(state.arrivals)){
    check(/^[0-2]_[2-6]$/.test(slot)&&object(d))
    num(d.score);num(d.losses);num(d.craft??0,4)
    const base=d.craft===2?5:3
    num(d.capacity??base,base+2,base);num(d.hp,d.capacity??base,1)
    for(const x of [d.rapid,d.shield,d.recharge,d.delay??1])check(Number.isFinite(x)&&x>=0&&x<=60)
    check((d.delay??1)>0&&object(d.totals??{}))
    for(const [n,v] of Object.entries(d.totals??{})){check(/^[1-5]$/.test(n)&&+n<+slot[2]);num(v,d.score)}
  }
  return state
}
export function apply(state,{type,data}){
  if(type==='profile')state.profile=data
  else if(type==='checkpoint')state.arrivals[data.difficulty+'_'+data.level]=data.arrival
  else if(type!=='clear')return false
  validate(state)
  return true
}
export function summary(state){
  const {records:r}=state.profile
  const best=Math.max(...[0,1,2].map(i=>r[i+'_0']||0))
  const missions=Math.max(1,...Object.keys(state.arrivals).map(k=>+k[2]))
  const fleet=1+[1,2,3,4].filter(i=>r['unlock'+i]).length
  const mods=Object.keys(r).reduce((s,k)=>s+(k.startsWith('mod')?r[k]:0),0)
  return 'Mission '+missions+' / 6  ·  '+fleet+(fleet===1?' ship':' ships')+'  ·  '+mods+' upgrades  ·  '+(r.flux||0)+' Flux  ·  Best '+best.toLocaleString()
}
// An immutable in-flight write followed by one coalesced snapshot per clear.
// Always retain the original owner and revision on retry, even after a reload.
export class Journal {
  constructor(owner,row,store,rpc,notify){
    this.key='2942:outbox:1:'+owner
    this.store=store;this.rpc=rpc;this.notify=notify;this.row=row
    this.queue=JSON.parse(store.getItem(this.key)||'[]')
    for(const item of this.queue)validate(item.p_save)
    if(this.queue[0]?.p_request===row.last){this.queue.shift();this.persist()}
    this.conflict=!!this.queue.length&&this.queue[0].p_revision!==row.revision
    this.state=structuredClone(validate(this.queue.at(-1)?.p_save||row.save||empty()))
  }
  persist(){
    try{
      if(this.queue.length)this.store.setItem(this.key,JSON.stringify(this.queue))
      else this.store.removeItem(this.key)
      this.storageError=false
    }catch{this.storageError=true;this.notify('Storage full')}
  }
  accept(event){
    if(this.stopped)return
    const next=structuredClone(this.state)
    if(!apply(next,event))return
    this.state=next
    let item=this.queue.at(-1)
    if(!item||item.sent||item.p_clear){
      item={p_op:'save',p_revision:this.row.revision+this.queue.length,p_request:crypto.randomUUID()}
      this.queue.push(item)
    }
    item.p_save=structuredClone(this.state)
    if(event.type==='clear')item.p_clear=event.data
    this.persist()
    if(this.conflict){this.notify('Save conflict');return}
    if(!this.storageError)this.notify('Saving…')
    this.timer??=setTimeout(()=>this.flush(),event.type==='clear'?0:1600)
    return item.p_request
  }
  flush(){
    clearTimeout(this.timer);this.timer=null
    if(!this.running)this.running=this.send().finally(()=>this.running=null)
    return this.running
  }
  async send(){
    while(this.queue.length&&!this.stopped&&!this.conflict){
      const item=this.queue[0]
      item.sent=true;this.persist()
      const {sent,...payload}=item
      try{
        const result=await this.rpc(payload)
        if(this.stopped)return
        if(result.last!==item.p_request||result.revision!==item.p_revision+1)throw Error('revision_conflict')
        this.row=result;this.queue.shift();this.persist()
        if(!this.queue.length)this.notify('Cloud saved')
      }catch(e){
        this.conflict=e.message==='revision_conflict'
        this.notify(this.conflict?'Save conflict':'Sync pending')
        return
      }
    }
  }
  stop(){this.stopped=true;clearTimeout(this.timer)}
}
