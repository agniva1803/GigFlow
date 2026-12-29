/**
 * Password rules shown on the sign-up form. Mirror of the server's registerValidator
 * (backend/src/validators/auth.validator.ts), which is the authority: this only lets
 * people see what is required while typing. Keep the two in step.
 */
export const MIN_PASSWORD_LENGTH = 8;

export interface PasswordRule {
  id: 'length' | 'letter' | 'number';
  label: string;
  met: (password: string) => boolean;
}

export const PASSWORD_RULES: PasswordRule[] = [
  { id: 'length', label: `At least ${MIN_PASSWORD_LENGTH} characters`, met: (p) => p.length >= MIN_PASSWORD_LENGTH },
  { id: 'letter', label: 'At least one letter', met: (p) => /[A-Za-z]/.test(p) },
  { id: 'number', label: 'At least one number', met: (p) => /\d/.test(p) },
];

export const unmetPasswordRules = (password: string): PasswordRule[] => PASSWORD_RULES.filter((r) => !r.met(password));
