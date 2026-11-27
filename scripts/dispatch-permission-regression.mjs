import assert from 'node:assert/strict';
import { createServer, loadConfigFromFile } from 'vite';
import { createPinia, setActivePinia } from 'pinia';
import { nextTick } from 'vue';

const memory = new Map();
globalThis.localStorage = globalThis.sessionStorage = {
  getItem: (key) => memory.get(key) ?? null,
  setItem: (key, value) => memory.set(key, value),
  removeItem: (key) => memory.delete(key),
};
globalThis.window = globalThis;
globalThis.addEventListener = globalThis.removeEventListener = () => {};
globalThis.fetch = async () => { throw new Error('External requests are forbidden'); };
const nativeTimeout = globalThis.setTimeout;
globalThis.setTimeout = (...args) => nativeTimeout(...args).unref();

const loaded = await loadConfigFromFile({ command: 'serve', mode: 'test' }, 'vite.config.ts');
const server = await createServer({
  ...loaded.config,
  configFile: false,
  plugins: loaded.config.plugins.filter((plugin) => plugin?.name !== 'unplugin-vue-components'),
  server: { middlewareMode: true, hmr: false },
  appType: 'custom',
  logLevel: 'error',
});

let checks = 0;
const pass = (name) => { checks += 1; console.log(`PASS ${name}`); };

