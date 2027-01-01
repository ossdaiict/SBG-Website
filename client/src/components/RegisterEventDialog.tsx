import { format, parseISO } from 'date-fns';
import { AlertTriangle, Info } from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import { apiRequest } from '../lib/api';
import { toastError, toastSuccess } from '../lib/toast';
import { cn, toLocalISOString } from '../lib/utils';
import { AppEvent, User } from '../types';
import { Button } from './ui/button';
import { DatePicker } from './ui/date-picker';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from './ui/dialog';
import { Input } from './ui/input';
import { Label } from './ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './ui/select';
import { Switch } from './ui/switch';
import { TimePicker } from './ui/time-picker';

interface RegisterEventDialogProps {
    isOpen: boolean;
    onOpenChange: (open: boolean) => void;
    currentUser?: User;
    onEventCreated: (event: AppEvent) => void;
}

const EMPTY_VENUE_REQUEST = { enabled: false, venueIds: [] as string[], expectedAttendees: '', permissionsLink: '' };

type EventTimes = { startDate: string; startTime: string; endDate: string; endTime: string };

/**
 * Slots to book for an event: the same hours on each day, or one continuous
 * slot when a multi-day event ends at an earlier hour than it starts.
 */
const getVenueSlots = ({ startDate, startTime, endDate, endTime }: EventTimes) => {
    if (!startDate || !startTime || !endDate || !endTime) return [];
    const toSlot = (from: string, to: string) => ({
        startTime: new Date(`${from}T${startTime}:00`).toISOString(),
        endTime: new Date(`${to}T${endTime}:00`).toISOString(),
    });
    if (endDate < startDate) return [];
    if (endTime <= startTime) return startDate === endDate ? [] : [toSlot(startDate, endDate)];

    const slots = [];
    for (const day = parseISO(startDate); day <= parseISO(endDate); day.setDate(day.getDate() + 1)) {
        const dayStr = format(day, 'yyyy-MM-dd');
        slots.push(toSlot(dayStr, dayStr));
    }
    return slots;
};

