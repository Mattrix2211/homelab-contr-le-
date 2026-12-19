import { test, expect } from '@playwright/test';
test.beforeEach(async ({page}) => {
 await page.route('**/*', route => new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort());
 await page.routeWebSocket('**/*', socket => socket.close());
});
test('anonymous navigation is redirected and a failed login is visible', async ({ page }) => {
 await page.route(url => url.pathname.startsWith('/api/'), route => route.fulfill({ status: 401, contentType:'application/json', body:JSON.stringify({error:'invalid_credentials'}) }));
 await page.goto('/parametres');
 await expect(page).toHaveURL(/login/);
 await page.getByLabel('E-mail').fill('fixture@example.invalid');
 await page.getByLabel('Mot de passe').fill('fictional-password');
 await page.getByRole('button',{name:'Se connecter'}).click();
 await expect(page.locator('.form-error')).toBeVisible();
 await expect(page.getByRole('button',{name:'Se connecter'})).toBeEnabled();
});

test('authenticated settings persist a display change (hidden machine) and can bring the first-steps card back', async ({page}) => {
 let display: unknown = null; let dismissed = true; let restored = 0;
 await page.route(url => url.pathname.startsWith('/api/'), async route => {
  const path = new URL(route.request().url()).pathname;
  let body: unknown;
  if (path==='/api/auth/me') body={user:{id:'fixture',email:'fixture@example.invalid',displayName:'Fictif',role:'viewer'},csrfToken:'fixture-csrf'};
  else if (path==='/api/preferences/display') {
   if (route.request().method()==='POST' || route.request().method()==='PUT') { expect(route.request().headers()['x-csrf-token']).toBe('fixture-csrf'); display=route.request().postDataJSON(); body={ok:true}; }
   else body={settings:display};
  } else if (path==='/api/setup/checklist') body={items:[{id:'password',label:'Changer le mot de passe',path:'/parametres',done:false}],complete:false,dismissed};
  else if (path==='/api/setup/restore') { restored++; dismissed=false; body={ok:true}; }
  else if (path==='/api/hosts') body={hosts:[{id:'h1',name:'Serveur A',role:'Hyperviseur',ip:'192.0.2.10',status:'online'}],generatedAt:'2026-01-01T00:00:00Z'};
  else if (path==='/api/services') body={services:[]};
  else if (path==='/api/events/alerts') body={alerts:[]};
  else if (path==='/api/events') body={events:[]};
  else if (path==='/api/preferences/notifications-last-seen') body={lastSeenAt:null};
  else return route.fulfill({status:404,json:{error:'unmocked_endpoint'}});
  await route.fulfill({json:body});
 });
 await page.goto('/parametres');
 const host=page.getByRole('checkbox',{name:/Serveur A/});
 await expect(host).toBeChecked();
 const saved=page.waitForResponse(r=>r.url().endsWith('/preferences/display') && ['POST','PUT'].includes(r.request().method()));
 await host.click(); await saved;
 await expect(host).not.toBeChecked();
 await page.reload();
 await expect(page.getByRole('checkbox',{name:/Serveur A/})).not.toBeChecked();
 // the first-steps card was hidden: Settings brings it back (and only then is the button idle)
 const back=page.getByRole('button',{name:'Afficher à nouveau'});
 await expect(back).toBeEnabled();
 await back.click();
 await expect.poll(()=>restored).toBe(1);
 await expect(back).toBeDisabled();
});

test('switching account in the same browser never shows the previous account data', async ({page}) => {
 let current: 'A'|'B'|null = 'A';
 const node = (n: string) => ({id:'n1',type:'host',kind:'standalone',name:`Machine-${n}`,icon:null,role:'',address:'',review:'accepted',expected:'running',critical:false,parentId:null,live:{status:'online',state:'operational',lastSeenAt:null}});
 await page.route(url => url.pathname.startsWith('/api/'), async route => {
  const path = new URL(route.request().url()).pathname;
  const me = (n: string) => ({user:{id:n,email:`${n}@example.invalid`,displayName:n,role:'viewer',techScope:'restricted'},csrfToken:`csrf-${n}`});
  if (path==='/api/auth/me') return current ? route.fulfill({json:me(current)}) : route.fulfill({status:401,json:{error:'unauthenticated'}});
  if (path==='/api/auth/logout') { current=null; return route.fulfill({json:{ok:true}}); }
  if (path==='/api/auth/login') { current='B'; return route.fulfill({json:me('B')}); }
  if (path==='/api/infra') {
   if (current==='B') await new Promise(r=>setTimeout(r,1500)); // B's data is slow: A's cache must not fill the gap
   return route.fulfill({json:{nodes:[node(current ?? 'A')],edges:[],generatedAt:'2026-01-01T00:00:00Z',canManage:false}});
  }
  if (path==='/api/hosts') return route.fulfill({json:{hosts:[],generatedAt:''}});
  if (path==='/api/services') return route.fulfill({json:{services:[],generatedAt:''}});
  if (path==='/api/preferences/display') return route.fulfill({json:{settings:null}});
  if (path==='/api/preferences/cockpit-layout') return route.fulfill({json:{layout:null}});
  if (path==='/api/events/alerts') return route.fulfill({json:{alerts:[]}});
  if (path==='/api/events') return route.fulfill({json:{events:[]}});
  if (path==='/api/preferences/notifications-last-seen') return route.fulfill({json:{lastSeenAt:null}});
  return route.fulfill({json:{}});
 });
 await page.goto('/infrastructure');
 await expect(page.getByText('Machine-A').first()).toBeVisible();
 await page.getByRole('button',{name:'Déconnexion'}).click();
 await expect(page.getByLabel('E-mail')).toBeVisible();
 await page.getByLabel('E-mail').fill('B@example.invalid');
 await page.getByLabel('Mot de passe').fill('fictional-password');
 await page.getByRole('button',{name:'Se connecter'}).click();
 await expect(page.getByRole('button',{name:'Déconnexion'})).toBeVisible();
 // client-side navigation (no reload): only the cache clearing can protect here
 await page.getByRole('link',{name:/Infrastructure/}).click();
 await expect(page.getByText('Machine-A')).toHaveCount(0);
 await expect(page.getByText('Machine-B').first()).toBeVisible({timeout:8000});
});
