const http=require('http'),fs=require('fs'),{WebSocketServer}=require('ws');
const srv=http.createServer((q,r)=>{if(q.url.startsWith('/cards.webp')){r.setHeader('Content-Type','image/webp');r.setHeader('Cache-Control','public,max-age=86400');return r.end(fs.readFileSync(__dirname+'/cards.webp'))}r.setHeader('Content-Type','text/html;charset=utf-8');r.end(fs.readFileSync(__dirname+'/index.html'))});
const wss=new WebSocketServer({server:srv}),rooms={},SU=['S','H','D','C'];
const shuf=a=>{for(let i=a.length-1;i>0;i--){const j=Math.random()*(i+1)|0;[a[i],a[j]]=[a[j],a[i]]}return a};
const uid=()=>Math.random().toString(36).slice(2,10);
const isJ=c=>c[0]=='J',rk=c=>+c.slice(1);
const nT=R=>R.n==6&&R.tm=='pairs'?3:2,tOf=(R,s)=>s%nT(R);

function newRound(R){
  const n=R.n,per=n==4?13:9;let d=[];
  for(const s of SU)for(let r=2;r<=14;r++)d.push(s+r);
  d.push('J1','J2');
  if(n==4){ // remove one random joker and one random 2
    const j='J'+(1+(Math.random()*2|0)),x=shuf(d.filter(c=>!isJ(c)&&rk(c)==2))[0];
    d=d.filter(c=>c!=j&&c!=x);
  }
  let h;
  do{shuf(d);h=[];for(let s=0;s<n;s++)h.push(d.slice(s*per,(s+1)*per))}
  while(h.some(x=>x.filter(isJ).length>1)); // nobody holds both jokers
  const st=R.round%n;
  R.g={hands:h,first4:h[st].slice(0,4),starter:st,turn:st,turns:0,phase:n==4?'bid':'suit',
    high:null,trump:null,ib:{},tb:{},tricks:{},pen:{},trick:[],tn:0,last:null,rs:null,per,opMin:0};
  for(let t=0;t<nT(R);t++)R.g.tricks[t]=0;
}

function play(R,seat,c){
  const g=R.g,h=g.hands[seat];
  if(!h.includes(c))return;
  const last=g.tn==g.per-1;
  if(!isJ(c)&&g.trick.length){const led=g.trick[0].c[0];if(c[0]!=led&&led!='J'&&h.some(x=>x[0]==led))return} // must follow suit (joker always allowed)
  if(isJ(c)){
    if(g.tn==0)return; // no joker at all in the first trick
    if(!g.trick.length&&h.some(x=>!isJ(x)))return; // joker cannot lead
    if(last)g.pen[tOf(R,seat)]=1;          // first/last trick penalty
  }
  h.splice(h.indexOf(c),1);g.trick.push({s:seat,c});g.turn=(seat+1)%R.n;
  if(g.trick.length<R.n)return;
  const led=g.trick[0].c[0];
  let w=g.trick.find(x=>isJ(x.c)); // first joker wins; later jokers are plain cards that never win
  if(!w){
    const pick=su=>g.trick.filter(x=>x.c[0]==su).sort((a,b)=>rk(b.c)-rk(a.c))[0];
    w=(g.trump!='N'&&pick(g.trump))||pick(led);
  }
  g.tricks[tOf(R,w.s)]++;g.last={cards:g.trick,w:w.s};g.trick=[];g.turn=w.s;g.tn++;
  if(g.tn==g.per){
    g.rs={};
    for(let t=0;t<nT(R);t++){
      const B=g.tb[t],k=g.tricks[t];
      g.rs[t]=(g.pen[t]||k<B)?-B:Math.round((B+(k-B)/10)*10)/10;
      R.tot[t]=Math.round((R.tot[t]+g.rs[t])*10)/10;
    }
    R.hist.push({tb:{...g.tb},tk:{...g.tricks},rs:{...g.rs}});g.phase='rend';
  }
}

