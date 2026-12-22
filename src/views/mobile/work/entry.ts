import { createApp, h } from 'vue';
import { createPinia } from 'pinia';
import { createRouter, createWebHistory, RouterView } from 'vue-router';
import WorkShell from './WorkShell.vue';
import WorkLogin from './WorkLogin.vue';
import { useMobileWork } from './model';

const pinia = createPinia();
const work = useMobileWork(pinia);
let destination = '/m/tickets';

function login() {
  work.login();
  const next = destination;
  destination = '/m/tickets';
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
    if (work.loggedIn) return { name: 'm-tickets', replace: true };
    return;
  }
  if (!work.loggedIn) {
    if (!from.name) destination = to.fullPath;
    return { name: 'm-login', replace: true };
  }
});

// 浏览器恢复历史快照时，避免已退出账号回到上一次的工单页面。
window.addEventListener('pageshow', event => {
  if (event.persisted && work.loggedIn !== work.hasSession()) window.location.reload();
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