const RegisterEventDialog: React.FC<RegisterEventDialogProps> = ({
    isOpen,
    onOpenChange,
    currentUser,
    onEventCreated
}) => {
    const [newEvent, setNewEvent] = useState<{
        name: string;
        startDate: string;
        startTime: string;
        endDate: string;
        endTime: string;
        venue: string[];
        event_type: string
    }>({ name: '', startDate: '', startTime: '12:00', endDate: '', endTime: '13:00', venue: ['Online'], event_type: 'open_all' });

    // Venue booking requested along with the event; separate from newEvent.venue, which only describes the event
    const [venueRequest, setVenueRequest] = useState(EMPTY_VENUE_REQUEST);
    const [busyVenueIds, setBusyVenueIds] = useState<string[]>([]);
    const [isSavingEvent, setIsSavingEvent] = useState(false);
    const [eventWarnings, setEventWarnings] = useState({ timeline: '', limit: '' });
    const [venues, setVenues] = useState<{ id: string; name: string; is_active?: boolean }[]>([]);
    const [allClubs, setAllClubs] = useState<{ id: string; name: string }[]>([]);
    const [selectedClubId, setSelectedClubId] = useState<string | null>(null);
    const [policySettings, setPolicySettings] = useState<Record<string, string>>({});

    const todayStr = toLocalISOString(new Date());

    useEffect(() => {
        if (isOpen) {
            apiRequest<Record<string, string>>('/api/settings')
                .then(setPolicySettings)
                .catch(() => {});
        }

        if (isOpen && venues.length === 0) {
            apiRequest<{ id: string; name: string; is_active?: boolean }[]>('/api/venues')
                .then(setVenues)
                .catch(console.error);
        }

        if (isOpen && currentUser?.role === 'admin' && allClubs.length === 0) {
            apiRequest<any[]>('/api/clubs')
                .then((clubs) => {
                    setAllClubs(clubs);
                    const sbg = clubs.find((c) =>
                        c.name.toLowerCase().includes('sbg') ||
                        c.name.toLowerCase().includes('student body')
                    );
                    setSelectedClubId(sbg?.id || clubs[0]?.id || null);
                })
                .catch(console.error);
        }
    }, [isOpen, venues.length, currentUser?.role, allClubs.length]);

    // Reset form when opened
    useEffect(() => {
        if (isOpen) {
            setNewEvent({ name: '', startDate: '', startTime: '12:00', endDate: '', endTime: '13:00', venue: ['Online'], event_type: 'open_all' });
            setEventWarnings({ timeline: '', limit: '' });
            setVenueRequest(EMPTY_VENUE_REQUEST);
        }
    }, [isOpen]);

    const { startDate, startTime, endDate, endTime } = newEvent;
    const venueSlots = useMemo(
        () => getVenueSlots({ startDate, startTime, endDate, endTime }),
        [startDate, startTime, endDate, endTime]
    );

    // Find venues already taken during any of the requested slots
    useEffect(() => {
        setBusyVenueIds([]);
        if (!isOpen || !venueRequest.enabled || venueSlots.length === 0) return;

        let cancelled = false;
        Promise.all(venueSlots.map(slot =>
            apiRequest<string[]>(`/api/busy-venues?${new URLSearchParams(slot).toString()}`, { auth: true })
        ))
            .then(results => { if (!cancelled) setBusyVenueIds([...new Set(results.flat())]); })
            .catch(console.error); // the server re-checks conflicts on submit
        return () => { cancelled = true; };
    }, [isOpen, venueRequest.enabled, venueSlots]);

    const bookableVenues = venues.filter(v => v.is_active !== false);
    const hasBusyVenueSelected = venueRequest.enabled && venueRequest.venueIds.some(id => busyVenueIds.includes(id));

    const toNonNegativeInt = (val: string | undefined, fallback: number) => {
        const parsed = Number.parseInt(val ?? '', 10);
        return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
    };
    const coCurrDays = toNonNegativeInt(policySettings.policy_co_curricular_advance_days, 14);
    const openAllDays = toNonNegativeInt(policySettings.policy_open_all_advance_days, 20);
    const closedClubDays = toNonNegativeInt(policySettings.policy_closed_club_advance_days, 1);
    const coCurrLimit = Math.max(1, toNonNegativeInt(policySettings.policy_co_curricular_limit, 4));

    useEffect(() => {
        let timelineMsg = '';
        if (newEvent.startDate) {
            const eventDate = new Date(newEvent.startDate);
            const diffDays = Math.ceil((eventDate.getTime() - Date.now()) / (1000 * 60 * 60 * 24));

            if (newEvent.event_type === 'co_curricular' && coCurrDays > 0 && diffDays < coCurrDays) {
                timelineMsg = `Co-curricular events require ${coCurrDays} days advance notice. This event will require Admin approval.`;
            } else if (newEvent.event_type === 'open_all' && openAllDays > 0 && diffDays < openAllDays) {
                timelineMsg = `Open-for-All events require ${openAllDays} days advance notice. This event will require Admin approval.`;
            } else if (newEvent.event_type === 'closed_club' && closedClubDays > 0 && diffDays < closedClubDays) {
                timelineMsg = `Closed Club events require ${closedClubDays} days advance notice. This event will require Admin approval.`;
            }

            if (timelineMsg && currentUser?.role === 'admin') {
                timelineMsg += ' (Admin Bypass Active)';
            }
        }

        setEventWarnings(prev => ({ ...prev, timeline: timelineMsg }));

        if (newEvent.event_type === 'co_curricular' && currentUser?.role !== 'admin') {
            apiRequest<{ count: number; limit: number }>(`/api/bookings/co-curricular-count`, { auth: true })
                .then(({ count, limit }) => {
                    if (count >= limit) {
                        setEventWarnings(prev => ({ ...prev, limit: `You have reached the limit of ${limit} co-curricular events this semester.` }));
                    } else if (count === limit - 1) {
                        setEventWarnings(prev => ({ ...prev, limit: `Warning: This will be your last co-curricular event this semester (${count}/${limit} used).` }));
                    } else {
                        setEventWarnings(prev => ({ ...prev, limit: '' }));
                    }
                })
                .catch(() => setEventWarnings(prev => ({ ...prev, limit: '' })));
        } else {
            setEventWarnings(prev => ({ ...prev, limit: '' }));
        }
    }, [newEvent.startDate, newEvent.event_type, currentUser, coCurrDays, openAllDays, closedClubDays]);

    const handleCreateEvent = async () => {
        setIsSavingEvent(true);
        try {
            const startDateTime = new Date(`${newEvent.startDate}T${newEvent.startTime || '00:00'}:00`);
            const endDateTime = new Date(`${newEvent.endDate}T${newEvent.endTime || '23:59'}:00`);

            const createdEvent = await apiRequest<AppEvent>('/api/events', {
                method: 'POST',
                auth: true,
                body: {
                    name: newEvent.name,
                    date: startDateTime.toISOString(),
                    end_date: endDateTime.toISOString(),
                    venue: newEvent.venue.join(', '),
                    event_type: newEvent.event_type,
                    ...(currentUser?.role === 'admin' && selectedClubId ? { club_id: selectedClubId } : {}),
                    ...(venueRequest.enabled ? {
                        venueRequest: {
                            venueIds: venueRequest.venueIds,
                            timeSlots: venueSlots,
                            expectedAttendees: parseInt(venueRequest.expectedAttendees, 10) || 0,
                            permissionsLink: venueRequest.permissionsLink.trim(),
                        }
                    } : {})
                }
            });
            toastSuccess(
                createdEvent.status === 'pending'
                    ? `Event${venueRequest.enabled ? ' and venue request' : ''} submitted — awaiting admin approval`
                    : venueRequest.enabled
                        ? 'Event registered — venue request awaiting admin approval'
                        : 'Event registered successfully'
            );
            onEventCreated(createdEvent);
            onOpenChange(false);
        } catch (err) {
            toastError(err, 'Failed to register event');
        } finally {
            setIsSavingEvent(false);
        }
    };

    return (
        <Dialog open={isOpen} onOpenChange={onOpenChange}>
            <DialogContent className="sm:max-w-md bg-card border border-borderSoft text-textPrimary overflow-y-auto sm:rounded-2xl sm:max-h-[85dvh]">
                <DialogHeader>
                    <DialogTitle>Register a New Event</DialogTitle>
                    <DialogDescription className="text-textMuted">
                        Create an event, and optionally request its venue in the same application.
                    </DialogDescription>
                </DialogHeader>

                <div className="bg-brand/5 border border-brand/20 p-3 rounded-xl mt-2 text-sm text-brand font-medium">
                    <h4 className="font-bold flex items-center gap-1.5 mb-1"><Info size={16} /> Event Registration Rules</h4>
                    <ul className="list-disc pl-5 space-y-0.5 text-textSecondary text-xs">
                        <li><strong className="text-textPrimary">Open for All:</strong> {openAllDays > 0 ? `${openAllDays} days advance notice.` : 'No advance notice requirement.'}</li>
                        <li><strong className="text-textPrimary">Co-Curricular:</strong> {coCurrDays > 0 ? `${coCurrDays} days advance notice.` : 'No advance notice requirement.'} (Max {coCurrLimit} per semester)</li>
                        <li><strong className="text-textPrimary">Closed Club:</strong> {closedClubDays > 0 ? `${closedClubDays} days advance notice.` : 'Can be booked anytime.'}</li>
                    </ul>
                </div>

                <div className="grid gap-4 py-4">
                    {currentUser?.role === 'admin' && (
                        <div className="grid gap-2">
                            <Label className="text-textSecondary">Organizing Club</Label>
                            <Select value={selectedClubId || ''} onValueChange={setSelectedClubId}>
                                <SelectTrigger className="border-borderSoft text-textPrimary">
                                    <SelectValue placeholder="Select club..." />
                                </SelectTrigger>
                                <SelectContent>
                                    {allClubs.map(c => (
                                        <SelectItem key={c.id} value={c.id}>
                                            {c.name}
                                        </SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                        </div>
                    )}

                    <div className="grid gap-2">
                        <Label htmlFor="event-name-dialog" className="text-textSecondary">Event Name *</Label>
                        <Input
                            id="event-name-dialog"
                            value={newEvent.name}
                            onChange={e => setNewEvent({ ...newEvent, name: e.target.value })}
                            placeholder="e.g. Annual Tech Fest"
                            className="rounded-xl border-borderSoft text-textPrimary"
                        />
                    </div>
                    <div className="grid gap-2">
                        <Label className="text-textSecondary">Event Type *</Label>
                        <Select value={newEvent.event_type} onValueChange={val => setNewEvent({ ...newEvent, event_type: val })}>
                            <SelectTrigger className="rounded-xl border-borderSoft text-textPrimary">
                                <SelectValue placeholder="Select event type" />
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem value="open_all">Open for All</SelectItem>
                                <SelectItem value="co_curricular">Co-Curricular Activity</SelectItem>
                                <SelectItem value="closed_club">Closed Club Event</SelectItem>
                            </SelectContent>
                        </Select>
                    </div>
                    <div className="grid grid-cols-2 gap-3 sm:gap-4">
                        <div className="grid gap-2">
                            <Label className="text-textSecondary">Start Date *</Label>
                            <DatePicker
                                date={newEvent.startDate ? parseISO(newEvent.startDate) : undefined}
                                setDate={d => {
                                    const newStartDate = d ? format(d, 'yyyy-MM-dd') : '';
                                    let newEndDate = newEvent.endDate;
                                    if (newStartDate && (!newEndDate || new Date(newEndDate) < new Date(newStartDate))) {
                                        newEndDate = newStartDate;
                                    }
                                    setNewEvent({ ...newEvent, startDate: newStartDate, endDate: newEndDate });
                                }}
                                minDate={new Date(todayStr)}
                                className="h-10 rounded-xl"
                            />
                        </div>
                        <div className="grid gap-2">
                            <Label className="text-textSecondary">Start Time *</Label>
                            <TimePicker
                                value={newEvent.startTime}
                                onChange={v => setNewEvent({ ...newEvent, startTime: v })}
                                className="h-10 rounded-xl"
                                hideIcon={true}
                            />
                        </div>
                    </div>
                    <div className="grid grid-cols-2 gap-3 sm:gap-4">
                        <div className="grid gap-2">
                            <Label className="text-textSecondary">End Date *</Label>
                            <DatePicker
                                date={newEvent.endDate ? parseISO(newEvent.endDate) : undefined}
                                setDate={d => setNewEvent({ ...newEvent, endDate: d ? format(d, 'yyyy-MM-dd') : '' })}
                                minDate={newEvent.startDate ? parseISO(newEvent.startDate) : new Date(todayStr)}
                                className="h-10 rounded-xl"
                            />
                        </div>
                        <div className="grid gap-2">
                            <Label className="text-textSecondary">End Time *</Label>
                            <TimePicker
                                value={newEvent.endTime}
                                onChange={v => setNewEvent({ ...newEvent, endTime: v })}
                                className="h-10 rounded-xl"
                                hideIcon={true}
                            />
                        </div>
                    </div>
                    <div className="grid gap-2">
                        <Label className="text-textSecondary">Event Venue * (Shown on the calendar, does not book it)</Label>
                        <div className="flex flex-wrap gap-2 max-h-32 overflow-y-auto p-2 border border-borderSoft rounded-xl bg-white/90 dark:bg-white/5 backdrop-blur-sm">
                            {[{ id: 'online', name: 'Online' }, ...venues].map(v => {
                                const isSelected = newEvent.venue.includes(v.name);
                                return (
                                    <button
                                        key={v.id}
                                        type="button"
                                        onClick={() => {
                                            if (v.name === 'Online') {
                                                setNewEvent({ ...newEvent, venue: ['Online'] });
                                            } else {
                                                if (isSelected) {
                                                    const newVenues = newEvent.venue.filter(n => n !== v.name);
                                                    setNewEvent({ ...newEvent, venue: newVenues.length === 0 ? ['Online'] : newVenues });
                                                } else {
                                                    setNewEvent({ ...newEvent, venue: [...newEvent.venue.filter(n => n !== 'Online'), v.name] });
                                                }
                                            }
                                        }}
                                        className={`px-3 py-1 text-sm cursor-pointer rounded-full border transition-colors ${isSelected ? 'bg-brand text-white border-brand' : 'bg-transparent text-textSecondary border-borderSoft hover:border-brand/50'
                                            }`}
                                    >
                                        {v.name}
                                    </button>
                                );
                            })}
                        </div>
                    </div>
                    <div className="grid gap-3 p-3 border border-borderSoft rounded-xl">
                        <div className="flex items-center justify-between gap-3">
                            <div>
                                <Label htmlFor="request-venue" className="text-textPrimary font-semibold">Request venue booking</Label>
                                <p className="text-xs text-textMuted mt-1">Confirmed by an admin once the event is approved.</p>
                            </div>
                            <Switch
                                id="request-venue"
                                checked={venueRequest.enabled}
                                onCheckedChange={enabled => setVenueRequest(prev => ({
                                    ...prev,
                                    enabled,
                                    // Start from the event's venues; the two can differ from here on
                                    venueIds: enabled ? bookableVenues.filter(v => newEvent.venue.includes(v.name)).map(v => v.id) : []
                                }))}
                            />
                        </div>
                        {venueRequest.enabled && (
                            <>
                                <div className="grid gap-2">
                                    <Label className="text-textSecondary">Venues to book *</Label>
                                    <div className="flex flex-wrap gap-2 max-h-32 overflow-y-auto p-2 border border-borderSoft rounded-xl bg-white/90 dark:bg-white/5">
                                        {bookableVenues.map(v => {
                                            const isSelected = venueRequest.venueIds.includes(v.id);
                                            const isBusy = busyVenueIds.includes(v.id);
                                            return (
                                                <button
                                                    key={v.id}
                                                    type="button"
                                                    aria-pressed={isSelected}
                                                    disabled={isBusy && !isSelected}
                                                    title={isBusy ? 'Already booked at this time' : undefined}
                                                    onClick={() => setVenueRequest(prev => ({
                                                        ...prev,
                                                        venueIds: isSelected ? prev.venueIds.filter(id => id !== v.id) : [...prev.venueIds, v.id]
                                                    }))}
                                                    className={cn(
                                                        'px-3 py-1 text-sm cursor-pointer rounded-full border transition-colors disabled:cursor-not-allowed disabled:opacity-50',
                                                        isSelected
                                                            ? isBusy ? 'bg-error text-white border-error' : 'bg-brand text-white border-brand'
                                                            : 'bg-transparent text-textSecondary border-borderSoft hover:border-brand/50',
                                                        isBusy && 'line-through'
                                                    )}
                                                >
                                                    {v.name}
                                                </button>
                                            );
                                        })}
                                    </div>
                                    {hasBusyVenueSelected && (
                                        <p className="text-xs font-semibold text-error">A selected venue is already booked at this time. Remove it or change the event timings.</p>
                                    )}
                                    {venueSlots.length > 1 && (
                                        <p className="text-xs text-textMuted">Booked for the same hours on each of the {venueSlots.length} days.</p>
                                    )}
                                </div>
                                <div className="grid gap-2">
                                    <Label htmlFor="venue-attendees" className="text-textSecondary">Expected Attendees</Label>
                                    <Input
                                        id="venue-attendees"
                                        type="number"
                                        min={0}
                                        value={venueRequest.expectedAttendees}
                                        onChange={e => setVenueRequest(prev => ({ ...prev, expectedAttendees: e.target.value }))}
                                        className="rounded-xl border-borderSoft text-textPrimary"
                                    />
                                </div>
                                <div className="grid gap-2">
                                    <Label htmlFor="venue-permissions" className="text-textSecondary">Permissions Link</Label>
                                    <Input
                                        id="venue-permissions"
                                        value={venueRequest.permissionsLink}
                                        onChange={e => setVenueRequest(prev => ({ ...prev, permissionsLink: e.target.value }))}
                                        placeholder="https://drive.google.com/..."
                                        className="rounded-xl border-borderSoft text-textPrimary"
                                    />
                                </div>
                            </>
                        )}
                    </div>
                    {eventWarnings.limit && (
                        <div className="p-3 rounded-lg border text-sm font-semibold flex items-start gap-2 bg-error/10 text-error border-error/20">
                            <AlertTriangle size={16} className="shrink-0 mt-0.5" />
                            <span>{eventWarnings.limit}</span>
                        </div>
                    )}
                    {eventWarnings.timeline && (
                        <div className={cn(
                            "p-3 rounded-lg border text-sm font-semibold flex items-start gap-2",
                            currentUser?.role === 'admin'
                                ? "bg-warning/10 text-warning border-warning/20"
                                : "bg-error/10 text-error border-error/20"
                        )}>
                            <AlertTriangle size={16} className="shrink-0 mt-0.5" />
                            <span>{eventWarnings.timeline}</span>
                        </div>
                    )}
                </div>
                <DialogFooter className="gap-2 mt-4">
                    <Button type="button" variant="outline" onClick={() => onOpenChange(false)} className="rounded-xl border-borderSoft text-textSecondary hover:bg-hoverSoft w-full sm:w-auto">Cancel</Button>
                    <Button
                        type="button"
                        onClick={handleCreateEvent}
                        disabled={
                            isSavingEvent ||
                            !newEvent.name ||
                            !newEvent.startDate ||
                            !newEvent.startTime ||
                            !newEvent.endDate ||
                            !newEvent.endTime ||
                            (newEvent.startDate === newEvent.endDate && newEvent.endTime <= newEvent.startTime) ||
                            (!!eventWarnings.limit && !eventWarnings.limit.startsWith('Warning:')) ||
                            (currentUser?.role === 'admin' && !selectedClubId) ||
                            (venueRequest.enabled && (venueRequest.venueIds.length === 0 || venueSlots.length === 0 || hasBusyVenueSelected))
                        }
                        className="rounded-xl bg-brand hover:bg-brand/90 text-white font-semibold w-full sm:w-auto"
                    >
                        {isSavingEvent ? 'Registering...' : 'Register Event'}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
};

export default RegisterEventDialog;