function act(R,seat,m){
  const g=R.g,n=R.n;if(!g||seat<0)return;
  if(m.t=='bid'&&g.phase=='bid'&&g.turn==seat){
    if(m.v!=null){if(!(m.v>=5&&(!g.high||m.v>g.high.v)))return;g.high={v:+m.v,s:seat}}
    g.turns++;g.turn=(seat+1)%n;
    if(g.turns==n){if(!g.high)newRound(R);else{g.phase='suit';g.turn=g.high.s}} // all pass = redeal
  }else if(m.t=='suit'&&g.phase=='suit'&&g.turn==seat&&(SU.includes(m.s)||(m.s=='N'&&n==4))){
    g.trump=m.s;
    if(n==4)g.phase='raise';else{g.phase='bid2';g.turn=g.starter;g.turns=0}
  }else if(m.t=='raise'&&g.phase=='raise'&&g.turn==seat&&m.v>=g.high.v+1){
    g.tb[tOf(R,seat)]=+m.v;g.opMin=Math.max(0,11-m.v);g.phase='opp';g.turn=(seat+1)%4;
  }else if(m.t=='opp'&&g.phase=='opp'&&g.turn==seat&&m.v>=g.opMin){
    g.tb[tOf(R,seat)]=+m.v;g.phase='play';g.turn=g.high.s;
  }else if(m.t=='bid2'&&g.phase=='bid2'&&g.turn==seat&&m.v>=0){
    g.ib[seat]=+m.v;g.turns++;g.turn=(seat+1)%n;
    if(g.turns==6){
      for(let t=0;t<nT(R);t++)g.tb[t]=0;
      for(const s in g.ib)g.tb[tOf(R,+s)]+=g.ib[s];
      for(const t in g.tb)g.tb[t]=Math.max(2,g.tb[t]);
      g.phase='play';g.turn=g.starter;
    }
  }else if(m.t=='play'&&g.phase=='play'&&g.turn==seat)play(R,seat,m.c);
  else if(m.t=='next'&&g.phase=='rend'){R.round++;if(R.round>=n){g.phase='end'}else newRound(R)}
}


const sysMsg=(R,t)=>{R.cc++;R.chat.push({n:'📢',t});R.chat=R.chat.slice(-40)};
const rank=c=>+c.slice(1),cnt=(h,s)=>h.filter(c=>c[0]==s).length,LV={easy:.3,normal:.1,hard:.02};
function est(h){let e=h.filter(isJ).length;for(const s of SU){const cs=h.filter(c=>c[0]==s).map(rank),l=cs.length;
  e+=(cs.includes(14)?1:0)+(cs.includes(13)&&l>1?.8:0)+(cs.includes(12)&&l>2?.4:0)+(l>=4?(l-3)*.9:0)}return e}
function legal(g,h,c){if(isJ(c))return g.tn>0&&(g.trick.length>0||h.every(isJ));
  if(g.trick.length){const l=g.trick[0].c[0];return l=='J'||c[0]==l||!h.some(x=>x[0]==l)}return true}
function winOf(g,tr){const w=tr.find(x=>isJ(x.c));if(w)return w;const pk=su=>tr.filter(x=>x.c[0]==su).sort((a,b)=>rank(b.c)-rank(a.c))[0];return(g.trump!='N'&&pk(g.trump))||pk(tr[0].c[0])}
function botMove(R,s){
  const g=R.g,n=R.n,h=(g.phase=='suit'&&n==6)?g.first4:g.hands[s],mis=Math.random()<(LV[R.lvl]||.1),tm=tOf(R,s),e=est(h),pm=()=>mis?(Math.random()<.5?-1:1):0;
  if(g.phase=='bid'){const v=Math.round(e+.3)+pm(),min=g.high?g.high.v+1:5,mate=g.high&&tOf(R,g.high.s)==tm;
    return(v<min||(mate&&v<min+1))?{t:'bid',v:null}:{t:'bid',v}}
  if(g.phase=='suit'){const sc=su=>{const cs=h.filter(c=>c[0]==su).map(rank);return cs.length+(cs.includes(14)?2:0)+(cs.includes(13)?1.5:0)+(cs.includes(12)?.7:0)};
    let b=SU.slice().sort((a,c)=>sc(c)-sc(a))[0];if(n==4&&sc(b)<4.5)b='N';if(mis)b=SU[Math.random()*4|0];return{t:'suit',s:b}}
  if(g.phase=='raise')return{t:'raise',v:g.high.v+1+(e>=g.high.v+3?1:0)};
  if(g.phase=='opp')return{t:'opp',v:Math.max(g.opMin,Math.round(e*.8))};
  if(g.phase=='bid2')return{t:'bid2',v:Math.max(0,Math.floor(e)+pm())};
  const L=h.filter(c=>legal(g,h,c));if(!L.length)return null;
  const nj=L.filter(c=>!isJ(c)),need=(g.tb[tm]||0)-g.tricks[tm],val=c=>rank(c)+(c[0]==g.trump?20:0),asc=a=>a.slice().sort((x,y)=>val(x)-val(y)),jk=L.find(isJ);
  if(mis&&nj.length)return{t:'play',c:nj[Math.random()*nj.length|0]};
  if(!g.trick.length){const side=nj.filter(c=>c[0]!=g.trump),a=asc(side.length?side:(nj.length?nj:L));return{t:'play',c:need>0?a[a.length-1]:a[0]}}
  const mate=tOf(R,winOf(g,g.trick).s)==tm,win=asc(nj.filter(c=>winOf(g,[...g.trick,{s,c}]).s==s));
  if(jk&&(g.tn>=g.per-3||(need>0&&!mate&&!win.length)))return{t:'play',c:jk};
  if(mate&&nj.length)return{t:'play',c:asc(nj)[0]};
  if(win.length&&(need>0||g.tn>=g.per-3||g.trick.length==n-1))return{t:'play',c:win[0]};
  return{t:'play',c:nj.length?asc(nj)[0]:(jk||L[0])}}
