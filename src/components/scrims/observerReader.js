import { ObjectiveTracker } from './observerObjectives.js';
// Browser-only observer reader. Input stays on this device.
const digits = ["000012231000000038ddddb9000002addb9ade910019eb40004df8003bc6000006fb107da1000001de508f80000000ae70bf600000007fa0bf600000007fb0bf500000007fc0bf500000007fc0bf500000007fb0ae600000007fb09f70000000ae908e80000001be704ca3000004fd301af9000009fa0005eeb636cfc300006cffeffd50000002678743000000000000000000", "00000000000000000037c90000000004bffe200000018bbcff100000039956ff100000013001ff100000000001ff100000000002ef100000000002ef100000000002ef100000000002ef200000000002ef100000000002ef100000000002ff100000000002ff100000000002ff200000000000ee10000003678bffb7661039ffffffffff700266666666651000000000000000", "000012320000000038cdeecb300003bedb9adec40029fa30003cfa004bb5000006fc201540000004fd300000000003ed300000000006fa00000000001cf70000000002bf81000000002afb2000000004cfa2000000006cfa1000000006dd80000000006dd70000000004dc500000000019d700000000007ffd77777766108fffffffffff702566666666651000000000000000", "000022331000000059ddeeca300004ceda9befb4003be920003dfa005ca4000006fc101630000004fd300000000004fd200000000008f900000000018db40000005bffda200000006efffc5000000000247dd8000000000005fd400000000000cf8000000000009fa0af80000000af808fc4000004ff603afe95349ffa0003beffefffa3000013798865000000000000000000", "0000000001000000000004bc40000000002aff70000000008dff7000000003ccff700000004ac5bf700000006e808f70000006ca008f7000002ac5008f7000029c70009f700005ca20009f70005ba300009f70008d7000009f8000cfa65556dfc730dfffffffffffc324555554dfc510000000009f7000000000008f7000000000009f70000000000026000000000000000000", "0011000000100007ddddccccb7001affcbbbbba5001af800000000001bb400000000002bb400000000002bb300000000003ca400000000004dfdcffffc10004dffcbadffd6002aa700004afc100000000003ef700000000000af9000000000008fa000000000009fa03840000001cf707db3000007fe303afe8435bff80003beffefff70000013788853000000000000000000", "000001220000000004abddcb2000005adc99ceb40004bd820029d80006da00000174001ad500000000002ca200000000005d8100221000007ea7aefffe50008ffcb968cff8008ff9100018fd208fd4000001cf707ea2000000af906d910000008fa05cc20000009f901ad6000000cf7007fb100005fe4002cfc6349ff800003affdeff81000000468765000000000000000000", "001100111111006adddddddddc505accccccccff700000000017fb200000000006d700000000005ca10000000000be500000000007e900000000000be400000000007f800000000000cf400000000005fa000000000009f600000000003de100000000005dc000000000009e700000000000ae600000000002cf400000000003de300000000000340000000000000000000000", "000023330000000058cddcca300003cdb878bdc4002ae910001bfb103cb4000004fc205db3000003fd304cb3000004fc3009d8000008fa0003cc83028eb300005cfffffd4000009efcabff810018e830002aea105da2000002ed509f70000000afa0af700000009fb09f80000000bf906ec3000003ff6029fd73017dfa0003befdddefa3000003689875000000000000000000", "000012320000000048ddddb8000003ceda9bde70002afa40006fe6005dc5000009fa008f90000004fd308f80000002dd509f80000000cf708fa0000001df805dd5000005ff903bfb40004dff9003dffcbbcbdf800048dddb65cf700000133000cd500000000003ed300120000007fa003ab500003df60019fe8448df910002bfffefea10000024789742000000000000000000"];
// MLBB observer, 16:9. Input is a 256 x 646 strip of RGBA or RGB.
// 256 x 50 scoreboard, then left and right side panels 128 x 464 each,
// then a 256 x 48 strip of objective counters and the 256 x 84 notification area.
const templates = digits.map(s=>Float32Array.from(s,c=>parseInt(c,16)/15))
function gameClock(raw,ch=4){
  const stripe=new Float32Array(16*21)
  let secs=0,err=0,margin=10
  for(const base of [96,112,134,150]){
    let h=0
    for(let y=17;y<38;y++) {
      let p=(256*y+base-1)*ch
      for(let x=0;x<16;x++,p+=ch) stripe[h++]=Math.min(1,Math.max(0,(Math.min(raw[p],raw[p+1],raw[p+2])-60)/95))
    }
    let best=Infinity,second=Infinity,number=-1
    for(let n=0;n<10;n++){
      const model=templates[n]
      let local=Infinity
      for(let shift=0;shift<3;shift++){
        let v=0,k=0,j=shift
        for(let y=0;y<21;y++,j+=2){
          for(let x=0;x<14;x++){const delta=stripe[j++]-model[k++];v+=delta*delta}
          if(v>local)break
        }
        local=Math.min(local,v)
      }
      if(local<best){second=best;best=local;number=n}
      else if(local<second)second=local
    }
    err=Math.max(err,best/294)
    margin=Math.min(margin,(second-best)/294)
    secs=secs*10+number
  }
  const s=secs%100
  return {sec:Math.floor(secs/100)*60+s,err,margin,valid:s<60 && err<.11 && margin>.006}
}
function panel(raw,i,ch=4){
  const cy=Math.round(109+89.45*(i%5)),cx=i<5?41:218
  let red=0,bright=0,hp=0,black=0,gray=0
  for(let y=cy-12;y<=cy+12;y++){
    let j=(y*256+cx-15)*ch
    for(let x=0;x<31;x++,j+=ch){
      const r=raw[j],g=raw[j+1],b=raw[j+2]
      red+=(r>95 && r>g+60 && r>b+40 && r>2*g)
      gray+=(Math.max(r,g,b)-Math.min(r,g,b)<22)
      bright+=r+g+b
    }
  }
  for(let y=cy+30;y<=cy+36;y++){
    let j=(y*256+cx-22)*ch
    for(let x=0;x<45;x++,j+=ch){
      const r=raw[j],g=raw[j+1],b=raw[j+2]
      black+=Math.max(r,g,b)<70
      hp+=(g>100 && g>r*1.4 && g>b*1.2)
    }
  }
  return {red,light:bright/2325,hp,black,gray}
}
class ObserverReader{
  constructor(){
    this.objectives=new ObjectiveTracker(templates)
    this.states=Array.from({length:10},()=>({phase:0,ref:0,up:0,down:0}))
    this.clock=null; this.previous=null; this.lastGood=null; this.samples=0;this.seen=0
    this.lastTime=null; this.startClock=null;this.gaps=0
  }
  sample(raw,t,ch=4){
    if(!Number.isFinite(t) || (this.lastTime!==null && t-this.lastTime<.085))return []
    this.lastTime=t;this.samples++
    const c=gameClock(raw,ch),prior=this.previous
    this.previous=c.valid?{sec:c.sec,t}:null
    if(!c.valid)return []
    const gap=this.lastGood===null?Infinity:t-this.lastGood
    const fits=(s,dt)=>c.sec>=s && c.sec-s<=dt+1.25
    if((this.clock===null||gap>1.5) && (!prior || t-prior.t>1.4 || !fits(prior.sec,t-prior.t)))return []
    if(this.clock!==null && !fits(this.clock,gap))return []
    if(this.lastGood!==null && gap>1.5)this.gaps++
    this.seen++;this.clock=c.sec;this.lastGood=t
    if(this.startClock===null)this.startClock=c.sec
    const out=this.objectives.sample(raw,ch,c.sec,t)
    this.states.forEach((s,i)=>{
      const f=panel(raw,i,ch)
      const alive=f.hp>32 && f.black<275
      const down=f.hp<6 && f.black>285 && f.red>38 && f.light<70 && f.light<s.ref*.84
      if(alive){
        s.down=0
        s.up++
        if(s.up>=3) {
          s.ref=(s.phase===1 && s.ref>0) ? .92*s.ref+.08*f.light:f.light
          s.phase=1
          s.lastLife=t
        }
        return
      }
      s.up=0
      if(s.phase!==1 || !down){s.down=0;return}
      if(!s.down || t-s.prior>1.1){
        s.onset={slot:i,elapsedSeconds:c.sec,videoSeconds:Math.round(t*1000)/1000,check:gap>1.25 || t-s.lastLife>6}
        s.down=0
      }
      s.down++;s.prior=t
      if(s.down>=3 && t-s.onset.videoSeconds>=.26){
        s.phase=2;s.down=0
        out.push(s.onset)
      }
    })
    return out
  }
}
// Only capture the game feed. No audio, recording, network requests or automatic database writes.
async function shareGameWindow(){
  if(!navigator.mediaDevices?.getDisplayMedia)throw Error('Fitur berbagi tidak tersedia. Buka file di Chrome atau Edge desktop, atau pilih MP4.')
  const stream=await navigator.mediaDevices.getDisplayMedia({
    video:{displaySurface:'window',width:{ideal:1920},height:{ideal:1080},frameRate:{ideal:15}},audio:false
  })
  const v=stream.getVideoTracks()[0],surface=v?.getSettings().displaySurface
  if(!v || (surface && surface!=='window')){
    stream.getTracks().forEach(t=>t.stop())
    throw Error('Pilih satu jendela Mobile Legends, lalu coba lagi.')
  }
  return stream
}
function sensor(video){
  const canvas=document.createElement('canvas');canvas.width=256;canvas.height=646
  const ctx=canvas.getContext('2d',{willReadFrequently:true})
  if(!ctx)throw Error('Browser tidak mendukung pembacaan video.')
  return ()=>{
    const w=video.videoWidth/1920,h=video.videoHeight/1080
    if(Math.abs(w/h-1)>.017)throw Error('Rasio gambar di luar 16:9. Pakai game penuh tanpa bingkai atau MP4 1920 × 1080.')
    ctx.drawImage(video,832*w,0,256*w,50*h,0,0,256,50)
    ctx.drawImage(video,0,336*h,128*w,464*h,0,50,128,464)
    ctx.drawImage(video,1792*w,336*h,128*w,464*h,128,50,128,464)
    ctx.drawImage(video,572*w,0,128*w,48*h,0,514,128,48)
    ctx.drawImage(video,1248*w,0,128*w,48*h,128,514,128,48)
    ctx.drawImage(video,704*w,152*h,512*w,168*h,0,562,256,84)
    return ctx.getImageData(0,0,256,646).data
  }
}

export { ObserverReader, shareGameWindow, sensor }
