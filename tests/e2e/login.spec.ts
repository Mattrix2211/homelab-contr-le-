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

test('authenticated settings persist a cockpit section change and survive reload', async ({page}) => {
 let layout: unknown = null;
 await page.route(url => url.pathname.startsWith('/api/'), async route => {
  const path = new URL(route.request().url()).pathname;
  let body: unknown;
  if (path==='/api/auth/me') body={user:{id:'fixture',email:'fixture@example.invalid',displayName:'Fictif',role:'viewer'},csrfToken:'fixture-csrf'};
  else if (path==='/api/preferences/cockpit-layout') {
   if (route.request().method()==='POST') {
    expect(route.request().headers()['x-csrf-token']).toBe('fixture-csrf');
    layout=route.request().postDataJSON().layout; body={ok:true};
   } else body={layout};
  } else if (path==='/api/preferences/display') body={settings:null};
  else if (path==='/api/hosts') body={hosts:[],generatedAt:'2026-01-01T00:00:00Z'};
  else if (path==='/api/services') body={services:[]};
  else if (path==='/api/events/alerts') body={alerts:[]};
  else if (path==='/api/events') body={events:[]};
  else if (path==='/api/preferences/notifications-last-seen') body={lastSeenAt:null};
  else return route.fulfill({status:404,json:{error:'unmocked_endpoint'}});
  await route.fulfill({json:body});
 });
 await page.goto('/parametres');
 const section=page.getByRole('checkbox').first();
 await expect(section).toBeEnabled();
 const initial=await section.isChecked();
 const saved=page.waitForResponse(r=>r.url().endsWith('/preferences/cockpit-layout') && r.request().method()==='POST');
 await section.click(); await saved;
 await expect(section).toBeChecked({checked:!initial});
 await page.reload();
 await expect(page.getByRole('checkbox').first()).toBeChecked({checked:!initial});
});
