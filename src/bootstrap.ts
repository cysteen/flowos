// index.html 已还原静态托管的深链。先按真实路径分流，避免加载另一端的启动逻辑。
const base = import.meta.env.BASE_URL;
const { pathname } = window.location;
const mobileWork = pathname.startsWith(base)
  && /^m\/(?:tickets(?:\/[^/]+)?|query|approvals|me|login)\/?$/i.test(pathname.slice(base.length));

if (mobileWork) {
  void import('./views/mobile/work/entry');
} else {
  void import('./main');
}
