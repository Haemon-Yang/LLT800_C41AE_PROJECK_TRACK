// 登入表單的純邏輯。只做格式上的檢查；真正的規則（密碼、頻率）由後端強制，
// 畫面不得把這些規則說出來，所以失敗訊息一律是通用文字。
// 目前沒有自助註冊：帳號由管理者在畫面上建立（見 components/admin/CreateAccountDialog.tsx）。

export const AUTH_MESSAGES = {
  signInFailed: '登入失敗，請確認輸入的資料，或稍後再試。',
  required: '請填寫 Email 與密碼。',
} as const;

export type AuthFormError = 'required';

export function validateSignIn(email: string, password: string): AuthFormError | null {
  return email.trim() === '' || password === '' ? 'required' : null;
}
