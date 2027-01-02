/* Ayudante de Base de trading. Se ejecuta en la web del exchange solo cuando el usuario pulsa el marcador.
   Lee la orden que el usuario pega y la reparte en las casillas. No envia la orden, no usa la red y no guarda nada. */
(()=>{
  const ID='bt-ayudante';
  const viejo=document.getElementById(ID);
  if(viejo){viejo.dispatchEvent(new Event('bt-abrir'));return;}
  const NOMBRE={precio:'Precio',cantidad:'Cantidad',tp:'Take profit',sl:'Stop loss'};
  const RE={
    tp:/take[\s-]?profit|\btp\b|tomar? (de )?ganancia|toma de beneficio/i,
    sl:/stop[\s-]?loss|\bsl\b|l[ií]mite de p[eé]rdida/i,
    precio:/\bprice\b|\bprecio\b/i,
    cantidad:/quantity|\bqty\b|cantidad|\bamount\b|\bsize\b|\bmonto\b|tama[nñ]o|importe/i,
    no:/\broi\b|\bpnl\b|%|porcentaje|search|buscar|trigger|activaci[oó]n|average|\bstep\b|callback/i
  };
  const num=s=>{const n=parseFloat(String(s==null?'':s).replace(/[,\s]/g,''));return Number.isFinite(n)?n:null;};
  const espera=ms=>new Promise(r=>setTimeout(r,ms));
  let O=null,hecho={},turno=null,tpi=0,ocupado=false,aviso='',grave=false,casillas={};

  /* ---- Leer la orden pegada ---- */
  function leer(t){
    t=String(t||'').slice(0,4000);
    const v=re=>{const m=t.match(re);return m?m[1].trim():null;};
    const ref=t.match(/^Ref: ([A-Z0-9]+) (\S+) (\S+)\s*$/m);
    const lado=v(/^(LONG|SHORT)\b/m),precio=v(/^Entrada: ([\d.]+)\s*$/m),sl=v(/^Stop loss: ([\d.]+)\s*$/m);
    const tps=[...t.matchAll(/^Take profit \d: ([\d.]+) \(([\d.]+)%\)\s*$/gm)].map(m=>({p:m[1],pct:m[2]}));
    if(!lado||!precio||!sl||!tps.length)return null;
    const q=t.match(/^Cantidad: ([\d.]+) (.+)$/m);
    const e=+precio,s=+sl,largo=lado==='LONG';
    const bien=largo?s<e&&tps.every(x=>+x.p>e):s>e&&tps.every(x=>+x.p<e);
    return{par:ref?ref[1]:t.split('\n')[0].split(' · ')[0].trim().toUpperCase().replace(/[^A-Z0-9]/g,'').replace(/SWAP$/,''),lado,largo,precio,sl,tps,bien,
      cantidad:q?q[1]:null,unidad:q?q[2].trim():'',lev:v(/^Apalancamiento: ([\d.]+)x/m),cond:v(/^Condici[oó]n: (.+)$/m),
      desde:ref?Date.parse(ref[2]):NaN,hasta:ref?Date.parse(ref[3]):NaN,mala:/^CADUCADA/m.test(t)};
  }
  const parPagina=()=>{
    const s=(location.pathname+'/'+location.search+'/'+location.hash).toUpperCase().split(/[^A-Z0-9_-]+/).map(x=>x.replace(/[_-]/g,'').replace(/(SWAP|PERP|UMCBL)$/,''));
    return s.filter(x=>/^[A-Z0-9]{2,}(USDT|USDC|USD)$/.test(x)).pop()||null;
  };

  /* ---- Encontrar las casillas ---- */
  const visible=e=>{const r=e.getBoundingClientRect();return r.width>30&&r.height>8&&getComputedStyle(e).visibility!=='hidden';};
  const esCasilla=e=>e&&e.tagName==='INPUT'&&/^(text|number|tel|)$/.test(e.getAttribute('type')||'')&&!e.disabled&&!e.readOnly;
  const entradas=(r=document)=>[...r.querySelectorAll('input')].filter(e=>esCasilla(e)&&visible(e));
  function rotulo(e){
    const t=[e.getAttribute('aria-label'),e.placeholder,...[...(e.labels||[])].map(l=>l.innerText)].filter(Boolean);
    if(t.some(x=>RE.tp.test(x)||RE.sl.test(x)||RE.cantidad.test(x)))return t.join(' ');
    let p=e.parentElement;
    for(let i=0;i<7&&p;i++,p=p.parentElement){
      if(entradas(p).length>1)break;
      const x=(p.innerText||'').trim();
      if(x.length>80)break;
      if(/[a-zA-Z]{2}/.test(x)){t.push(x);if(RE.tp.test(x)||RE.sl.test(x)||RE.precio.test(x)||RE.cantidad.test(x))break;}
    }
    return t.join(' ');
  }
  function clase(e){
    const t=rotulo(e),a=RE.tp.test(t),b=RE.sl.test(t);
    if(a&&b)return null;
    if(a||b)return /\broi\b|\bpnl\b|%/i.test(t)?null:a?'tp':'sl';
    if(RE.no.test(t))return null;
    if(RE.cantidad.test(t))return'cantidad';
    return RE.precio.test(t)?'precio':null;
  }
  function buscar(){
    const c={precio:[],cantidad:[],tp:[],sl:[]};
    entradas().forEach(e=>{const k=clase(e);if(k)c[k].push(e);});
    let panel=null,precio=null,cant=null,mejor=99;
    c.cantidad.forEach(q=>{let p=q.parentElement;
      for(let i=0;i<14&&p&&p!==document.body;i++,p=p.parentElement){
        const m=c.precio.filter(x=>p.contains(x));
        if(m.length){if(m.length===1&&i<mejor){mejor=i;panel=p;precio=m[0];cant=q;}break;}
      }});
    const r={panel,precio,cantidad:cant,tp:null,sl:null};
    for(let p=panel,i=0;p&&i<8&&p!==document.body&&p.offsetWidth<620;i++,p=p.parentElement){
      const a=c.tp.filter(x=>p.contains(x)),b=c.sl.filter(x=>p.contains(x));
      if(a.length||b.length){r.tp=a.length===1?a[0]:null;r.sl=b.length===1?b[0]:null;break;}
    }
    return r;
  }
  function unidad(e){
    let p=e.parentElement;
    for(let i=0;i<7&&p;i++,p=p.parentElement){if(entradas(p).length>1)break;const m=(p.innerText||'').match(/\b(USDT|USDC|USD|[A-Z]{3,5}|Cont|Lots?|Lotes)\b\s*$/);if(m)return m[1];}
    return null;
  }
  async function poner(e,v){
    const set=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set;
    e.focus();await espera(30);
    set.call(e,v);
    e.dispatchEvent(new InputEvent('input',{bubbles:true,data:v,inputType:'insertText'}));
    e.dispatchEvent(new Event('change',{bubbles:true}));
    await espera(60);e.blur();await espera(150);
    return num(e.value)===num(v);
  }
  const valor=k=>k==='tp'?O.tps[tpi].p:O[k];
  const pestana=re=>[...document.querySelectorAll('[role=tab],[class*=tab]')].find(e=>visible(e)&&re.test((e.innerText||'').trim()));

  /* ---- Repartir ---- */
  async function repartir(t){
    const n=leer(t);
    hecho={};turno=null;tpi=0;casillas={};grave=true;
    if(!n){O=null;aviso='Ese texto no es una orden de Base de trading. Pulsa allí «Copiar orden completa» y pégala aquí.';pinta();return;}
    O=n;
    const pp=parPagina();
    if(n.mala||n.hasta<Date.now()){aviso='Esta orden ya caducó. No he rellenado nada.';pinta();return;}
    if(!n.bien){aviso='Los precios de esta orden no cuadran entre sí. No he rellenado nada.';pinta();return;}
    if(pp&&pp!==n.par){aviso='La orden es de '+n.par+' y esta página es de '+pp+'. Abre '+n.par+' y pégala otra vez.';pinta();return;}
    ocupado=true;grave=false;aviso='Rellenando…';pinta();
    try{
      let c=buscar();
      if(!c.precio){const l=pestana(/^(limit|l[ií]mite|limitada|orden l[ií]mite)$/i);if(l){l.click();await espera(600);c=buscar();}}
      if(c.panel&&!c.tp&&!c.sl){
        let z=c.panel,b=null;
        for(let i=0;i<8&&z&&z!==document.body&&z.offsetWidth<620&&!b;i++,z=z.parentElement)
          b=[...z.querySelectorAll('label,span,div,p')].find(e=>visible(e)&&!e.closest('button,a,[role=tab]')&&/^(tp\s?\/\s?sl|take profit\s?\/\s?stop loss)$/i.test((e.innerText||'').trim())&&!e.querySelector('div,p'));
        if(b){b.click();await espera(700);c=buscar();}
      }
      const notas=[];
      for(const k of['precio','cantidad','tp','sl']){
        if(!c[k]||!valor(k))continue;
        if(k==='cantidad'){const u=unidad(c[k]);if(u&&O.unidad&&!/lotes/.test(O.unidad)&&u!==O.unidad){notas.push('La casilla Cantidad está en '+u+'. Cámbiala a '+O.unidad+' y pega la orden otra vez.');hecho.cantidad='no';continue;}}
        if(await poner(c[k],valor(k))){hecho[k]='si';casillas[k]=c[k];}
      }
      await espera(300);
      for(const k in casillas)if(num(casillas[k].value)!==num(valor(k)))delete hecho[k],delete casillas[k];
      if(!pp)notas.push('Comprueba que esta página es la de '+O.par+'.');
      if(O.desde>Date.now())notas.push('Todavía no es la hora de entrar en esta orden.');
      aviso=notas.join(' ');grave=!!notas.length;
    }catch(x){aviso='No pude rellenar todo solo. Sigue con los clics de abajo.';grave=true;}
    ocupado=false;siguiente();
  }
  const claves=()=>['precio','cantidad','tp','sl'].filter(k=>valor(k));
  function siguiente(){turno=O?claves().find(k=>!hecho[k])||null:null;pinta();}
  async function clic(ev){
    const e=ev.composedPath()[0];
    if(!ev.isTrusted||!O||!turno||ocupado||raiz.contains(e)||!esCasilla(e))return;
    const de=Object.keys(casillas).find(k=>casillas[k]===e);
    if(de&&de!==turno){aviso='Esa casilla es la de '+NOMBRE[de]+'. Busca la de '+NOMBRE[turno]+'.';grave=true;pinta();return;}
    const k=turno,cl=clase(e);
    if(cl&&cl!==k){aviso='Esa casilla parece la de '+NOMBRE[cl]+'. Busca la de '+NOMBRE[k]+'.';grave=true;pinta();return;}
    ocupado=true;
    const ok=await poner(e,valor(k));
    ocupado=false;
    if(ok){hecho[k]='si';casillas[k]=e;aviso='';grave=false;}
    else{aviso='Esa casilla no aceptó el número. Prueba con otra o escríbelo a mano: '+valor(k);grave=true;}
    siguiente();
  }
  function pegar(ev){
    const t=(ev.clipboardData&&ev.clipboardData.getData('text'))||'';
    const mia=ev.composedPath().includes(raiz);
    if(!mia&&!leer(t))return;
    ev.preventDefault();ev.stopImmediatePropagation();repartir(t);
  }

  /* ---- Ventana ---- */
  const raiz=document.createElement('div');raiz.id=ID;
  raiz.style.cssText='position:fixed;left:16px;bottom:16px;z-index:2147483647';
  const sh=raiz.attachShadow({mode:'open'}),css=new CSSStyleSheet();
  css.replaceSync('*{box-sizing:border-box;margin:0;font:400 14px/1.45 system-ui,sans-serif}.c{width:316px;max-height:80vh;overflow:auto;background:#0b1020;color:#e8eefc;border:1px solid #2b3a63;border-radius:12px;padding:16px;box-shadow:0 12px 32px #000a}b{font-weight:650}.t{display:flex;justify-content:space-between;align-items:center;margin-bottom:8px}.t b{font-size:16px}button{cursor:pointer;color:#e8eefc;background:#1a2544;border:0;border-radius:8px;padding:8px 10px;min-height:36px}button:hover{background:#24325c}button:focus-visible,textarea:focus-visible{outline:2px solid #22d3ee;outline-offset:2px}textarea{width:100%;height:58px;resize:none;background:#131b33;color:#e8eefc;border:1px solid #2b3a63;border-radius:8px;padding:8px}textarea::placeholder{color:#a9b6d8}.f{display:flex;justify-content:space-between;gap:8px;padding:7px 0}.f.y{background:#123047;margin:0 -8px;padding:7px 8px;border-radius:8px}.ok{color:#4ade80}.m{color:#a9b6d8}.av{background:#3b2a10;color:#ffdf9e;border-radius:8px;padding:8px 10px;margin:10px 0}.g{background:#123047;border-radius:8px;padding:8px 10px;margin:10px 0}.ch{display:flex;gap:6px;margin:4px 0 8px}.ch button{flex:1;padding:6px 4px}.ch button[aria-pressed=true]{background:#22d3ee;color:#06121c}.L{color:#4ade80}.S{color:#fb7185}p+p{margin-top:8px}');
  sh.adoptedStyleSheets=[css];
  const h=(t,c,x,...k)=>{const e=document.createElement(t);if(c)e.className=c;if(x!=null)e.textContent=x;e.append(...k);return e;};
  const caja=h('div','c');caja.setAttribute('role','region');caja.setAttribute('aria-label','Ayudante de Base de trading');sh.append(caja);
  function pinta(){
    const H=[],x=h('button','','Cerrar');x.onclick=cerrar;
    H.push(h('div','t',null,h('b','','Ayudante'),x));
    if(!O||grave&&!Object.keys(hecho).length&&!turno){
      const a=h('textarea');a.placeholder='Haz clic aquí y pega tu orden';a.setAttribute('aria-label','Pega aquí tu orden');
      a.oninput=()=>{if(a.value.length>40)repartir(a.value);};
      if(aviso)H.push(h('p','av',aviso));
      H.push(a);caja.replaceChildren(...H);a.focus();return;
    }
    H.push(h('p','',null,h('b',O.largo?'L':'S',O.largo?'Long (comprar)':'Short (vender)'),' '+O.par));
    claves().forEach(k=>{
      const s=hecho[k];
      H.push(h('div','f'+(turno===k&&!ocupado?' y':''),null,h('span','',NOMBRE[k]+(k==='tp'?' '+(tpi+1):'')),h('span','',null,h('b','',valor(k)),h('span',s==='si'?'ok':'m',s==='si'?'  ✓ puesto':s==='no'?'  sin poner':turno===k?'  falta':''))));
      if(k==='tp'&&O.tps.length>1){
        const g=h('div','ch');
        O.tps.forEach((t,i)=>{const b=h('button','','TP'+(i+1));b.setAttribute('aria-pressed',i===tpi);b.onclick=async()=>{if(ocupado)return;tpi=i;const e=casillas.tp;delete hecho.tp;delete casillas.tp;if(e&&e.isConnected){ocupado=true;if(await poner(e,valor('tp'))){hecho.tp='si';casillas.tp=e;}ocupado=false;}siguiente();};g.append(b);});
        H.push(g);
      }
    });
    if(aviso)H.push(h('p',grave?'av':'m',aviso));
    if(turno&&!ocupado){
      const s=h('button','','Saltar');s.style.marginTop='8px';s.onclick=()=>{hecho[turno]='no';aviso='';siguiente();};
      H.push(h('div','g',null,h('p','',null,'Haz clic en la casilla ',h('b','',NOMBRE[turno]),' del exchange y pongo el número.'+(/tp|sl/.test(turno)?' Si no la ves, activa TP/SL.':'')),s));
    }else if(!ocupado){
      const q=!O.cantidad?' Escribe tú la cantidad.':'';
      const todo=claves().every(k=>hecho[k]==='si');
      H.push(h('div','g',null,h('p','',(todo?'Revisa los números.':'Falta algún dato. Complétalo a mano.')+q+(O.lev?' Apalancamiento de la orden: '+O.lev+'x.':'')),h('p','','Si todo está bien, pulsa tú '+(O.largo?'Long o Comprar.':'Short o Vender.'))));
      if(O.tps.length>1)H.push(h('p','m','En esa casilla va un solo take profit, que suele cerrar toda la posición.'));
      if(O.cond)H.push(h('p','m','Condición: '+O.cond));
    }
    if(!ocupado){const n=h('button','','Pegar otra orden');n.style.marginTop='10px';n.onclick=()=>{O=null;aviso='';hecho={};turno=null;pinta();};H.push(n);}
    caja.replaceChildren(...H);
  }
  function cerrar(){raiz.remove();removeEventListener('paste',pegar,true);removeEventListener('click',clic,true);}
  raiz.addEventListener('bt-abrir',()=>{if(!ocupado){O=null;aviso='';hecho={};turno=null;pinta();}});
  addEventListener('paste',pegar,true);addEventListener('click',clic,true);
  document.documentElement.append(raiz);pinta();
})();
