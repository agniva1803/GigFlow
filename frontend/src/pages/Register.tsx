import { useState } from 'react';
import type { FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Mail, User, Check, Circle } from 'lucide-react';
import toast from 'react-hot-toast';
import { authApi } from '../api/auth';
import { apiErrorMessage, apiFieldErrors, apiStatus } from '../lib/apiError';
import { PASSWORD_RULES, unmetPasswordRules } from '../lib/passwordRules';
import { useAuthStore } from '../store/authStore';
import { Button } from '../components/ui/Button';
import { Input } from '../components/ui/Input';
import { PasswordInput } from '../components/ui/PasswordInput';
import { FormAlert } from '../components/ui/FormAlert';

export const RegisterPage = () => {
  const navigate = useNavigate();
  const { setAuth } = useAuthStore();
  const [isLoading, setIsLoading] = useState(false);
  const [form, setForm] = useState({ name: '', email: '', password: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const clear = (field: string) => { setFormError(null); setErrors((e) => (e[field] ? { ...e, [field]: '' } : e)); };

  const validate = () => {
    const e: Record<string, string> = {};
    if (!form.name.trim() || form.name.length < 2) e.name = 'Name must be at least 2 characters';
    if (!form.email) e.email = 'Email is required';
    else if (!/^\S+@\S+\.\S+$/.test(form.email)) e.email = 'Invalid email';
    if (!form.password) e.password = 'Password is required';
    else if (unmetPasswordRules(form.password).length) e.password = 'Your password does not meet all the requirements below';
    setErrors(e);
    return !Object.keys(e).length;
  };

  const handleSubmit = async (ev: FormEvent) => {
    ev.preventDefault();
    setFormError(null);
    if (!validate()) return;
    setIsLoading(true);
    try {
      const res = await authApi.register({ ...form, name: form.name.trim(), email: form.email.trim() });
      if (res.success && res.data) {
        setAuth(res.data.user, res.data.token);
        toast.success(`Welcome to GigFlow, ${res.data.user.name}!`);
        navigate('/');
      }
    } catch (err: unknown) {
      const fields = apiFieldErrors(err);
      if (apiStatus(err) === 409) {
        setErrors({ email: 'An account with this email already exists. Try signing in instead.' });
      } else if (Object.keys(fields).length) {
        setErrors(fields); // the server's specific reason, next to the field it is about
      } else {
        setFormError(apiErrorMessage(err, 'Registration failed. Please try again.'));
      }
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <main className="min-h-screen flex items-center justify-center p-4" style={{ backgroundColor: 'var(--bg-primary)' }}>
      <div className="absolute inset-0 overflow-hidden pointer-events-none">
        <div className="absolute -top-40 -right-40 w-96 h-96 bg-brand-500/10 rounded-full blur-3xl" />
        <div className="absolute -bottom-40 -left-40 w-96 h-96 bg-accent/10 rounded-full blur-3xl" />
      </div>

      <div className="relative w-full max-w-sm animate-fade-in">
        <div className="text-center mb-8">
          <div className="inline-flex items-center gap-2.5 mb-3">
            <img src="/assets/logo-mark.svg" alt="GigFlow" className="w-10 h-10 rounded-xl shadow-lg" />
            <span className="font-display font-bold text-2xl" style={{ color: 'var(--text-primary)' }}>GigFlow</span>
          </div>
          <p className="text-sm" style={{ color: 'var(--text-muted)' }}>Smart Leads Dashboard</p>
        </div>

        <div className="card p-6 shadow-xl">
          <h1 className="text-xl font-bold mb-1" style={{ color: 'var(--text-primary)' }}>Create account</h1>
          <p className="text-sm mb-6" style={{ color: 'var(--text-muted)' }}>Join GigFlow to manage your leads</p>

          <form onSubmit={handleSubmit} className="space-y-4">
            <Input
              label="Full Name"
              placeholder="Your full name"
              autoComplete="name"
              leftIcon={<User className="w-4 h-4" />}
              value={form.name}
              onChange={(e) => { setForm({ ...form, name: e.target.value }); clear('name'); }}
              error={errors.name}
            />
            <Input
              label="Email"
              type="email"
              placeholder="you@example.com"
              autoComplete="email"
              leftIcon={<Mail className="w-4 h-4" />}
              value={form.email}
              onChange={(e) => { setForm({ ...form, email: e.target.value }); clear('email'); }}
              error={errors.email}
            />
            <div>
              <PasswordInput
                label="Password"
                placeholder="Choose a password"
                value={form.password}
                onChange={(e) => { setForm({ ...form, password: e.target.value }); clear('password'); }}
                error={errors.password}
                autoComplete="new-password"
                hintId="password-rules"
              />
              <ul id="password-rules" className="mt-2 space-y-1" aria-label="Password requirements">
                {PASSWORD_RULES.map((r) => {
                  const ok = r.met(form.password);
                  return (
                    <li key={r.id} data-testid={`rule-${r.id}`} data-met={ok} className="flex items-center gap-1.5 text-xs" style={{ color: ok ? 'var(--success, #16a34a)' : 'var(--text-muted)' }}>
                      {ok ? <Check className="w-3.5 h-3.5" aria-hidden="true" /> : <Circle className="w-3.5 h-3.5" aria-hidden="true" />}
                      <span>{r.label}</span>
                      <span className="sr-only">{ok ? ' (met)' : ' (not met yet)'}</span>
                    </li>
                  );
                })}
              </ul>
            </div>

            <FormAlert message={formError} />

            <Button type="submit" className="w-full" isLoading={isLoading}>Create Account</Button>
          </form>

          <p className="text-center text-sm mt-5" style={{ color: 'var(--text-muted)' }}>
            Already have an account?{' '}
            <Link to="/login" className="text-brand-700 dark:text-brand-400 font-medium hover:underline">Sign in</Link>
          </p>
        </div>
      </div>
    </main>
  );
};
