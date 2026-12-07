import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { ArrowRight20Regular as ArrowRight } from '../../components/ui/appIcons';
import { Link, Navigate, useLocation } from 'react-router-dom';
import { z } from 'zod';
import { loginInputSchema } from '../../domain/session';
import type { LoginInput } from '../../domain/session';
import { demoAccounts, demoPassword } from '../../mocks/session';
import { useServices } from '../../services/ServicesProvider';
import { Button } from '../../components/primitives';
import { Brand } from '../../components/ui/Brand';
import { Surface } from '../../components/ui/Surface';
import { ErrorNotice } from '../../components/ui/Feedback';
import { useSession } from './SessionProvider';
import { useTheme } from '../../app/ThemeProvider';
import { themeCatalog } from '../../domain/themes';
import { ModernSignIn } from './ModernSignIn';
import './security.css';
import { PasswordInput } from '../../components/ui/PasswordInput';

const returnStateSchema = z.object({ returnTo: z.string() });
const allowedReturns = new Set([
  '/',
  '/knowledge',
  '/usage',
  '/models',
  '/plugins',
  '/settings',
  '/account',
  '/help',
  '/history',
  '/collections',
  '/workspace',
  '/requests',
  '/reviews',
]);

export function LoginPage() {
  const { mode, security } = useServices();
  const { user, signIn, signingIn, loginError, resetLoginError } = useSession();
  const location = useLocation();
  const { resolvedTheme } = useTheme();
  const form = useForm<LoginInput>({
    resolver: zodResolver(loginInputSchema),
    defaultValues: { email: '', password: '' },
  });

  if (user) {
    const parsed = returnStateSchema.safeParse(location.state);
    const destination =
      parsed.success && allowedReturns.has(parsed.data.returnTo) ? parsed.data.returnTo : '/';
    const allowed = user.role === 'ADMIN' || !['/knowledge', '/models'].includes(destination);
    return <Navigate to={allowed ? destination : '/'} replace />;
  }

  const errors = form.formState.errors;
  return (
    <div className="login-page public-page" data-public-mode={themeCatalog[resolvedTheme].mode}>
      <Surface className="login-panel">
        <Link className="login-home-link" to="/" aria-label="KnowledgeBridge home">
          <Brand className="login-brand" />
        </Link>
        <h1>Welcome to KnowledgeBridge</h1>
        <p className="muted">Sign in securely. Find the company knowledge you can access.</p>
        {security ? (
          <ModernSignIn service={security} />
        ) : (
          <form
            onSubmit={form.handleSubmit((input) => signIn(input))}
            noValidate
            className="login-form"
          >
            <fieldset disabled={signingIn} className="form-fields">
              <div className="form-field">
                <label htmlFor="login-email">Email</label>
                <input
                  {...form.register('email', { onChange: resetLoginError })}
                  id="login-email"
                  type="email"
                  autoComplete="username"
                  autoCapitalize="none"
                  spellCheck={false}
                  aria-invalid={Boolean(errors.email)}
                  aria-describedby={errors.email ? 'email-error' : undefined}
                />
                {errors.email && (
                  <p id="email-error" className="field-error">
                    {errors.email.message}
                  </p>
                )}
              </div>
              <div className="form-field">
                <label htmlFor="login-password">Password</label>
                <PasswordInput
                  {...form.register('password', { onChange: resetLoginError })}
                  id="login-password"
                  autoComplete="current-password"
                  aria-invalid={Boolean(errors.password)}
                  aria-describedby={errors.password ? 'password-error' : undefined}
                />
                {errors.password && (
                  <p id="password-error" className="field-error">
                    {errors.password.message}
                  </p>
                )}
              </div>
            </fieldset>
            {loginError && <ErrorNotice message={loginError.message} />}
            <Button type="submit" busy={signingIn}>
              {signingIn ? 'Signing in…' : 'Sign in'} <ArrowRight aria-hidden="true" />
            </Button>
            <span className="sr-only" role="status">
              {signingIn ? 'Signing in' : ''}
            </span>
          </form>
        )}
        {!security && (
          <>
            <div className="security-actions">
              <Button variant="secondary" disabled>
                Email code
              </Button>
            </div>
            <p className="login-security-note muted">
              Email codes, authenticator apps, passkeys and SMS need the full server. They are off
              in this demo.
            </p>
          </>
        )}
        {mode === 'demo' && !security && (
          <section className="quick-accounts" aria-label="Quick sign-in accounts">
            <p className="muted">Choose an account</p>
            <div className="account-choice-buttons">
              {demoAccounts.map((account) => (
                <Button
                  key={account.email}
                  variant="secondary"
                  disabled={signingIn}
                  onClick={() => {
                    resetLoginError();
                    form.reset({ email: account.email, password: demoPassword });
                  }}
                >
                  {account.label}
                </Button>
              ))}
            </div>
            <p className="account-credentials">
              user@knowledgebridge.example / admin@knowledgebridge.example
              <br />
              Password: {demoPassword}
            </p>
            <p className="account-credentials">Refreshing ends the in-memory session.</p>
          </section>
        )}
      </Surface>
    </div>
  );
}
