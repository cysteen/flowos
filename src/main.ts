import { createApp } from 'vue';
import { createPinia } from 'pinia';
import dayjs from 'dayjs';
import 'dayjs/locale/zh-cn';
import App from './App.vue';
import router from './router';
import { useFlashStore } from './stores/flash';
import { useDispatchStore } from './stores/dispatch';
import { startSlaPauseCompensationScheduler } from './stores/slaLedger';
import './styles/global.css';
import './styles/page-tabs.css';

// 日期选择器的星期、月份随 dayjs locale 显示：与 App.vue 里 antd 的 zhCN 配套，须在挂载前设置
dayjs.locale('zh-cn');

const app = createApp(App);

// 先装 Pinia 再装 Router：路由守卫内 useUserStore() 才有可用实例
app.use(createPinia());
// 刷机服务随应用启动：读回刷机单缓存并起回传对账（930 教育刷机单），任何页面进来都续得上计时
try {
  useFlashStore();
} catch (err) {
  console.error('[FlowOS] flash store init failed', err);
}
// 【1215】智能派单随应用启动：回放派单改写过的工单行，任何页面进来工单与派单状态一致
try {
  useDispatchStore();
} catch (err) {
  console.error('[FlowOS] dispatch store init failed', err);
}
try {
  startSlaPauseCompensationScheduler();
} catch (err) {
  console.error('[FlowOS] SLA compensation scheduler init failed', err);
}
app.use(router);

app.config.errorHandler = (err, _instance, info) => {
  console.error('[FlowOS] render error', err, info);
};

app.mount('#app');
