import { useState } from 'react';
import type { FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Mail } from 'lucide-react';
import toast from 'react-hot-toast';
import { authApi } from '../api/auth';
import { apiErrorMessage } from '../lib/apiError';
import { useAuthStore } from '../store/authStore';
import { Button } from '../components/ui/Button';
import { Input } from '../components/ui/Input';
import { PasswordInput } from '../components/ui/PasswordInput';
import { FormAlert } from '../components/ui/FormAlert';

export const LoginPage = () => {
  const navigate = useNavigate();
  const { setAuth } = useAuthStore();
  const [isLoading, setIsLoading] = useState(false);
  const [form, setForm] = useState({ email: '', password: '' });
  const [errors, setErrors] = useState<{ email?: string; password?: string }>({});
  const [formError, setFormError] = useState<string | null>(null);

  const validate = () => {
    const e: typeof errors = {};
    if (!form.email) e.email = 'Email is required';
    else if (!/^\S+@\S+\.\S+$/.test(form.email)) e.email = 'Invalid email';
    if (!form.password) e.password = 'Password is required';
    setErrors(e);
    return !Object.keys(e).length;
  };

  const handleSubmit = async (ev: FormEvent) => {
    ev.preventDefault();
    setFormError(null);
    if (!validate()) return;
    setIsLoading(true);
    try {
      const res = await authApi.login({ ...form, email: form.email.trim() });
      if (res.success && res.data) {
        setAuth(res.data.user, res.data.token);
        toast.success(`Welcome back, ${res.data.user.name}!`);
        navigate('/');
      }
    } catch (err: unknown) {
      // Shown next to the form (and announced to screen readers), not in a toast that disappears after 3 seconds.
      setFormError(apiErrorMessage(err, 'Sign-in failed. Please try again.'));
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <main className="min-h-screen flex items-center justify-center p-4" style={{ backgroundColor: 'var(--bg-primary)' }}>
      {/* Background decoration */}
      <div className="absolute inset-0 overflow-hidden pointer-events-none">
        <div className="absolute -top-40 -right-40 w-96 h-96 bg-brand-500/10 rounded-full blur-3xl" />
        <div className="absolute -bottom-40 -left-40 w-96 h-96 bg-accent/10 rounded-full blur-3xl" />
      </div>

      <div className="relative w-full max-w-sm animate-fade-in">
        {/* Logo */}
        <div className="text-center mb-8">
          <div className="inline-flex items-center gap-2.5 mb-3">
            <img src="/assets/logo-mark.svg" alt="GigFlow" className="w-10 h-10 rounded-xl shadow-lg" />
            <span className="font-display font-bold text-2xl" style={{ color: 'var(--text-primary)' }}>
              GigFlow
            </span>
          </div>
          <p className="text-sm" style={{ color: 'var(--text-muted)' }}>
            Smart Leads Dashboard
          </p>
        </div>

        <div className="card p-6 shadow-xl">
          <h1 className="text-xl font-bold mb-1" style={{ color: 'var(--text-primary)' }}>Sign in</h1>
          <p className="text-sm mb-6" style={{ color: 'var(--text-muted)' }}>
            Enter your credentials to continue
          </p>

          <form onSubmit={handleSubmit} className="space-y-4">
            <Input
              label="Email"
              type="email"
              placeholder="you@example.com"
              leftIcon={<Mail className="w-4 h-4" />}
              value={form.email}
              onChange={(e) => { setForm({ ...form, email: e.target.value }); setFormError(null); }}
              error={errors.email}
              autoComplete="email"
            />

            <PasswordInput
              label="Password"
              placeholder="Your password"
              value={form.password}
              onChange={(e) => { setForm({ ...form, password: e.target.value }); setFormError(null); }}
              error={errors.password}
              autoComplete="current-password"
            />

            <FormAlert message={formError} />

            <Button type="submit" className="w-full" isLoading={isLoading}>
              Sign In
            </Button>
          </form>

          <p className="text-center text-sm mt-5" style={{ color: 'var(--text-muted)' }}>
            Don't have an account?{' '}
            <Link to="/register" className="text-brand-700 dark:text-brand-400 font-medium hover:underline">
              Create one
            </Link>
          </p>
        </div>

      </div>
    </main>
  );
};
