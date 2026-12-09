import { describe, expect, it } from 'vitest';
import { accountActions, describeAudit, sortAccounts, type AuditNames } from './admin';
import type { AdminAccount, AuditEntry } from '../types';

const acc = (id: string, name: string, role: 'member' | 'admin', status: 'pending' | 'approved' | 'disabled'): AdminAccount => ({
  id,
  display_name: name,
  email: `${id}@example.com`,
  role,
  status,
  created_at: '2026-12-01T00:00:00Z',
  removed_at: null,
});

describe('sortAccounts', () => {
  it('待核准最前面，其次已核准，最後已停用，同組依名稱', () => {
    const sorted = sortAccounts([acc('1', 'b', 'member', 'disabled'), acc('2', 'z', 'member', 'approved'), acc('3', 'a', 'member', 'approved'), acc('4', 'm', 'member', 'pending')]);
    expect(sorted.map((a) => a.id)).toEqual(['4', '3', '2', '1']);
  });
});

describe('accountActions', () => {
  const me = acc('me', 'me', 'admin', 'approved');
  const other = acc('o', 'o', 'admin', 'approved');

  it('對自己沒有任何動作', () => {
    expect(accountActions('me', me, [me, other])).toEqual({ approve: false, disable: false, enable: false, remove: false, changeRoleTo: null });
  });
  it('待核准：核准或拒絕，不能改角色', () => {
    const p = acc('p', 'p', 'member', 'pending');
    expect(accountActions('me', p, [me, p])).toEqual({ approve: true, disable: true, enable: false, remove: false, changeRoleTo: null });
  });
  it('已核准的成員：可停用、可升為管理者', () => {
    const m = acc('m', 'm', 'member', 'approved');
    expect(accountActions('me', m, [me, m])).toEqual({ approve: false, disable: true, enable: false, remove: false, changeRoleTo: 'admin' });
  });
  it('另一位管理者：可停用、可降為成員', () => {
    expect(accountActions('me', other, [me, other])).toEqual({ approve: false, disable: true, enable: false, remove: false, changeRoleTo: 'member' });
  });
  it('最後一位已核准的管理者不能停用或降級', () => {
    const stoppedAdmin = acc('d', 'd', 'admin', 'disabled');
    const lone = acc('l', 'l', 'admin', 'approved');
    // 操作者不是它自己，但它是唯一已核准的管理者（例如操作者的資料不在清單中）。
    expect(accountActions('x', lone, [lone, stoppedAdmin])).toEqual({ approve: false, disable: false, enable: false, remove: false, changeRoleTo: null });
  });
  it('已停用：可以啟用，也可以移除', () => {
    const d = acc('d', 'd', 'member', 'disabled');
    expect(accountActions('me', d, [me, d])).toEqual({ approve: false, disable: false, enable: true, remove: true, changeRoleTo: null });
  });
  it('已移除：沒有任何動作，排在最後', () => {
    const gone = { ...acc('g', 'g', 'member', 'disabled'), removed_at: '2026-12-11T00:00:00Z' };
    expect(accountActions('me', gone, [me, gone])).toEqual({ approve: false, disable: false, enable: false, remove: false, changeRoleTo: null });
    expect(sortAccounts([gone, acc('1', 'z', 'member', 'disabled')]).map((a) => a.id)).toEqual(['1', 'g']);
  });
});

describe('describeAudit', () => {
  const names: AuditNames = {
    profile: new Map([['a', 'Alice'], ['b', 'Bob']]),
    project: new Map([['p', 'Alpha']]),
  };
  const entry = (action: string, detail: unknown, target_id: string | null = 'b', actor_id: string | null = 'a'): AuditEntry => ({
    id: 1,
    occurred_at: '2026-12-07T00:00:00Z',
    actor_id,
    action,
    target_type: 'x',
    target_id,
    detail,
  });

  it('帳號動作用顯示名稱', () => {
    expect(describeAudit(entry('account.approve', {}), names)).toBe('Alice 核准了帳號「Bob」');
    expect(describeAudit(entry('account.disable', {}), names)).toBe('Alice 停用了帳號「Bob」');
    expect(describeAudit(entry('account.create', {}), names)).toBe('Alice 建立了帳號「Bob」');
    expect(describeAudit(entry('account.password_reset', {}), names)).toBe('Alice 重設了帳號「Bob」的密碼');
    expect(describeAudit(entry('account.role_change', { to: 'admin' }), names)).toBe('Alice 把「Bob」的角色改成管理者');
  });
  it('project 與類別', () => {
    expect(describeAudit(entry('project.member_add', { user_id: 'b' }, 'p'), names)).toBe('Alice 把「Bob」加入 project「Alpha」');
    expect(describeAudit(entry('category.create', { project_id: 'p', is_active: true }, 'c'), names)).toBe('Alice 新增了 project「Alpha」的固定類別');
    expect(describeAudit(entry('category.update', { project_id: 'p', is_active: false, was_active: true }, 'c'), names)).toBe('Alice 修改了 project「Alpha」的固定類別（已停用）');
    // 搬成 per-project 之前的舊紀錄沒有 project_id
    expect(describeAudit(entry('category.update', { is_active: true, was_active: false }, 'c'), names)).toBe('Alice 修改了固定類別（已啟用）');
  });
  it('project 封存、還原、刪除', () => {
    expect(describeAudit(entry('project.archive', {}, 'p'), names)).toBe('Alice 封存了 project「Alpha」');
    expect(describeAudit(entry('project.restore', {}, 'p'), names)).toBe('Alice 還原了 project「Alpha」');
    // 刪除後 project 已不存在，名稱記在稽核 detail
    expect(describeAudit(entry('project.delete', { name: 'Gone' }, 'zz'), names)).toBe('Alice 刪除了 project「Gone」');
  });
  it('事件只說做了什麼，不含內容', () => {
    const text = describeAudit(entry('event.update', { what: '機密內容' }, 'e1'), names);
    expect(text).toBe('Alice 修改了一筆事件（內容不記在這裡）');
    expect(text).not.toContain('機密');
  });
  it('找不到名稱或沒有執行者', () => {
    expect(describeAudit(entry('account.approve', {}, 'zz', null), names)).toBe('系統 核准了帳號「（已不存在或無法辨識）」');
  });
  it('不認得的動作仍然顯示', () => {
    expect(describeAudit(entry('foo.bar', {}), names)).toBe('Alice 執行了 foo.bar');
  });
});
