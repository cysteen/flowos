import { createApp, h } from 'vue';
import { createPinia } from 'pinia';
import { createRouter, createWebHistory, RouterView } from 'vue-router';
import WorkShell from './WorkShell.vue';
import WorkLogin from './WorkLogin.vue';
import { useMobileWork } from './model';
import { useMobileApprovals } from './mobileApprovals';
import { mobileProfiles, mobileAccountKey, type MobileRole } from './mobileRoles';
import { visibleTickets } from './workRelations';

const pinia = createPinia();
const work = useMobileWork(pinia);
const home = () => work.hasDesk ? 'm-tickets' : 'm-query';
let destination = '';

function login(role: MobileRole, post?: 'cs' | 'as') {
  work.login();
  if (!work.switchRole(role, post)) {
    work.logout();
    return;
  }
  const next = destination || { name: home() };
  destination = '';
  router.replace(next);
}

const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes: [
    { path: '/m/login', name: 'm-login', component: WorkLogin, props: { onLogin: login }, meta: { title: '登录' } },
    { path: '/m/tickets', name: 'm-tickets', component: WorkShell, meta: { public: true, title: '工作台' } },
    { path: '/m/query', name: 'm-query', component: WorkShell, meta: { public: true, title: '查询中心' } },
    { path: '/m/approvals', name: 'm-approvals', component: WorkShell, meta: { public: true, title: '审批中心' } },
    { path: '/m/me', name: 'm-me', component: WorkShell, meta: { public: true, title: '我的' } },
    { path: '/m/tickets/:no', name: 'm-ticket-detail', component: WorkShell, meta: { public: true, title: '工单详情' } },
    { path: '/:pathMatch(.*)*', name: 'original-app', component: { render: () => null } },
  ],
});

// 只恢复首次打开的移动端站内链接，不从外部参数读取跳转地址。
router.beforeEach((to, from) => {
  if (to.name === 'original-app') return;
  if (to.name === 'm-login') {
    if (work.loggedIn) return { name: home(), replace: true };
    return;
  }
  if (!work.loggedIn) {
    if (!from.name) destination = to.fullPath;
    return { name: 'm-login', replace: true };
  }
  if ((to.name === 'm-tickets' && !work.hasDesk) || (to.name === 'm-approvals' && !work.hasApproval)) {
    return { name: home(), replace: true };
  }
  if (to.name === 'm-ticket-detail') {
    // 查询可进入详情，不要求工作台权限。来源参数本身不授予工单或审批查看权。
    const no = String(to.params.no);
    const allowed = to.query.from === 'approvals'
      ? work.hasApproval && !!useMobileApprovals(pinia).source(no)
      : (to.query.source !== 'approvals' || work.hasApproval) && visibleTickets(work.rows, work).has(no);
    if (!allowed) {
      work.notice('工单不存在或当前账号无权查看');
      return { name: home(), replace: true };
    }
  }
});

// 从其他应用返回历史快照时，即使仍是登录态，也不能恢复另一演示账号的页面和草稿。
window.addEventListener('pageshow', event => {
  if (!event.persisted) return;
  if (work.loggedIn !== work.hasSession()) return window.location.reload();
  if (!work.loggedIn) return;
  try {
    const role = sessionStorage.getItem('flowos-mobile-work-demo-session-role') ?? mobileProfiles[0].role;
    if (role !== mobileAccountKey(work.profile)) window.location.reload();
  } catch { /* 存储不可用时仅使用当前页面的演示身份。 */ }
});

router.afterEach((to, _from, failure) => {
  if (failure) return;
  // 等面板和未保存内容的守卫放行、地址更新后，再由入口重新选择应用。
  if (to.name === 'original-app') {
    window.location.reload();
    return;
  }
  document.title = String(to.meta.title) + ' · 移动工单';
});

// 通过 RouterView 挂载，确保签入面板和工单详情能注册组件内导航守卫。
const app = createApp({ render: () => h(RouterView) });
app.use(pinia);
app.use(router);
app.mount('#app');
