import { describe, expect, it } from 'vitest';
import { buildCsp } from './csp';

describe('buildCsp', () => {
  it('只放行自己與 Supabase 專案網址', () => {
    const csp = buildCsp('https://abc123.supabase.co');
    expect(csp).toContain("connect-src 'self' https://abc123.supabase.co;");
    expect(csp).toContain("script-src 'self';");
    expect(csp).toContain("object-src 'none'");
  });

  it('網址帶路徑也只取來源', () => {
    expect(buildCsp('https://abc123.supabase.co/rest/v1/')).toContain('https://abc123.supabase.co;');
    expect(buildCsp('https://abc123.supabase.co/rest/v1/')).not.toContain('/rest/v1');
  });

  it('沒有設定、不是 https、不合法時，不放行任何外部連線', () => {
    for (const bad of [undefined, '', 'http://abc.supabase.co', 'not a url', 'javascript:alert(1)']) {
      expect(buildCsp(bad)).toContain("connect-src 'self'; object-src");
    }
  });

  it('不放行行內腳本與 eval', () => {
    const csp = buildCsp('https://abc123.supabase.co');
    expect(csp).not.toContain('unsafe-eval');
    expect(csp).not.toMatch(/script-src[^;]*unsafe-inline/);
    expect(csp).not.toMatch(/(^|; )style-src [^;]*unsafe-inline/);
  });
});