try {
  setActivePinia(createPinia());
  const { useTenantStore } = await server.ssrLoadModule('/src/stores/tenant.ts');
  const { useUserStore } = await server.ssrLoadModule('/src/stores/user.ts');
  const { useDispatchStore } = await server.ssrLoadModule('/src/stores/dispatch.ts');
  const { TICKETS } = await server.ssrLoadModule('/src/mock/tickets.ts');
  const tenant = useTenantStore();
  const user = useUserStore();

  tenant.currentTenantId = 'tenant-a';
  user.setRole('tenant-admin');
  const dispatch = useDispatchStore();
  await nextTick();
  const poolId = dispatch.pools[0].id;
  const originalName = dispatch.pools[0].name;
  const allAgents = dispatch.agents.map((row) => ({ name: row.name, groupIds: [...row.groupIds] }));
  assert.equal(dispatch.renamePool(poolId, `${originalName}-A`).ok, true);
  assert.ok(dispatch.pools.every((row) => row.tenantId === 'tenant-a'));

  tenant.currentTenantId = 'tenant-b';
  await nextTick();
  assert.equal(dispatch.pools[0].name, originalName);
  assert.ok(dispatch.pools.every((row) => row.tenantId === 'tenant-b'));
  const tenantBExport = dispatch.exportSnapshot();
  assert.equal(tenantBExport.ok, true);
  assert.ok(tenantBExport.data.pools.every((row) => row.tenantId === 'tenant-b'));
  assert.ok(tenantBExport.data.logs.every((row) => row.tenantId === 'tenant-b'));
  tenant.currentTenantId = 'tenant-a';
  await nextTick();
  assert.equal(dispatch.pools[0].name, `${originalName}-A`);
  pass('tenant scoped cache, entities and export do not relabel or leak data');

  user.setRole('complaint-supervisor');
  const supervisor = dispatch.currentActor();
  const managedPool = dispatch.pools.find((row) => supervisor.managedPoolIds.includes(row.id));
  const outsidePool = dispatch.pools.find((row) => !supervisor.managedPoolIds.includes(row.id));
  assert.ok(managedPool && outsidePool, 'supervisor fixture must have managed and unmanaged pools');
  assert.equal(dispatch.canAccess('overview', { poolId: outsidePool.id }, supervisor), true);
  assert.equal(dispatch.canAccess('read-detail', { poolId: outsidePool.id }, supervisor), false);
  const outsideState = Object.values(dispatch.ticketStates).find((row) => row.poolId === outsidePool.id);
  if (outsideState) assert.equal(dispatch.ticketStateOf(outsideState.ticketNo, supervisor), undefined);
  assert.ok(dispatch.poolViews(supervisor).some((row) => row.id === outsidePool.id));
  pass('supervisor sees all-pool overview but only managed pool detail');

  user.setRole('agent-l2');
  const agent = dispatch.currentActor();
  const agentState = Object.values(dispatch.ticketStates)[0];
  const agentTicket = TICKETS.find((row) => row.no === agentState.ticketNo) ?? TICKETS[0];
  const beforeAgentState = JSON.stringify(dispatch.ticketStateOf(agentState.ticketNo, agent));
  assert.equal(agent.actorRole, 'agent');
  assert.equal(dispatch.canAccess('withdraw', { sourcePoolId: agentState.poolId }, agent), false);
  assert.equal(dispatch.canAccess('survey-return', { sourcePoolId: agentState.poolId }, agent), false);
  assert.equal(dispatch.withdrawTicket(agentState.ticketNo, agent).ok, false);
  assert.equal(dispatch.returnFromSurvey(agentTicket, {}, agent), null);
  assert.equal(JSON.stringify(dispatch.ticketStateOf(agentState.ticketNo, agent)), beforeAgentState);
  pass('ordinary agent cannot withdraw or return survey tickets even in own group');

  user.setRole('complaint-supervisor');
  const scopedSupervisor = dispatch.currentActor();
  const outsideAgent = allAgents.find((row) => !row.groupIds.some((id) => scopedSupervisor.managedGroupIds.includes(id)));
  const managedAgent = allAgents.find((row) => row.groupIds.some((id) => scopedSupervisor.managedGroupIds.includes(id)));
  assert.ok(outsideAgent && managedAgent, 'supervisor fixture must have managed and unmanaged agents');
  assert.equal(dispatch.agentOf(outsideAgent.name, scopedSupervisor), undefined);
  assert.equal(dispatch.agentView(outsideAgent.name, scopedSupervisor), undefined);
  assert.equal(dispatch.agentView(outsideAgent.name, scopedSupervisor)?.overAssigned, undefined);
  assert.ok(dispatch.agentView(managedAgent.name, scopedSupervisor));
  assert.equal(dispatch.config, null);
  assert.equal(Object.prototype.hasOwnProperty.call(dispatch, 'overAssigned'), false);
  assert.equal(Object.prototype.hasOwnProperty.call(dispatch, 'overClaimed'), false);
  pass('supervisor cannot read unmanaged agent details, over-cap flags or full config');

  user.setRole('qa');
  const readonly = dispatch.currentActor();
  const state = Object.values(dispatch.ticketStates)[0];
  const source = TICKETS.find((row) => row.no === state.ticketNo) ?? TICKETS[0];
  assert.equal(dispatch.withdrawTicket(state.ticketNo, readonly).ok, false);
  assert.equal(dispatch.setTicketPool(state.ticketNo, dispatch.pools[0].id, readonly).ok, false);
  assert.equal(dispatch.redispatchToPool(source, dispatch.pools[0].id, '调剂到池', '质检', '', readonly), null);
  assert.equal(dispatch.returnFromSurvey(source, {}, readonly), null);
  assert.equal(dispatch.recordManualTake(source, '张三', '改派', '质检', '', {}, readonly).ok, false);
  assert.equal(dispatch.dispatchNewTicket({ ...TICKETS[0], no: 'QA-CREATE-DENIED', assignee: null }, {}, readonly), null);
  const forgedSystem = { ...readonly, actorRole: 'system', actorId: '__dispatch_system__', actorName: '系统' };
  assert.equal(dispatch.dispatchNewTicket({ ...TICKETS[0], no: 'FORGED-SYSTEM', assignee: null }, {}, forgedSystem), null);
  assert.equal(globalThis.__flowosDispatch.dispatchNew({ ...TICKETS[0], no: 'DEV-DENIED', assignee: null }), null);
  pass('readonly and forged system actors cannot mutate through store or dev window');

  user.setRole('tenant-admin');
  const admin = dispatch.currentActor();
  const sourceState = Object.values(dispatch.ticketStates)[0];
  const targetPool = dispatch.pools.find((row) => row.id !== sourceState.poolId);
  assert.ok(targetPool);
  assert.equal(dispatch.canAccess('change-pool', { sourcePoolId: sourceState.poolId, targetPoolId: targetPool.id }, admin), true);
  const forgedExpanded = { ...admin, managedPoolIds: [...admin.managedPoolIds, 'foreign-pool'] };
  assert.equal(dispatch.canAccess('change-pool', { sourcePoolId: sourceState.poolId, targetPoolId: targetPool.id }, forgedExpanded), false);
  pass('change-pool validates trusted actor plus source and target scopes');

  console.log(`PASS dispatch permission regression ${checks}/6`);
} finally {
  await server.close();
}
process.exit(0);
