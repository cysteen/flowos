// 独立、无头浏览器回归；不连接用户浏览器，不修改真实账号数据，不采截图。
import { createServer } from 'vite';
import vue from '@vitejs/plugin-vue';
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const reportPath = process.argv[2];
const checks = [];
const fixtures = {
  '/__links_user.ts': `import {defineStore} from 'pinia'; import {ref} from 'vue'; export const useUserStore=defineStore('review-user',()=>({account:ref('links-review-a'),isLoggedIn:ref(true),roleKey:ref('tenant-admin')}));`,
  '/__links_tenant.ts': `import {defineStore} from 'pinia'; import {ref} from 'vue'; export const useTenantStore=defineStore('review-tenant',()=>({currentTenantId:ref('review-tenant-a'),currentTenantName:ref('评审租户'),isPlatformUser:ref(false)}));`,
  '/__links_icons.ts': `import {h} from 'vue'; const icon=(name)=>({name,render(){return h('span',{'aria-hidden':'true'})}}); export const BookOutlined=icon('BookOutlined'); export const LinkOutlined=icon('LinkOutlined'); export const SettingOutlined=icon('SettingOutlined'); export const PlusOutlined=icon('PlusOutlined'); export const EditOutlined=icon('EditOutlined'); export const DeleteOutlined=icon('DeleteOutlined'); export const ExclamationCircleOutlined=icon('ExclamationCircleOutlined');`,
};
const entry = `
import {createApp,h,nextTick} from 'vue'; import {createPinia} from 'pinia'; import {createRouter,createMemoryHistory} from 'vue-router'; import Antd from 'ant-design-vue';
import {usePersonalLinksStore} from '/src/stores/personalLinks.ts'; import {usePublicLinksStore} from '/src/stores/publicLinks.ts';
import {useUserStore} from '@/stores/user'; import {useTenantStore} from '@/stores/tenant';
import {confirmPublicLinksContextChange} from '/src/components/personal-links/contextGuard.ts'; import Personal from '/src/components/personal-links/PersonalLinksSection.vue'; import HeaderTool from '/src/components/personal-links/PersonalLinksHeaderTool.vue'; import Public from '/src/views/admin/PublicLinksManageView.vue';
const pinia=createPinia(); const router=createRouter({history:createMemoryHistory(),routes:[{path:'/',component:{render:()=>null}},{path:'/away',component:{render:()=>null}},{path:'/tickets/:ticketNo',component:{render:()=>null}}]});
const personal=usePersonalLinksStore(pinia), publicStore=usePublicLinksStore(pinia), user=useUserStore(pinia), tenant=useTenantStore(pinia);
window.review={personal,publicStore,user,tenant,router,nextTick,confirmPublicLinksContextChange};
const app=createApp({render:()=>h('div',[h(HeaderTool),h(Personal),h(Public)])});
app.use(pinia).use(router).use(Antd); await router.push('/'); await router.isReady(); app.mount('#app'); window.review.ready=true;`;
const server = await createServer({
  configFile: false, root, base: '/', cacheDir: path.join(root, 'node_modules/.vite-links-review'),
  resolve: { alias: [
    { find: '@/stores/user', replacement: '/__links_user.ts' },
    { find: '@/stores/tenant', replacement: '/__links_tenant.ts' },
    { find: /^@ant-design\/icons-vue$/, replacement: '/__links_icons.ts' },
    { find: '@', replacement: path.join(root, 'src') },
  ] },
  optimizeDeps: { noDiscovery: true, include: ['vue','pinia','vue-router','ant-design-vue'] },
  plugins: [{ name: 'links-review-fixtures', resolveId(id) { if (id in fixtures) return id; if (id === '\0links-review') return id; }, load(id) { if (id in fixtures) return fixtures[id]; if (id === '\0links-review') return entry; }, configureServer(server) { server.middlewares.use('/__links_review', (_req,res) => { res.setHeader('Content-Type','text/html'); res.end('<!doctype html><meta charset="utf-8"><div id="app"></div><script type="module" src="/@id/__x00__links-review"></script>'); }); } }, vue()],
  server: { host: '127.0.0.1', port: 4317, strictPort: true },
});
let browser;
try {
  await server.listen();
  try { browser=await chromium.launch({headless:true}); }
  catch (error) {
    if (!String(error?.message || error).includes("Executable doesn't exist")) throw error;
    browser=await chromium.launch({headless:true,channel:'chrome'});
  }
  const page=await browser.newPage();
  const pageErrors=[]; page.on('pageerror',error=>{ if (!error.message.startsWith('ResizeObserver loop')) pageErrors.push(error.message); });
  await page.goto('http://127.0.0.1:4317/__links_review'); await page.waitForFunction(()=>window.review?.ready);
  async function check(name,callback){await callback(); checks.push({name,result:'passed'}); console.log(`PASS ${name}`);}
  await check('顶栏书签接线且旧入口和AI网址入口已移除',async()=>{
    const appHeader=fs.readFileSync(path.join(root,'src/layouts/AppHeader.vue'),'utf8');
    const aiAssistant=fs.readFileSync(path.join(root,'src/views/tickets/components/operation/OpAiAssistant.vue'),'utf8');
    const runtimeLayouts=['src/layouts/AppHeader.vue','src/layouts/WorkspaceShell.vue','src/layouts/AdminShell.vue']
      .map(file=>fs.readFileSync(path.join(root,file),'utf8')).join('\n');
    assert.match(appHeader,/PersonalLinksHeaderTool/,'系统顶栏接入书签组件');
    assert.doesNotMatch(runtimeLayouts,/FlowGlobalAssistantFab|PersonalLinksFabMenu/,'运行时布局不引用旧入口');
    assert.doesNotMatch(aiAssistant,/PersonalLinks|我的网址/,'AI助手不承载网址入口');
    assert.equal(fs.existsSync(path.join(root,'src/components/personal-links/FlowGlobalAssistantFab.vue')),false);
    assert.equal(fs.existsSync(path.join(root,'src/components/personal-links/PersonalLinksFabMenu.vue')),false);
  });
  await check('顶栏书签支持悬停点击及浮层Esc焦点闭环',async()=>{
    const trigger=page.locator('.header-pl-tool');
    const panel=page.locator('.pl-header-popover .pl-popover-body');
    await trigger.hover();await panel.waitFor({state:'visible'});
    assert.equal(await trigger.getAttribute('aria-expanded'),'true');
    await page.mouse.move(20,300);await panel.waitFor({state:'hidden'});
    await trigger.click();await panel.waitFor({state:'visible'});
    await panel.getByRole('button',{name:'维护',exact:true}).focus();
    await page.keyboard.press('Escape');await panel.waitFor({state:'hidden'});
    assert.equal(await page.evaluate(()=>document.activeElement?.classList.contains('header-pl-tool')),true);
    await trigger.focus();await page.keyboard.press('Enter');await panel.waitFor({state:'visible'});
    await page.keyboard.press('Escape');await panel.waitFor({state:'hidden'});
    await trigger.focus();await page.keyboard.press('Space');await panel.waitFor({state:'visible'});
    await page.keyboard.press('Escape');await panel.waitFor({state:'hidden'});
  });
  await check('顶栏浮层点击维护时先关闭再打开管理弹窗',async()=>{
    const trigger=page.locator('.header-pl-tool');
    const panel=page.locator('.pl-header-popover .pl-popover-body');
    await trigger.click();await panel.waitFor({state:'visible'});
    await panel.getByRole('button',{name:'维护',exact:true}).click();
    await panel.waitFor({state:'hidden'});
    await page.getByText('维护个人网址',{exact:true}).waitFor({state:'visible'});
    assert.equal(await trigger.getAttribute('aria-expanded'),'false');
    await page.locator('.ant-modal-wrap').filter({hasText:'维护个人网址'}).getByRole('button',{name:'Close',exact:true}).click();
    await page.getByText('维护个人网址',{exact:true}).waitFor({state:'hidden'});
  });
  await check('个人字段、去重、上限、写入失败、删空、冲突及账号隔离',async()=>{
    const result=await page.evaluate(()=>{
      const {personal:p,user,tenant}=window.review; const errors=[]; const expect=(ok,label)=>{if(!ok)errors.push(label)};
      expect(p.links.length===0,'首次为空'); expect(p.addLink('知识库','HTTPS://EXAMPLE.COM:443').ok,'添加');
      expect(!p.addLink('另一名称','example.com/').ok,'规范化去重');
      for(const url of ['mailto:user@example.com','javascript:alert(1)','https://user:pass@example.com','not a url'])expect(!p.addLink('非法',url).ok,'非法输入');
      expect(p.addLink('知识库','example.com/path').sameName,'同名不阻断');
      const id=p.links[0].id; expect(p.updateLink(id,'知识库','example.com/').unchanged,'无改动');
      const count=p.links.length, raw=localStorage.getItem('flowos_personal_links:links-review-a');
      const original=Storage.prototype.setItem; Storage.prototype.setItem=function(){throw new Error('quota')};
      expect(!p.addLink('失败','failure.example').ok,'保存失败'); expect(p.links.length===count,'失败内存不变'); Storage.prototype.setItem=original;
      expect(localStorage.getItem('flowos_personal_links:links-review-a')===raw,'持久数据不变');
      for(let i=2;i<30;i++)expect(p.addLink('条目'+i,'https://example.com/'+i).ok,'添加到30');
      tenant.currentTenantId='review-tenant-b'; expect(p.links.length===30,'个人跨租户'); expect(!p.addLink('第31条','https://example.com/31').ok,'30上限');
      const baseline=p.links.length; localStorage.setItem('flowos_personal_links:links-review-a','[]'); expect(!p.removeLink(p.links[0].id).ok && p.links.length===baseline,'冲突拒绝覆盖');
      p.reload(); expect(p.links.length===0,'重新加载'); expect(p.addLink('删空','empty.example').ok,'添加后删空'); p.removeLink(p.links[0].id); p.reload();expect(p.links.length===0,'删空重载');
      p.addLink('甲','a.example'); user.account='links-review-b';expect(p.links.length===0,'新账号隔离');p.addLink('乙','b.example'); user.account='links-review-a';expect(p.links[0]?.title==='甲','旧账号保留');
      return errors;
    }); assert.deepEqual(result,[]);
  });
  await check('公共租户隔离、独立额度、启停和写入权限',async()=>{
    const errors=await page.evaluate(()=>{
      const {publicStore:p,personal,user,tenant}=window.review; const errors=[];const expect=(ok,label)=>{if(!ok)errors.push(label)};
      expect(p.addLink('公共一','public.example',false).ok,'公共添加');expect(p.visibleLinks.length===0,'停用不展示');
      p.updateLink(p.links[0].id,'公共一','public.example',true);expect(p.visibleLinks.length===1,'启用展示');expect(personal.links.length===1,'个人额度独立');
      expect(!p.addLink('重复','https://PUBLIC.EXAMPLE:443/').ok,'公共去重');
      user.roleKey='ops-admin';expect(!p.addLink('越权','deny.example').ok,'运营禁止维护');user.roleKey='tenant-admin';
      tenant.currentTenantId='review-tenant-a';expect(p.links.length===0,'公共跨租户隔离');tenant.currentTenantId='review-tenant-b';expect(p.links.length===1,'切回公共列表');return errors;
    });assert.deepEqual(errors,[]);
  });
  await check('未保存退出、去重错误、删除确认和保存失败保留输入',async()=>{
    await page.getByRole('button',{name:'维护',exact:true}).click(); await page.getByRole('button',{name:/添加网址/}).click();
    await page.locator('#link-title').fill('未保存');await page.locator('#link-url').fill('draft.example');
    await page.getByRole('button',{name:/^取\s*消$/}).click();await page.getByText('当前内容尚未保存，是否放弃修改？',{exact:true}).waitFor();
    await page.getByRole('button',{name:'继续编辑',exact:true}).click();assert.equal(await page.locator('#link-title').inputValue(),'未保存');
    await page.evaluate(()=>{window.review.originalSetItem=Storage.prototype.setItem;Storage.prototype.setItem=function(){throw Error('quota')};});
    await page.getByRole('button',{name:/^保\s*存$/}).click();await page.getByText('保存失败，请重试',{exact:true}).waitFor();assert.equal(await page.locator('#link-title').inputValue(),'未保存');
    await page.evaluate(()=>{Storage.prototype.setItem=window.review.originalSetItem;});await page.getByRole('button',{name:/^保\s*存$/}).click();await page.locator('#link-title').waitFor({state:'hidden'});
    await page.getByRole('button',{name:'删除',exact:true}).last().click();await page.getByRole('button',{name:/^取\s*消$/}).click();assert.equal(await page.evaluate(()=>window.review.personal.links.length),2);
    await page.getByRole('button',{name:'删除',exact:true}).last().click();await page.getByRole('button',{name:'确认删除',exact:true}).click();assert.equal(await page.evaluate(()=>window.review.personal.links.length),1);
    await page.getByText('删除网址',{exact:true}).waitFor({state:'hidden'});
    await page.locator('.ant-modal-wrap').filter({hasText:'维护个人网址'}).getByRole('button',{name:'Close',exact:true}).click();
    await page.waitForFunction(()=>!Array.from(document.querySelectorAll('.ant-modal-wrap')).some(el=>getComputedStyle(el).display!=='none'));
  });
  await check('公共管理表单',async()=>{
    await page.getByRole('button',{name:/维护公共网站/}).click();await page.getByRole('button',{name:/添加网址/}).click();await page.locator('#link-title').fill('新公共');await page.locator('#link-url').fill('new-public.example');
    await page.getByRole('button',{name:/^保\s*存$/}).click();await page.locator('#link-title').waitFor({state:'hidden'});
    assert.equal(await page.evaluate(()=>window.review.publicStore.links.length),2);assert.equal(await page.evaluate(()=>window.review.publicStore.visibleLinks.length),1);
  });
  await check('公共上下文切换与路由离开保护',async()=>{
    await page.getByRole('button',{name:'编辑',exact:true}).first().click();await page.locator('#link-title').fill('公共草稿保护');
    await page.evaluate(()=>{window.review.pendingContext=window.review.confirmPublicLinksContextChange();});
    await page.getByRole('button',{name:'继续编辑',exact:true}).click();assert.equal(await page.evaluate(()=>window.review.pendingContext),false);assert.equal(await page.locator('#link-title').inputValue(),'公共草稿保护');
    await page.evaluate(()=>{window.review.pendingContext=window.review.confirmPublicLinksContextChange();});await page.getByRole('button',{name:'放弃修改',exact:true}).click();assert.equal(await page.evaluate(()=>window.review.pendingContext),true);
    await page.waitForFunction(()=>!Array.from(document.querySelectorAll('.ant-modal-wrap')).some(el=>getComputedStyle(el).display!=='none'));
    await page.getByRole('button',{name:'维护',exact:true}).click();await page.getByRole('button',{name:/添加网址/}).click();await page.locator('#link-title').fill('路由草稿');
    await page.evaluate(()=>{window.review.pendingRoute=window.review.router.push('/away');});await page.getByRole('button',{name:'继续编辑',exact:true}).click();await page.evaluate(()=>window.review.pendingRoute);assert.equal(await page.evaluate(()=>window.review.router.currentRoute.value.path),'/');
    await page.evaluate(()=>{window.review.pendingRoute=window.review.router.push('/away');});await page.getByRole('button',{name:'放弃修改',exact:true}).click();await page.evaluate(()=>window.review.pendingRoute);assert.equal(await page.evaluate(()=>window.review.router.currentRoute.value.path),'/away');
  });
  assert.deepEqual(pageErrors,[]);checks.push({name:'浏览器无业务运行异常（表格ResizeObserver布局提示单列观察）',result:'passed'});
} catch(error) {checks.push({name:'回归异常',result:'failed',detail:error.message});throw error;}
finally { if(reportPath)fs.writeFileSync(reportPath,JSON.stringify({environment:'isolated headless Chromium; mocked identity and tenant; localStorage prototype only',observations:['表格布局触发ResizeObserver loop提示，已与业务异常分开；未操作用户浏览器、未采截图。'],checks},null,2));await browser?.close();await server.close(); }
