// 登入、註冊表單的純邏輯。只做格式上的檢查；真正的規則（網域、密碼強度、頻率）由後端強制，
// 畫面不得把這些規則說出來，所以失敗訊息一律是通用文字。

export const AUTH_MESSAGES = {
  signInFailed: '登入失敗，請確認輸入的資料，或稍後再試。',
  signUpFailed: '無法完成註冊，請確認輸入的資料，或稍後再試。',
  required: '請填寫 Email 與密碼。',
  mismatch: '兩次輸入的密碼不一致。',
} as const;

export type AuthFormError = 'required' | 'mismatch';

/** 只檢查「有填」與「兩次相同」。不在畫面提示密碼長度等規則。 */
export function validateSignUp(email: string, password: string, confirm: string): AuthFormError | null {
  if (email.trim() === '' || password === '') return 'required';
  if (password !== confirm) return 'mismatch';
  return null;
}

export function validateSignIn(email: string, password: string): AuthFormError | null {
  return email.trim() === '' || password === '' ? 'required' : null;
}
