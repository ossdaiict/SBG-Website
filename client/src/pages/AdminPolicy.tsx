import { Clock, FileText, RotateCcw, Save, ShieldCheck } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { Button } from '../components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../components/ui/card';
import { Input } from '../components/ui/input';
import { Label } from '../components/ui/label';
import { Skeleton } from '../components/ui/skeleton';
import { TimePicker } from '../components/ui/time-picker';
import { apiRequest } from '../lib/api';
import { toastError, toastSuccess } from '../lib/toast';

type PolicyFormState = {
  policy_co_curricular_advance_days: string;
  policy_open_all_advance_days: string;
  policy_closed_club_advance_days: string;
  policy_meet_advance_days: string;
  policy_restricted_start_time: string;
  policy_restricted_end_time: string;
  policy_weekend_start_time: string;
  policy_weekend_end_time: string;
  policy_co_curricular_limit: string;
  policy_report_deadline_days: string;
  policy_report_reminder_days: string;
};

const DEFAULT_POLICY: PolicyFormState = {
  policy_co_curricular_advance_days: '14',
  policy_open_all_advance_days: '20',
  policy_closed_club_advance_days: '1',
  policy_meet_advance_days: '0',
  policy_restricted_start_time: '08:00',
  policy_restricted_end_time: '19:00',
  policy_weekend_start_time: '00:00',
  policy_weekend_end_time: '20:00',
  policy_co_curricular_limit: '4',
  policy_report_deadline_days: '7',
  policy_report_reminder_days: '3,7,10',
};

