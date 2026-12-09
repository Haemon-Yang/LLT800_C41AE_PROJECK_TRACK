// Content-Security-Policy（內容安全政策）。GitHub Pages 不能設 HTTP 標頭，所以只能放在 <meta>。
// 注意：<meta> 版本不支援 frame-ancestors、report-uri、sandbox，這是平台限制（見 docs/security.md）。
// 只在正式建置注入；開發伺服器需要行內腳本與 WebSocket，不套用。
//
// 各項的理由：
//   script-src 'self'            只執行自己打包出來的腳本；沒有行內腳本、沒有 eval。
//   style-src 'self'             樣式表只來自自己的檔案。
//   style-src-attr 'unsafe-inline'  畫面有許多 style="…" 屬性（時間軸位置、顏色）；只放行屬性，不放行 <style> 區塊。
//   img-src 'self' data:         下拉箭頭用 data: 的 SVG 當背景。
//   connect-src                  只能連自己與 Supabase 專案網址。
//   object-src 'none'、base-uri 'self'、form-action 'self'  關掉外掛、禁止改 base、禁止表單送到別處。

export function buildCsp(supabaseUrl: string | undefined): string {
  let supabaseOrigin = '';
  if (supabaseUrl) {
    try {
      const u = new URL(supabaseUrl);
      if (u.protocol === 'https:') supabaseOrigin = u.origin;
    } catch {
      // 網址不合法就不放行任何外部連線
    }
  }
  const directives: Array<[string, string[]]> = [
    ['default-src', ["'self'"]],
    ['script-src', ["'self'"]],
    ['style-src', ["'self'"]],
    ['style-src-attr', ["'unsafe-inline'"]],
    ['img-src', ["'self'", 'data:']],
    ['font-src', ["'self'"]],
    ['connect-src', ["'self'", ...(supabaseOrigin ? [supabaseOrigin] : [])]],
    ['object-src', ["'none'"]],
    ['base-uri', ["'self'"]],
    ['form-action', ["'self'"]],
  ];
  return directives.map(([name, values]) => `${name} ${values.join(' ')}`).join('; ');
}
