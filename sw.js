// Solo avisos: no guarda páginas, para que los precios y análisis sean siempre los últimos
self.addEventListener('install',()=>self.skipWaiting());
self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));
self.addEventListener('push',e=>{let d={};try{d=e.data.json()}catch{}
 e.waitUntil(self.registration.showNotification(d.titulo||'Base de trading',{body:d.texto||'',tag:d.tag,renotify:!!d.tag,icon:'icono-192.png',badge:'icono-192.png',lang:'es',data:{url:/^#[a-z]+$/.test(d.url)?d.url:'#inicio'}}))});
self.addEventListener('notificationclick',e=>{e.notification.close();const u=new URL('./'+e.notification.data.url,self.registration.scope).href;
 e.waitUntil(self.clients.matchAll({type:'window',includeUncontrolled:true}).then(async l=>{const c=l.find(x=>x.url.startsWith(self.registration.scope));if(c){await c.focus();return c.navigate(u).catch(()=>{})}return self.clients.openWindow(u)}))});