function sched(R){const g=R.g;if(!g||R.bt||['rend','end'].includes(g.phase))return;const p=R.ps[g.turn];if(!p||!p.bot)return;
  R.bt=setTimeout(()=>{R.bt=null;const g2=R.g;if(!g2)return;const q=R.ps[g2.turn];if(q&&q.bot){const m=botMove(R,g2.turn);if(m)act(R,g2.turn,m)}push(R)},1000)}

function push(R){
  R.ps.forEach((p,s)=>{
    if(!p.ws||p.ws.readyState!=1)return;
    const g=R.g,o={code:R.code,n:R.n,tm:R.tm,rnd:R.rnd,host:!!p.host,bots:R.ps.map(x=>!!x.bot),lvl:R.lvl,names:R.ps.map(x=>x.name),id:p.id,seat:s,started:!!g,chat:R.chat,hist:R.hist,cc:R.cc,totals:R.tot,round:R.round};
    if(g)o.g={phase:g.phase,turn:g.turn,starter:g.starter,trump:g.trump,high:g.high,ib:g.ib,tb:g.tb,tricks:g.tricks,
      tn:g.tn,trick:g.trick,last:g.last,sizes:g.hands.map(x=>x.length),rs:g.rs,opMin:g.opMin,hand:(g.phase=='suit'&&R.n==6)?g.first4:g.hands[s]};
    p.ws.send(JSON.stringify(o));
  });
  sched(R);
}

wss.on('connection',ws=>{
  let R=null;
  const isH=()=>R&&R.ps.some(p=>p.ws===ws&&p.host);
  ws.on('message',d=>{
    let m;try{m=JSON.parse(d)}catch{return}
    const nm=String(m.name||'Player').slice(0,12);
    if(m.t=='create'){
      const code=Math.random().toString(36).slice(2,7).toUpperCase();
      R=rooms[code]={code,n:[4,6].includes(m.n)?m.n:4,tm:'alt',rnd:false,lvl:'normal',ps:[{ws,name:nm,id:uid(),host:true}],tot:{0:0,1:0,2:0},round:0,g:null,chat:[],hist:[],cc:0};push(R);
    }else if(m.t=='join'){
      const r=rooms[String(m.code||'').toUpperCase()];
      if(!r)return ws.send(JSON.stringify({err:'Room not found'}));
      const np={ws,name:nm,id:uid()},bi=r.ps.findIndex(x=>x.bot);
      if(!r.g&&r.ps.length<r.n)r.ps.push(np);
      else if(bi>=0){r.ps[bi]=np;sysMsg(r,nm+' joined and took over a bot seat')}
      else return ws.send(JSON.stringify({err:'Room is full'}));
      R=r;push(R);
    }else if(m.t=='rejoin'){
      const r=rooms[m.code],p=r&&r.ps.find(x=>x.id===m.id);
      if(!p)return ws.send(JSON.stringify({err:'gone',gone:1}));
      p.ws=ws;R=r;push(R);
    }else if(!R)return;
    else if(m.t=='opts'&&isH()&&!R.g){
      if([4,6].includes(m.n))R.n=m.n;if(['alt','pairs'].includes(m.tm))R.tm=m.tm;R.rnd=!!m.rnd;if(['easy','normal','hard'].includes(m.lvl))R.lvl=m.lvl;push(R);
    }else if(m.t=='start'&&isH()&&!R.g&&R.ps.length==R.n){
      if(R.rnd)shuf(R.ps); // random seats = random teams
      R.round=0;newRound(R);push(R);
    }else if(m.t=='addbot'&&isH()&&!R.g&&R.ps.length<R.n){
      R.ps.push({bot:1,name:'Bot '+(R.ps.filter(x=>x.bot).length+1),id:uid()});push(R);
    }else if(m.t=='kick'&&isH()){
      const k=R.ps[m.seat];if(!k||k.host)return;
      if(k.ws)k.ws.send(JSON.stringify({kicked:1}));
      if(R.g){if(k.bot)return;R.ps[m.seat]={bot:1,name:'Bot ('+k.name+')',id:uid()};sysMsg(R,k.name+' was removed by the host. A bot has taken over their seat.')}
      else{R.ps.splice(m.seat,1);if(!k.bot)sysMsg(R,k.name+' was removed by the host')}
      push(R);
    }else if(m.t=='chat'){
      const p=R.ps.find(x=>x.ws===ws);if(!p)return;
      R.cc++;R.chat.push({n:p.name,t:String(m.text||'').slice(0,120)});R.chat=R.chat.slice(-40);push(R);
    }else{act(R,R.ps.findIndex(p=>p.ws===ws),m);push(R)}
  });
});
srv.listen(process.env.PORT||3000,()=>console.log('Call Break on port '+(process.env.PORT||3000)));