const AdminPolicy: React.FC = () => {
  const [form, setForm] = useState<PolicyFormState>(DEFAULT_POLICY);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let active = true;
    const loadSettings = async () => {
      try {
        const data = await apiRequest<Record<string, string>>('/api/settings', { cache: 'no-store' });
        if (!active) return;
        setForm({
          policy_co_curricular_advance_days:
            data.policy_co_curricular_advance_days ?? DEFAULT_POLICY.policy_co_curricular_advance_days,
          policy_open_all_advance_days:
            data.policy_open_all_advance_days ?? DEFAULT_POLICY.policy_open_all_advance_days,
          policy_closed_club_advance_days:
            data.policy_closed_club_advance_days ?? DEFAULT_POLICY.policy_closed_club_advance_days,
          policy_meet_advance_days:
            data.policy_meet_advance_days ?? DEFAULT_POLICY.policy_meet_advance_days,
          policy_restricted_start_time:
            data.policy_restricted_start_time ?? DEFAULT_POLICY.policy_restricted_start_time,
          policy_restricted_end_time:
            data.policy_restricted_end_time ?? DEFAULT_POLICY.policy_restricted_end_time,
          policy_weekend_start_time:
            data.policy_weekend_start_time ?? DEFAULT_POLICY.policy_weekend_start_time,
          policy_weekend_end_time:
            data.policy_weekend_end_time ?? DEFAULT_POLICY.policy_weekend_end_time,
          policy_co_curricular_limit:
            data.policy_co_curricular_limit ?? DEFAULT_POLICY.policy_co_curricular_limit,
          policy_report_deadline_days:
            data.policy_report_deadline_days ?? DEFAULT_POLICY.policy_report_deadline_days,
          policy_report_reminder_days:
            data.policy_report_reminder_days ?? DEFAULT_POLICY.policy_report_reminder_days,
        });
      } catch (err) {
        toastError(err, 'Failed to load policy settings');
      } finally {
        if (active) setLoading(false);
      }
    };
    void loadSettings();
    return () => {
      active = false;
    };
  }, []);

  const updateField = (key: keyof PolicyFormState, value: string) => {
    setForm((prev) => ({ ...prev, [key]: value }));
  };

  const isValidHHMM = (value: string) => /^([01]?\d|2[0-3]):([0-5]\d)$/.test(value.trim());

  const weekdayRangeInvalid =
    isValidHHMM(form.policy_restricted_start_time) &&
    isValidHHMM(form.policy_restricted_end_time) &&
    form.policy_restricted_start_time > form.policy_restricted_end_time;

  const weekendRangeInvalid =
    isValidHHMM(form.policy_weekend_start_time) &&
    isValidHHMM(form.policy_weekend_end_time) &&
    form.policy_weekend_start_time > form.policy_weekend_end_time;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!isValidHHMM(form.policy_restricted_start_time) || !isValidHHMM(form.policy_restricted_end_time)) {
      toastError('Please enter valid weekday start and end times');
      return;
    }
    if (form.policy_restricted_start_time > form.policy_restricted_end_time) {
      toastError('Weekday start time cannot be after weekday end time');
      return;
    }

    if (!isValidHHMM(form.policy_weekend_start_time) || !isValidHHMM(form.policy_weekend_end_time)) {
      toastError('Please enter valid weekend start and end times');
      return;
    }
    if (form.policy_weekend_start_time > form.policy_weekend_end_time) {
      toastError('Weekend start time cannot be after weekend end time');
      return;
    }

    const reminderParts = form.policy_report_reminder_days
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (
      reminderParts.length === 0 ||
      reminderParts.some((p) => !/^\d+$/.test(p))
    ) {
      toastError('Reminder days must be comma-separated non-negative integers (e.g. 3,7,10)');
      return;
    }

    setSaving(true);
    try {
      await apiRequest('/api/settings', {
        method: 'POST',
        auth: true,
        body: {
          ...form,
          policy_report_reminder_days: reminderParts.join(','),
        },
      });
      toastSuccess('Policy settings updated successfully');
    } catch (err) {
      toastError(err, 'Failed to save policy settings');
    } finally {
      setSaving(false);
    }
  };

  const handleResetDefaults = () => {
    setForm(DEFAULT_POLICY);
  };

  if (loading) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-10 w-64" />
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <Skeleton className="h-72 rounded-2xl" />
          <Skeleton className="h-72 rounded-2xl" />
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={handleSave} className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tighter text-textPrimary leading-tight">
            Policy &amp; Deadlines
          </h1>
          <p className="text-textSecondary mt-1 text-sm font-medium">
            Configure slot booking advance windows, restricted hours, semester limits, and event report deadlines.
          </p>
        </div>
        <div className="grid grid-cols-2 sm:flex sm:items-center gap-2 shrink-0">
          <Button
            type="button"
            variant="outline"
            onClick={handleResetDefaults}
            disabled={saving}
            className="gap-2 h-10 w-full sm:w-[155px] justify-center whitespace-nowrap"
          >
            <RotateCcw size={15} /> Reset Defaults
          </Button>
          <Button
            type="submit"
            disabled={saving}
            className="gap-2 h-10 w-full sm:w-[155px] justify-center whitespace-nowrap"
          >
            <Save size={15} /> {saving ? 'Saving...' : 'Save Policy'}
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Advance Booking Windows */}
        <Card className="border-borderSoft rounded-2xl shadow-sm">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-lg">
              <Clock size={18} className="text-brand" />
              Advance Booking Windows (Days)
            </CardTitle>
            <CardDescription>
              Minimum number of days before an event that clubs must submit booking requests without getting flagged.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <Label htmlFor="co-curricular-days">Co-Curricular Events</Label>
              <Input
                id="co-curricular-days"
                type="number"
                min={0}
                value={form.policy_co_curricular_advance_days}
                onChange={(e) => updateField('policy_co_curricular_advance_days', e.target.value)}
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="open-all-days">Open-for-All Events</Label>
              <Input
                id="open-all-days"
                type="number"
                min={0}
                value={form.policy_open_all_advance_days}
                onChange={(e) => updateField('policy_open_all_advance_days', e.target.value)}
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="closed-club-days">Closed Club Events</Label>
              <Input
                id="closed-club-days"
                type="number"
                min={0}
                value={form.policy_closed_club_advance_days}
                onChange={(e) => updateField('policy_closed_club_advance_days', e.target.value)}
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="meet-days">Internal Meetings</Label>
              <Input
                id="meet-days"
                type="number"
                min={0}
                value={form.policy_meet_advance_days}
                onChange={(e) => updateField('policy_meet_advance_days', e.target.value)}
                required
              />
            </div>
          </CardContent>
        </Card>

        {/* Restricted Hours & Semester Limits */}
        <Card className="border-borderSoft rounded-2xl shadow-sm">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-lg">
              <ShieldCheck size={18} className="text-brand" />
              Restricted Hours &amp; Semester Limits
            </CardTitle>
            <CardDescription>
              Weekday (Mon–Fri IST) and weekend (Sat–Sun IST) restricted hours that flag bookings (set start = end for no restriction), plus semester cap.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label>Weekday Start (Mon–Fri IST)</Label>
                <TimePicker
                  id="restricted-start"
                  value={form.policy_restricted_start_time}
                  onChange={(v) => updateField('policy_restricted_start_time', v)}
                  className="h-10 rounded-md"
                />
              </div>
              <div className="space-y-1.5">
                <Label>Weekday End (Mon–Fri IST)</Label>
                <TimePicker
                  id="restricted-end"
                  value={form.policy_restricted_end_time}
                  onChange={(v) => updateField('policy_restricted_end_time', v)}
                  className="h-10 rounded-md"
                />
              </div>
            </div>
            {weekdayRangeInvalid && (
              <p className="text-xs text-error font-medium">
                Weekday start time cannot be after weekday end time.
              </p>
            )}
            {!weekdayRangeInvalid &&
              form.policy_restricted_start_time === form.policy_restricted_end_time && (
                <p className="text-xs text-textMuted">
                  Weekday start and end are equal — no restricted weekday hours.
                </p>
              )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label>Weekend Start (Sat–Sun IST)</Label>
                <TimePicker
                  id="weekend-start"
                  value={form.policy_weekend_start_time}
                  onChange={(v) => updateField('policy_weekend_start_time', v)}
                  className="h-10 rounded-md"
                />
              </div>
              <div className="space-y-1.5">
                <Label>Weekend End (Sat–Sun IST)</Label>
                <TimePicker
                  id="weekend-end"
                  value={form.policy_weekend_end_time}
                  onChange={(v) => updateField('policy_weekend_end_time', v)}
                  className="h-10 rounded-md"
                />
              </div>
            </div>
            {weekendRangeInvalid && (
              <p className="text-xs text-error font-medium">
                Weekend start time cannot be after weekend end time.
              </p>
            )}
            {!weekendRangeInvalid &&
              form.policy_weekend_start_time === form.policy_weekend_end_time && (
                <p className="text-xs text-textMuted">
                  Weekend start and end are equal — no restricted weekend hours.
                </p>
              )}
            <div className="space-y-1.5">
              <Label htmlFor="co-curricular-limit">Max Co-Curricular Events per Semester</Label>
              <Input
                id="co-curricular-limit"
                type="number"
                min={1}
                value={form.policy_co_curricular_limit}
                onChange={(e) => updateField('policy_co_curricular_limit', e.target.value)}
                required
              />
            </div>
          </CardContent>
        </Card>

        {/* Event Report Deadlines & Reminders */}
        <Card className="border-borderSoft rounded-2xl shadow-sm lg:col-span-2">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-lg">
              <FileText size={18} className="text-brand" />
              Event Report Deadlines &amp; Automated Reminders
            </CardTitle>
            <CardDescription>
              Controls when overdue booking locks activate and on which days after event completion automated emails are sent.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <Label htmlFor="report-deadline-days">Report Submission Deadline (Days after event)</Label>
              <Input
                id="report-deadline-days"
                type="number"
                min={1}
                value={form.policy_report_deadline_days}
                onChange={(e) => updateField('policy_report_deadline_days', e.target.value)}
                required
              />
              <p className="text-xs text-textMuted">
                Clubs with unsubmitted reports past this deadline (or past month-end) are blocked from new bookings.
              </p>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="report-reminder-days">Automated Reminder Schedule (Days after event)</Label>
              <Input
                id="report-reminder-days"
                type="text"
                value={form.policy_report_reminder_days}
                onChange={(e) => updateField('policy_report_reminder_days', e.target.value)}
                placeholder="3,7,10"
                required
              />
              <p className="text-xs text-textMuted">
                Comma-separated days (e.g. <code>3,7,10</code>). Days greater than the deadline send Overdue notices.
              </p>
            </div>
          </CardContent>
        </Card>
      </div>
    </form>
  );
};

export default AdminPolicy;
