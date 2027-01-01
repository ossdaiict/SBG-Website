import React, { useState } from 'react';
import { Eye, EyeOff, Loader2, UserPlus } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { getErrorMessage } from '../lib/errors';
import { toastSuccess } from '../lib/toast';
import { User } from '../types';
import { Button } from './ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from './ui/dialog';
import { Input } from './ui/input';
import { Label } from './ui/label';

interface AddAccountDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess: (user: User) => void;
}

export const AddAccountDialog: React.FC<AddAccountDialogProps> = ({
  open,
  onOpenChange,
  onSuccess,
}) => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [isLoading, setIsLoading] = useState(false);

  const resetForm = () => {
    setEmail('');
    setPassword('');
    setShowPassword(false);
    setError('');
  };

  const handleClose = (nextOpen: boolean) => {
    if (!nextOpen) resetForm();
    onOpenChange(nextOpen);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (!email.trim() || !password) {
      setError('Please enter both email and password.');
      return;
    }

    setIsLoading(true);
    try {
      const loginRes = await apiRequest<{ message: string; user?: User }>('/api/auth/login', {
        method: 'POST',
        body: { email: email.trim(), password },
      });

      const profile = loginRes.user || (await apiRequest<User>('/api/auth/profile'));
      if (!profile) {
        setError('Signed in, but failed to load account profile.');
        return;
      }

      toastSuccess(`Signed in as ${profile.name}`);
      resetForm();
      onOpenChange(false);
      onSuccess(profile);
    } catch (err) {
      setError(getErrorMessage(err, 'Invalid email or password.'));
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent className="sm:max-w-[420px] rounded-2xl border-borderSoft bg-card">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-textPrimary">
            <UserPlus className="h-5 w-5 text-brand" />
            Add Another Account
          </DialogTitle>
          <DialogDescription className="text-textMuted">
            Sign in to another club or admin account to switch between them without losing your current session.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4 mt-2">
          {error && (
            <div className="rounded-lg border border-error/30 bg-error/10 px-3 py-2 text-xs font-medium text-error">
              {error}
            </div>
          )}

          <div className="space-y-2">
            <Label htmlFor="add-account-email" className="text-xs font-semibold text-textSecondary">
              Email
            </Label>
            <Input
              id="add-account-email"
              type="email"
              placeholder="club@dau.ac.in"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              autoComplete="username"
              disabled={isLoading}
              className="h-10 rounded-xl border-borderSoft"
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="add-account-password" className="text-xs font-semibold text-textSecondary">
              Password
            </Label>
            <div className="relative">
              <Input
                id="add-account-password"
                type={showPassword ? 'text' : 'password'}
                placeholder="Enter password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="current-password"
                disabled={isLoading}
                className="h-10 rounded-xl border-borderSoft pr-10"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-textMuted hover:text-textPrimary"
                aria-label={showPassword ? 'Hide password' : 'Show password'}
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          <DialogFooter className="pt-2">
            <Button
              type="button"
              variant="ghost"
              onClick={() => handleClose(false)}
              disabled={isLoading}
              className="rounded-xl"
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={isLoading}
              className="rounded-xl bg-brand text-white hover:bg-brand/90"
            >
              {isLoading ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Signing in...
                </>
              ) : (
                'Sign In & Switch'
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};
