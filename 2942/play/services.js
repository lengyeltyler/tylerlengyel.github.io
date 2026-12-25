// Versioned seam for pilot accounts, compare-and-swap cloud writes and ranked play.
// Never trust a local total as a ranked result. Ranked servers must verify run evidence.
export function connectPilot({identity, saves, leaderboard, onStatus}) {
  let pending = Promise.resolve()
  const accept = event => {
    if (event?.game !== '2942' || event.v !== 1 || !event.data) return
    const {type,data} = event
    if(type==='ready') onStatus(data.persistent?'Local saves':'Session only')
    if(type==='failure') onStatus('Load failed')
    if(!['profile','checkpoint','clear'].includes(type))return
    pending = pending.then(async()=>{
      const user=await identity.current()
      if(!user)return // Guest files live in Godot's persistent user:// filesystem.
      if(type==='clear')return leaderboard.recordUnverified(user,data)
      const slot=type==='profile'?'profile':'arrival/'+data.difficulty+'/'+data.level
      await saves.enqueue(user,slot,event)
    }).catch(()=>onStatus('Sync pending'))
  }
  return {accept,drain:()=>pending}
}
export function guest(onStatus){
  return connectPilot({identity:{current:()=>null},onStatus})
}
