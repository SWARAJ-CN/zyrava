export const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function newPasswordIssue(value: string): string | undefined {
  if (value.length < 8) return "Use at least 8 characters.";
  if (new TextEncoder().encode(value).length > 72) {
    return "Choose a shorter password. Some characters take more space.";
  }
  if (!/[A-Za-z]/.test(value) || !/\d/.test(value)) return "Mix letters and numbers.";
}
