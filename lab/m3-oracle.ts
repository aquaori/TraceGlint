// Test-only, independent CDP oracle for the synthetic lease's fresh page.
import type {CDPSession} from 'playwright-core'
export async function oracle(browser:CDPSession,target:string){
 const sid=(await browser.send('Target.attachToTarget',{targetId:target,flatten:false})).sessionId
 let serial=0
 const event=(type:string)=>new Promise<any>((resolve,reject)=>{
  const cb=(p:any)=>{if(p.sessionId!==sid)return;const v=JSON.parse(p.message);if(v.method===type){clearTimeout(t);browser.off('Target.receivedMessageFromTarget',cb);resolve(v.params)}}
  const t=setTimeout(()=>{browser.off('Target.receivedMessageFromTarget',cb);reject(Error('missing owned fixture '+type))},4500);browser.on('Target.receivedMessageFromTarget',cb)
 })
 const send=async(method:string,params:any={})=>{
  const id=++serial,reply=new Promise<any>((res,rej)=>{
   const cb=(p:any)=>{if(p.sessionId!==sid)return;const v=JSON.parse(p.message);if(v.id===id){clearTimeout(t);browser.off('Target.receivedMessageFromTarget',cb);if(v.error)rej(Error('fixture oracle '+method+': '+v.error.message));else res(v.result)}}
   const t=setTimeout(()=>{browser.off('Target.receivedMessageFromTarget',cb);rej(Error('fixture oracle timeout '+method))},6000);browser.on('Target.receivedMessageFromTarget',cb)
  });reply.catch(()=>{})
  await browser.send('Target.sendMessageToTarget',{sessionId:sid,message:JSON.stringify({method,id,params})});return reply
 }
 const run=async(expression:string)=>(await send('Runtime.evaluate',{expression,returnByValue:true})).result.value
 return {event,send,run,close:()=>browser.send('Target.detachFromTarget',{sessionId:sid})}
}
