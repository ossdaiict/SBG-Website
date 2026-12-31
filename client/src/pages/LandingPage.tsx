import { AnimatePresence, motion } from 'framer-motion';
import {
    Calendar as CalendarIcon,
    CalendarPlus,
    ChevronLeft,
    ChevronRight,
    Clock,
    Download,
    LayoutGrid,
    List,
    MapPin,
    Sparkles,
    Users,
    X
} from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { GdgFooterCredit } from '../components/GdgFooterCredit';
import { Button } from '../components/ui/button';
import { apiRequest, type ApiVenue } from '../lib/api';
import { getISTNow, getISTParts, formatISTDate, formatISTTime } from '../lib/utils';
import { getSocket, SOCKET_EVENTS } from '../lib/socket';

interface PublicEvent {
    id: string;
    ids: string[];
    eventName: string;
    clubName: string;
    venueName: string;
    startTime: Date;
    endTime: Date;
    eventType?: string;
    batchId?: string;
    status: string;
}

const EVENT_TYPE_COLORS: Record<string, { bg: string; text: string; border: string; dot: string }> = {
    co_curricular: { bg: 'bg-blue-500/15 dark:bg-blue-400/20', text: 'text-blue-700 dark:text-blue-300', border: 'border-blue-300/40 dark:border-blue-500/30', dot: 'bg-blue-500' },
    open_all: { bg: 'bg-emerald-500/15 dark:bg-emerald-400/20', text: 'text-emerald-700 dark:text-emerald-300', border: 'border-emerald-300/40 dark:border-emerald-500/30', dot: 'bg-emerald-500' },
    closed_club: { bg: 'bg-amber-500/15 dark:bg-amber-400/20', text: 'text-amber-700 dark:text-amber-300', border: 'border-amber-300/40 dark:border-amber-500/30', dot: 'bg-amber-500' },
};

const DEFAULT_COLOR = { bg: 'bg-brand/15 dark:bg-brand/20', text: 'text-brand', border: 'border-brand/30 dark:border-brand/40', dot: 'bg-brand' };

const MONTH_NAMES = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December',
];

const DAY_HEADERS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function formatTime(date: Date) {
    const t = formatISTTime(date, {
        hour: '2-digit', minute: '2-digit', hour12: true
    });
    return t.toUpperCase();
}

function formatEventType(t?: string) {
    if (!t) return '';
    return t.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
}

function formatDayLabel(date: Date) {
    return formatISTDate(date, {
        weekday: 'short', day: 'numeric', month: 'short'
    });
}

function isSameDay(a: Date, b: Date) {
    return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

/** Formats a date strictly in Asia/Kolkata (IST) compact string: YYYYMMDDTHHmmss */
function formatISTCompact(date: Date): string {
    const parts = new Intl.DateTimeFormat('en-US', {
        timeZone: 'Asia/Kolkata',
        year: 'numeric', month: '2-digit', day: '2-digit',
        hour: '2-digit', minute: '2-digit', second: '2-digit',
        hour12: false
    }).formatToParts(new Date(date));
    const get = (type: string) => parts.find(p => p.type === type)?.value || '';
    const pad = (v: string) => v.padStart(2, '0');
    const year = get('year');
    const month = pad(get('month'));
    const day = pad(get('day'));
    let hour = get('hour');
    if (hour === '24') hour = '00';
    hour = pad(hour);
    const minute = pad(get('minute'));
    const second = pad(get('second'));
    return `${year}${month}${day}T${hour}${minute}${second}`;
}

function handleAddToGoogleCalendar(event: PublicEvent) {
    const startIST = formatISTCompact(event.startTime);
    const endIST = formatISTCompact(event.endTime);
    const text = encodeURIComponent(event.eventName);
    const details = encodeURIComponent(
        `Organized by: ${event.clubName}\nVenue: ${event.venueName}${event.eventType ? `\nEvent Type: ${formatEventType(event.eventType)}` : ''}`
    );
    const location = encodeURIComponent(event.venueName);
    const url = `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${text}&dates=${startIST}/${endIST}&ctz=Asia/Kolkata&details=${details}&location=${location}`;
    window.open(url, '_blank', 'noopener,noreferrer');
}

function handleDownloadICS(event: PublicEvent) {
    const startIST = formatISTCompact(event.startTime);
    const endIST = formatISTCompact(event.endTime);
    const nowUTC = new Date().toISOString().replace(/[-:]/g, '').split('.')[0] + 'Z';
    const sanitizeIcsText = (str: string) => str.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\n/g, '\\n');

    const icsLines = [
        'BEGIN:VCALENDAR',
        'VERSION:2.0',
        'PRODID:-//SBG DAU//Event Portal//EN',
        'CALSCALE:GREGORIAN',
        'METHOD:PUBLISH',
        'BEGIN:VTIMEZONE',
        'TZID:Asia/Kolkata',
        'X-LIC-LOCATION:Asia/Kolkata',
        'BEGIN:STANDARD',
        'TZOFFSETFROM:+0530',
        'TZOFFSETTO:+0530',
        'TZNAME:IST',
        'DTSTART:19700101T000000',
        'END:STANDARD',
        'END:VTIMEZONE',
        'BEGIN:VEVENT',
        `UID:${event.id || Date.now()}-${event.startTime.getTime()}@sbg.daiict.ac.in`,
        `DTSTAMP:${nowUTC}`,
        `DTSTART;TZID=Asia/Kolkata:${startIST}`,
        `DTEND;TZID=Asia/Kolkata:${endIST}`,
        `SUMMARY:${sanitizeIcsText(event.eventName)}`,
        `DESCRIPTION:${sanitizeIcsText(`Organized by ${event.clubName} at ${event.venueName}${event.eventType ? ` (${formatEventType(event.eventType)})` : ''}`)}`,
        `LOCATION:${sanitizeIcsText(event.venueName)}`,
        'STATUS:CONFIRMED',
        'END:VEVENT',
        'END:VCALENDAR'
    ];

    const blob = new Blob([icsLines.join('\r\n')], { type: 'text/calendar;charset=utf-8' });
    const downloadUrl = window.URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = downloadUrl;
    link.setAttribute('download', `${event.eventName.trim().replace(/[^a-zA-Z0-9_-]/g, '_')}.ics`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    window.URL.revokeObjectURL(downloadUrl);
}

const LandingPage: React.FC = () => {
    const navigate = useNavigate();
    const [events, setEvents] = useState<PublicEvent[]>([]);
    const [publicMembers, setPublicMembers] = useState<any[]>([]);
    const [loading, setLoading] = useState(true);
    const [currentMonth, setCurrentMonth] = useState(() => {
        const now = getISTNow();
        return new Date(now.getFullYear(), now.getMonth(), 1);
    });
    const [venues, setVenues] = useState<ApiVenue[]>([]);
    const [selectedEvent, setSelectedEvent] = useState<PublicEvent | null>(null);
    const [selectedDayInfo, setSelectedDayInfo] = useState<{ date: Date; events: PublicEvent[] } | null>(null);
    const [viewMode, setViewMode] = useState<'grid' | 'agenda'>('grid');
    const [windowWidth, setWindowWidth] = useState(() => typeof window !== 'undefined' ? window.innerWidth : 1200);

    useEffect(() => {
        const onResize = () => setWindowWidth(window.innerWidth);
        window.addEventListener('resize', onResize);
        return () => window.removeEventListener('resize', onResize);
    }, []);

    const isMobile = windowWidth < 640;
    const isTablet = windowWidth >= 640 && windowWidth < 1024;
    const isLargeScreen = windowWidth >= 1536;

    const fetchEvents = useCallback(async () => {
        try {
            setLoading(true);
            const [eventsData, membersData] = await Promise.all([
                apiRequest<any[]>('/api/events/public'),
                apiRequest<any[]>('/api/club-members/public').catch(() => []),
            ]);
            setPublicMembers(membersData);

            const finalParsed: PublicEvent[] = eventsData.map(e => {
                return {
                    id: e.id,
                    ids: [e.id],
                    eventName: e.name,
                    clubName: e.clubs?.name || 'Unknown Club',
                    venueName: e.venue || 'No Venue Specified',
                    startTime: new Date(e.date),
                    endTime: new Date(e.end_date || e.date),
                    eventType: e.event_type,
                    status: 'approved',
                };
            });

            setEvents(finalParsed);
        } catch (err) {
            console.error('Failed to fetch public events:', err);
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        fetchEvents();
    }, [fetchEvents]);

    useEffect(() => {
        const socket = getSocket();
        if (!socket) return;

        const handleRefresh = () => { fetchEvents(); };

        socket.on(SOCKET_EVENTS.EVENTS_UPDATED, handleRefresh);
        socket.on(SOCKET_EVENTS.BOOKING_STATUS_CHANGED, handleRefresh);
        socket.on(SOCKET_EVENTS.BOOKING_NEW, handleRefresh);

        return () => {
            socket.off(SOCKET_EVENTS.EVENTS_UPDATED, handleRefresh);
            socket.off(SOCKET_EVENTS.BOOKING_STATUS_CHANGED, handleRefresh);
            socket.off(SOCKET_EVENTS.BOOKING_NEW, handleRefresh);
        };
    }, [fetchEvents]);

    const calendarDays = useMemo(() => {
        const year = currentMonth.getFullYear();
        const month = currentMonth.getMonth();
        const firstDay = new Date(year, month, 1);
        const lastDay = new Date(year, month + 1, 0);
        const startDow = firstDay.getDay();

        const days: (Date | null)[] = [];
        for (let i = 0; i < startDow; i++) days.push(null);
        for (let d = 1; d <= lastDay.getDate(); d++) {
            days.push(new Date(year, month, d));
        }
        while (days.length % 7 !== 0) days.push(null);
        return days;
    }, [currentMonth]);

    const calendarWeeks = useMemo(() => {
        const weeks = [];

        const sortedEvents = [...events].sort((a, b) => {
            const durA = a.endTime.getTime() - a.startTime.getTime();
            const durB = b.endTime.getTime() - b.startTime.getTime();
            if (durA !== durB) return durB - durA; // Longest first
            return a.startTime.getTime() - b.startTime.getTime();
        });

        for (let i = 0; i < calendarDays.length; i += 7) {
            const weekDays = calendarDays.slice(i, i + 7);
            const weekStart = weekDays.find(d => d !== null);
            const weekEnd = [...weekDays].reverse().find(d => d !== null);

            if (!weekStart || !weekEnd) {
                weeks.push({ days: weekDays, events: [], maxSlots: 0 });
                continue;
            }

            // Boundary dates for this week
            const ws = new Date(weekStart); ws.setHours(0, 0, 0, 0);
            const we = new Date(weekEnd); we.setHours(23, 59, 59, 999);

            // Filter events that touch this week
            const eventsThisWeek = sortedEvents.filter(event => {
                const es = new Date(event.startTime); es.setHours(0, 0, 0, 0);
                const ee = new Date(event.endTime); ee.setHours(23, 59, 59, 999);
                return (es <= we && ee >= ws);
            });

            // Assign slots
            const slots: PublicEvent[][] = [];
            const weekEventsRender = [];

            eventsThisWeek.forEach(event => {
                const es = new Date(event.startTime); es.setHours(0, 0, 0, 0);
                const ee = new Date(event.endTime); ee.setHours(23, 59, 59, 999);

                // Find start and end indices within THIS week
                let startCol = 0;
                let endCol = 6;
                weekDays.forEach((day, idx) => {
                    if (!day) return;
                    const d = new Date(day); d.setHours(12, 0, 0, 0);
                    if (isSameDay(d, event.startTime) || (idx === 0 && d > es)) {
                        startCol = idx;
                    }
                    if (isSameDay(d, event.endTime) || (idx === 6 && d < ee)) {
                        endCol = idx;
                    }
                });

                // Find free slot
                let slot = 0;
                while (true) {
                    if (!slots[slot]) slots[slot] = new Array(7).fill(null);
                    let free = true;
                    for (let c = startCol; c <= endCol; c++) {
                        if (slots[slot][c]) { free = false; break; }
                    }
                    if (free) break;
                    slot++;
                }

                // Fill slot and record render info
                for (let c = startCol; c <= endCol; c++) {
                    slots[slot][c] = event;
                }

                weekEventsRender.push({
                    event,
                    slot,
                    startCol: startCol + 1, // CSS grid is 1-indexed
                    span: endCol - startCol + 1,
                    isStart: isSameDay(event.startTime, weekDays[startCol] || new Date()),
                    isEnd: isSameDay(event.endTime, weekDays[endCol] || new Date())
                });
            });

            weeks.push({
                days: weekDays,
                events: weekEventsRender,
                maxSlots: slots.length
            });
        }

        return weeks;
    }, [calendarDays, events]);

    const currentMonthEventsCount = useMemo(() => {
        const year = currentMonth.getFullYear();
        const month = currentMonth.getMonth();
        const startOfMonth = new Date(year, month, 1, 0, 0, 0, 0);
        const endOfMonth = new Date(year, month + 1, 0, 23, 59, 59, 999);

        return events.filter(event => {
            const start = new Date(event.startTime);
            const end = new Date(event.endTime);
            return start <= endOfMonth && end >= startOfMonth;
        }).length;
    }, [events, currentMonth]);

    const currentMonthAgendaGroups = useMemo(() => {
        const year = currentMonth.getFullYear();
        const month = currentMonth.getMonth();
        const startOfMonth = new Date(year, month, 1, 0, 0, 0, 0);
        const endOfMonth = new Date(year, month + 1, 0, 23, 59, 59, 999);

        const monthEvents = events
            .filter(event => event.startTime <= endOfMonth && event.endTime >= startOfMonth)
            .sort((a, b) => a.startTime.getTime() - b.startTime.getTime());

        const nowIST = getISTNow();
        const tomorrowIST = new Date(nowIST.getFullYear(), nowIST.getMonth(), nowIST.getDate() + 1);

        const groupsMap = new Map<string, {
            dateKey: string;
            date: Date;
            dayShort: string;
            dayNum: number;
            relativeTag: 'Today' | 'Tomorrow' | null;
            events: PublicEvent[];
        }>();

        for (const event of monthEvents) {
            const anchorDate = event.startTime < startOfMonth ? startOfMonth : event.startTime;
            const parts = getISTParts(anchorDate);
            const dateKey = `${parts.year}-${String(parts.month + 1).padStart(2, '0')}-${String(parts.date).padStart(2, '0')}`;

            if (!groupsMap.has(dateKey)) {
                const displayDate = new Date(parts.year, parts.month, parts.date);
                const isTodayIST = isSameDay(displayDate, nowIST);
                const isTomorrowIST = isSameDay(displayDate, tomorrowIST);

                groupsMap.set(dateKey, {
                    dateKey,
                    date: displayDate,
                    dayShort: formatISTDate(anchorDate, { weekday: 'short' }).toUpperCase(),
                    dayNum: parts.date,
                    relativeTag: isTodayIST ? 'Today' : isTomorrowIST ? 'Tomorrow' : null,
                    events: [],
                });
            }
            groupsMap.get(dateKey)!.events.push(event);
        }

        return Array.from(groupsMap.values());
    }, [events, currentMonth]);

    const upcomingEvents = useMemo(
        () => {
            const now = new Date();
            return [...events]
                .filter(a => a.endTime >= now)
                .sort((a, b) => a.startTime.getTime() - b.startTime.getTime());
        },
        [events],
    );

    const today = useMemo(() => new Date(), []);

    const groupedCommittees = useMemo(() => {
        const groups: Record<string, any[]> = {};
        for (const m of publicMembers) {
            const clubName = m.club_name;
            if (!groups[clubName]) {
                groups[clubName] = [];
            }
            groups[clubName].push(m);
        }
        return groups;
    }, [publicMembers]);

    const formatTenure = (start?: string, end?: string) => {
        if (!start && !end) return 'Not Specified';
        const sStr = start ? formatISTDate(start, {
            month: 'short', day: 'numeric', year: 'numeric'
        }) : '';
        const eStr = end ? formatISTDate(end, {
            month: 'short', day: 'numeric', year: 'numeric'
        }) : 'Present';
        return `${sStr} – ${eStr}`;
    };

    const goToPrevMonth = () => {
        setCurrentMonth(prev => new Date(prev.getFullYear(), prev.getMonth() - 1, 1));
    };

    const goToNextMonth = () => {
        setCurrentMonth(prev => new Date(prev.getFullYear(), prev.getMonth() + 1, 1));
    };

    const goToday = () => {
        const today = getISTNow();
        setCurrentMonth(new Date(today.getFullYear(), today.getMonth(), 1));
    };

    const getColor = (type?: string) => EVENT_TYPE_COLORS[type || ''] || DEFAULT_COLOR;

    return (
        <div className="min-h-dvh relative overflow-clip bg-bgMain">

            {/* ====== Main Content ====== */}
            <main>
                {/* ====== Hero ====== */}
                <section className="relative z-10 text-center px-4 sm:px-6 3xl:px-12 pt-8 sm:pt-12 md:pt-14 3xl:pt-20 4k:pt-24 pb-5 sm:pb-7 3xl:pb-10 max-w-3xl 3xl:max-w-5xl 4k:max-w-6xl mx-auto">
                    <div
                        className="inline-flex items-center gap-2 px-3.5 py-1.5 3xl:px-5 3xl:py-2 rounded-full border border-brand/20 bg-brand/5 mb-4 sm:mb-5 3xl:mb-8 animate-fade-in-up"
                    >
                        <Sparkles size={14} className="text-brand 3xl:scale-125" />
                        <span className="text-xs sm:text-sm 3xl:text-base font-semibold text-brand">Campus Event Calendar</span>
                    </div>

                    <h1
                        className="text-3xl sm:text-4xl md:text-5xl lg:text-5xl 3xl:text-6xl 4k:text-7xl font-extrabold tracking-tighter text-textPrimary leading-[1.1] pb-1 animate-fade-in-up"
                    >
                        Discover What's
                        <br />
                        <span className="text-gradient-heading">
                            Happening on Campus
                        </span>
                    </h1>

                    <p
                        className="mt-3.5 sm:mt-4 3xl:mt-6 text-sm sm:text-base 3xl:text-lg 4k:text-xl text-textSecondary max-w-lg 3xl:max-w-2xl mx-auto leading-relaxed font-normal animate-fade-in-up"
                    >
                        Browse upcoming events from clubs across campus.
                        Find something you love, or sign in to book your own venue.
                    </p>
                </section>

                {/* ====== Legend ====== */}
                <motion.div
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: 0.3 }}
                    className="relative z-10 flex flex-wrap items-center justify-center gap-4 sm:gap-6 3xl:gap-8 mb-4 sm:mb-5 3xl:mb-8 px-4"
                >
                    {[
                        { key: 'co_curricular', label: 'Co-Curricular' },
                        { key: 'open_all', label: 'Open for All' },
                    ].map(({ key, label }) => {
                        const c = EVENT_TYPE_COLORS[key];
                        return (
                            <div key={key} className="flex items-center gap-2">
                                <div className={`h-2.5 w-2.5 3xl:h-3.5 3xl:w-3.5 rounded-full ${c.dot}`} />
                                <span className="text-xs sm:text-sm 3xl:text-base font-semibold text-textSecondary">{label}</span>
                            </div>
                        );
                    })}
                </motion.div>

                {/* ====== Calendar ====== */}
                <motion.div
                    initial={{ opacity: 0, y: 30 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.6, delay: 0.25 }}
                    className="relative z-10 max-w-6xl 2xl:max-w-7xl 3xl:max-w-[1720px] 4k:max-w-[2200px] uhd:max-w-[2800px] mx-auto px-4 sm:px-6 3xl:px-10 pb-8 sm:pb-12 3xl:pb-20"
                >
                    <div className="rounded-2xl border border-borderSoft bg-card/80 backdrop-blur-sm shadow-sm overflow-hidden">
                        {/* Calendar header */}
                        <div className="flex flex-wrap items-center justify-between gap-2 px-4 sm:px-6 py-3 border-b border-borderSoft bg-hoverSoft/30">
                            <div className="flex items-center gap-2">
                                <Button variant="outline" size="sm" onClick={goToday} className="rounded-lg text-xs font-semibold h-8 bg-card shadow-sm">
                                    Today
                                </Button>
                                <div className="flex items-center">
                                    <Button variant="ghost" size="sm" onClick={goToPrevMonth} aria-label="Previous Month" className="h-8 w-8 p-0 rounded-lg">
                                        <ChevronLeft size={18} />
                                    </Button>
                                    <Button variant="ghost" size="sm" onClick={goToNextMonth} aria-label="Next Month" className="h-8 w-8 p-0 rounded-lg">
                                        <ChevronRight size={18} />
                                    </Button>
                                </div>
                            </div>

                            <h2 className="text-base sm:text-lg font-bold text-textPrimary tracking-tight">
                                {MONTH_NAMES[currentMonth.getMonth()]} {currentMonth.getFullYear()}
                            </h2>

                            <div className="flex items-center gap-3">
                                <div className="hidden md:flex items-center gap-1.5 text-xs text-textMuted font-medium">
                                    <CalendarIcon size={14} />
                                    <span>{currentMonthEventsCount} {currentMonthEventsCount === 1 ? 'event' : 'events'}</span>
                                </div>

                                {/* View Mode Toggle */}
                                <div
                                    role="group"
                                    aria-label="Calendar view mode"
                                    className="inline-flex items-center rounded-lg border border-borderSoft bg-card p-0.5 shadow-sm"
                                >
                                    <button
                                        type="button"
                                        onClick={() => setViewMode('grid')}
                                        aria-pressed={viewMode === 'grid'}
                                        aria-label="Grid view"
                                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                                            viewMode === 'grid'
                                                ? 'bg-brand text-white shadow-xs'
                                                : 'text-textSecondary hover:text-textPrimary hover:bg-hoverSoft/60'
                                        }`}
                                    >
                                        <LayoutGrid size={14} />
                                        <span className="hidden sm:inline">Grid</span>
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setViewMode('agenda')}
                                        aria-pressed={viewMode === 'agenda'}
                                        aria-label="Agenda view"
                                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                                            viewMode === 'agenda'
                                                ? 'bg-brand text-white shadow-xs'
                                                : 'text-textSecondary hover:text-textPrimary hover:bg-hoverSoft/60'
                                        }`}
                                    >
                                        <List size={14} />
                                        <span className="hidden sm:inline">Agenda</span>
                                    </button>
                                </div>
                            </div>
                        </div>

                        {viewMode === 'grid' && (
                            <>
                                {/* Day-of-week headers */}
                                <div className="grid grid-cols-7 border-b border-borderSoft/30">
                                    {DAY_HEADERS.map(d => (
                                        <div
                                            key={d}
                                            className="py-2 text-center text-xs font-bold uppercase tracking-wider text-textSecondary border-r last:border-r-0 border-borderSoft/20"
                                        >
                                            {d}
                                        </div>
                                    ))}
                                </div>
                            </>
                        )}

                        {/* Calendar body */}
                        {loading ? (
                            <div className="flex items-center justify-center py-32">
                                <div className="h-8 w-8 border-3 border-brand/30 border-t-brand rounded-full animate-spin" />
                            </div>
                        ) : viewMode === 'agenda' ? (
                            currentMonthAgendaGroups.length === 0 ? (
                                <div className="px-4 sm:px-6 py-16 text-center">
                                    <CalendarIcon size={40} className="mx-auto text-textMuted/30 mb-3" />
                                    <p className="text-sm font-semibold text-textPrimary">
                                        No events scheduled for {MONTH_NAMES[currentMonth.getMonth()]} {currentMonth.getFullYear()}
                                    </p>
                                    <p className="text-xs text-textMuted mt-1">
                                        Use the arrows above to browse other months or switch back to Grid view.
                                    </p>
                                    {!isSameDay(new Date(currentMonth.getFullYear(), currentMonth.getMonth(), 1), new Date(today.getFullYear(), today.getMonth(), 1)) && (
                                        <Button
                                            type="button"
                                            variant="outline"
                                            size="sm"
                                            onClick={goToday}
                                            className="mt-4 rounded-lg text-xs font-semibold"
                                        >
                                            Back to Current Month
                                        </Button>
                                    )}
                                </div>
                            ) : (
                                <div className="divide-y divide-borderSoft/30 max-h-[560px] overflow-y-auto">
                                    {currentMonthAgendaGroups.map(group => (
                                        <div key={group.dateKey} className="flex flex-col sm:flex-row gap-3 sm:gap-5 px-4 sm:px-6 py-4">
                                            {/* Left date block */}
                                            <div className="flex sm:flex-col items-center sm:items-center gap-2 sm:gap-0.5 sm:w-16 shrink-0">
                                                <span className="text-[11px] font-bold uppercase tracking-wider text-textMuted">
                                                    {group.dayShort}
                                                </span>
                                                <span
                                                    className={`inline-flex items-center justify-center h-9 w-9 rounded-xl text-base font-bold ${
                                                        group.relativeTag === 'Today'
                                                            ? 'bg-brand text-white shadow-sm shadow-brand/25'
                                                            : 'bg-hoverSoft/70 text-textPrimary'
                                                    }`}
                                                >
                                                    {group.dayNum}
                                                </span>
                                                {group.relativeTag && (
                                                    <span className="text-[10px] font-bold uppercase tracking-wide text-brand sm:mt-1">
                                                        {group.relativeTag}
                                                    </span>
                                                )}
                                            </div>

                                            {/* Right event cards */}
                                            <div className="flex-1 space-y-2.5 min-w-0">
                                                {group.events.map(event => {
                                                    const c = getColor(event.eventType);
                                                    const isMultiDay = !isSameDay(event.startTime, event.endTime);
                                                    const isPast = event.endTime < today;

                                                    return (
                                                        <button
                                                            key={`${group.dateKey}-${event.id}`}
                                                            type="button"
                                                            onClick={() => setSelectedEvent(event)}
                                                            className={`w-full text-left rounded-xl p-3.5 border transition-all hover:shadow-sm active:scale-[0.99] cursor-pointer ${c.bg} ${c.border} ${isPast ? 'opacity-70' : ''}`}
                                                        >
                                                            <div className="flex items-start justify-between gap-2.5">
                                                                <div className="min-w-0 flex-1">
                                                                    <div className="flex flex-wrap items-center gap-1.5 mb-1">
                                                                        <p className={`text-sm sm:text-base font-bold truncate ${c.text}`}>
                                                                            {event.eventName}
                                                                        </p>
                                                                        {isMultiDay && (
                                                                            <span className="shrink-0 text-[9px] sm:text-[10px] uppercase font-bold tracking-wider px-1.5 py-0.5 rounded bg-brand/10 text-brand border border-brand/20">
                                                                                Multi-Day
                                                                            </span>
                                                                        )}
                                                                        {isPast && (
                                                                            <span className="shrink-0 text-[9px] sm:text-[10px] uppercase font-bold tracking-wider px-1.5 py-0.5 rounded bg-hoverSoft text-textMuted border border-borderSoft">
                                                                                Completed
                                                                            </span>
                                                                        )}
                                                                    </div>

                                                                    <p className="text-xs sm:text-sm font-medium text-textSecondary truncate">
                                                                        {event.clubName}
                                                                    </p>

                                                                    <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-textMuted">
                                                                        <span className="inline-flex items-center gap-1.5">
                                                                            <Clock size={12} className="shrink-0" />
                                                                            {isMultiDay
                                                                                ? `${formatISTDate(event.startTime, { month: 'short', day: 'numeric' })} ${formatTime(event.startTime)} – ${formatISTDate(event.endTime, { month: 'short', day: 'numeric' })} ${formatTime(event.endTime)}`
                                                                                : `${formatTime(event.startTime)} – ${formatTime(event.endTime)}`
                                                                            }
                                                                        </span>
                                                                        <span className="inline-flex items-center gap-1.5 truncate">
                                                                            <MapPin size={12} className="shrink-0" />
                                                                            <span className="truncate">{event.venueName}</span>
                                                                        </span>
                                                                    </div>
                                                                </div>

                                                                {event.eventType && (
                                                                    <span className={`shrink-0 text-[10px] sm:text-xs font-semibold px-2 py-1 rounded-lg border bg-card/70 ${c.text} ${c.border}`}>
                                                                        {formatEventType(event.eventType)}
                                                                    </span>
                                                                )}
                                                            </div>
                                                        </button>
                                                    );
                                                })}
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            )
                        ) : (() => {                            // Centralized layout constants — adaptive across mobile, tablet, laptop, and ultra-wide screens
                            const L = {
                                cellPad:      isMobile ? 0 : isLargeScreen ? 6 : 5,    // no padding on mobile to maximize touch target
                                dayNumH:      isMobile ? 24 : isLargeScreen ? 26 : 24,  // sleek day number
                                dayNumMb:     isMobile ? 2 : 3,                        // margin below number
                                barH:         isMobile ? 36 : isLargeScreen ? 32 : 28,  // Event bar height explicitly increased to support 8px vertical padding
                                barGap:       4,                                       // gap between rows
                                maxSlots:     isMobile ? 1 : isTablet ? 1 : isLargeScreen ? 3 : 2,
                                barMargin:    isMobile ? 2 : 4,                        // ml/mr on bars
                                barFont:      isMobile ? 12 : isLargeScreen ? 12 : 11, // event name font
                                barPadX:      12,                                      // exact 12px horizontal padding
                                overflowFont: isMobile ? 12 : 11,
                            };
                            // Derived values
                            const overlayTop = isMobile ? (L.dayNumH + L.dayNumMb + 4) : (L.cellPad + L.dayNumH + L.dayNumMb);
                            const rowH = L.barH + L.barGap;
                            const overflowH = isMobile ? 36 : 16; // larger overflow touch target
                            const emptyMinH = isMobile ? 80 : isTablet ? 72 : isLargeScreen ? 116 : 94; // minimum cell height

                            return (
                            <div className="flex flex-col border-x border-borderSoft/30">
                                {calendarWeeks.map((week, wIdx) => {
                                    const weekHasOverflow = week.days.some((day, dIdx) => {
                                        if (!day) return false;
                                        const count = week.events.filter(we => we.startCol <= dIdx + 1 && we.startCol + we.span - 1 >= dIdx + 1).length;
                                        return count > L.maxSlots;
                                    });
                                    const visibleEvents = week.events.filter(we => we.slot < L.maxSlots);
                                    const maxSlotUsedInWeek = visibleEvents.length > 0 ? Math.max(...visibleEvents.map(we => we.slot)) : -1;
                                    const weekEventsH = (maxSlotUsedInWeek + 1) * rowH;
                                    const weekOverflowH = weekHasOverflow ? overflowH : 0;
                                    const weekH = Math.max(emptyMinH, overlayTop + weekEventsH + weekOverflowH + L.cellPad);

                                    return (
                                        <div
                                            key={wIdx}
                                            className="relative grid grid-cols-7 border-b border-borderSoft/30 last:border-b-0"
                                            style={{ height: weekH }}
                                        >

                                            {/* Background Day Cells */}
                                            {week.days.map((day, dIdx) => {
                                                if (!day) {
                                                    return (
                                                        <div
                                                            key={`blank-${dIdx}`}
                                                            className="border-r border-borderSoft/20 last:border-r-0 bg-hoverSoft/20"
                                                            style={{ height: weekH }}
                                                        />
                                                    );
                                                }

                                                const isToday = isSameDay(day, today);
                                                const isCurrentMonth = day.getMonth() === currentMonth.getMonth();

                                                const dayEventsForCell = week.events.filter(we => we.startCol <= dIdx + 1 && we.startCol + we.span - 1 >= dIdx + 1);
                                                const actualEventsCount = dayEventsForCell.length;
                                                const overflow = actualEventsCount > L.maxSlots ? actualEventsCount - L.maxSlots : 0;
                                                
                                                // Find the lowest visual slot occupied in this specific column to snug the +1 more text under it
                                                const visibleEventsForCell = dayEventsForCell.filter(we => we.slot < L.maxSlots);
                                                const maxSlotUsed = visibleEventsForCell.length > 0 ? Math.max(...visibleEventsForCell.map(we => we.slot)) : -1;
                                                const dynamicSpacerH = (maxSlotUsed + 1) * rowH;

                                                return (
                                                    <div
                                                        key={day.toISOString()}
                                                        onClick={() => {
                                                            if (dayEventsForCell.length > 0) {
                                                                setSelectedDayInfo({ date: day, events: dayEventsForCell.map(we => we.event) });
                                                            }
                                                        }}
                                                        className={`
                                                        border-r border-borderSoft/20 last:border-r-0
                                                        transition-colors ${dayEventsForCell.length > 0 ? 'cursor-pointer hover:bg-hoverSoft/40' : 'cursor-default'}
                                                        ${isToday ? 'bg-brand/4 dark:bg-brand/6' : ''}
                                                        ${!isCurrentMonth ? 'opacity-40' : ''}
                                                        ${isMobile ? '' : ''}
                                                    `}
                                                        style={{
                                                            padding: L.cellPad,
                                                            height: weekH,
                                                            display: 'grid',
                                                            gridTemplateRows: `${L.dayNumH}px ${dynamicSpacerH}px ${overflowH}px`,
                                                            rowGap: `${L.dayNumMb}px`,
                                                            alignContent: 'start'
                                                        }}
                                                    >
                                                        <div className="flex items-start">
                                                            <span
                                                                className={`
                                                                inline-flex items-center justify-center font-semibold z-20 relative
                                                                ${isToday
                                                                        ? 'rounded-full bg-brand text-white shadow-sm shadow-brand/30'
                                                                        : 'text-textPrimary'
                                                                    }
                                                            `}
                                                                style={{
                                                                    height: L.dayNumH,
                                                                    width: L.dayNumH,
                                                                    fontSize: isMobile ? 11 : 13,
                                                                }}
                                                            >
                                                                {day.getDate()}
                                                            </span>
                                                        </div>

                                                        {/* Spacer — dynamically aligns with the lowest visible tag on this day */}
                                                        <div />

                                                        {overflow > 0 && (
                                                            <button
                                                                onClick={(e) => {
                                                                    e.stopPropagation();
                                                                    const dayEvents = week.events.filter(we => we.startCol <= dIdx + 1 && we.startCol + we.span - 1 >= dIdx + 1).map(we => we.event);
                                                                    setSelectedDayInfo({ date: day, events: dayEvents });
                                                                }}
                                                                className="w-full text-left font-semibold text-brand hover:text-brandLink transition-colors z-20 cursor-pointer select-none truncate"
                                                                style={{
                                                                    fontSize: L.overflowFont,
                                                                    lineHeight: `${overflowH}px`,
                                                                    paddingLeft: 2,
                                                                    paddingRight: 2,
                                                                }}
                                                            >
                                                                +{overflow} more
                                                            </button>
                                                        )}
                                                    </div>
                                                );
                                            })}

                                            <div
                                                className="absolute left-0 right-0 bottom-0 pointer-events-none grid grid-cols-7 content-start z-10"
                                                style={{
                                                    top: overlayTop,
                                                    gridAutoRows: `${rowH}px`,
                                                }}
                                            >
                                                {week.events.filter(we => we.slot < L.maxSlots).map((we, eIdx) => {
                                                    const c = getColor(we.event.eventType);
                                                    return (
                                                        <button
                                                            key={`${we.event.id}-${eIdx}`}
                                                            onClick={() => setSelectedEvent(we.event)}
                                                            aria-label={we.event.eventName}
                                                            className={`
                                                            pointer-events-auto flex items-center justify-start text-left font-medium overflow-hidden
                                                            transition-all cursor-pointer select-none border-t border-b border-r
                                                            ${c.bg} ${c.text} border-transparent hover:brightness-95
                                                            ${we.isStart ? 'rounded-l sm:rounded-l-md border-l-[3px]' : 'rounded-l-none border-l-0'}
                                                            ${we.isEnd ? 'rounded-r sm:rounded-r-md' : 'rounded-r-none border-r-0'}
                                                        `}
                                                            style={{
                                                                gridColumn: `${we.startCol} / span ${we.span}`,
                                                                gridRow: we.slot + 1,
                                                                height: L.barH,
                                                                minHeight: L.barH,
                                                                lineHeight: `${L.barH}px`,
                                                                fontSize: L.barFont,
                                                                paddingLeft: L.barPadX,
                                                                paddingRight: L.barPadX,
                                                                marginLeft: we.isStart ? L.barMargin : 0,
                                                                marginRight: we.isEnd ? L.barMargin : 0,
                                                            }}
                                                            title={we.event.eventName}
                                                        >
                                                            <span className="truncate w-full inline-block leading-none">
                                                                {(we.isStart || we.startCol === 1) && (
                                                                    <>
                                                                        {we.event.eventName}
                                                                    </>
                                                                )}
                                                            </span>
                                                        </button>
                                                    );
                                                })}
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                            );
                        })()}
                    </div>

                    {/* ====== Upcoming Events ====== */}
                    <div className="mt-8 rounded-2xl border border-borderSoft bg-card/80 backdrop-blur-sm shadow-sm overflow-hidden">
                        <div className="px-4 sm:px-6 py-4 border-b border-borderSoft bg-hoverSoft/30">
                            <h3 className="text-base sm:text-lg font-bold text-textPrimary tracking-tight">Upcoming Events</h3>
                            <p className="text-xs sm:text-sm text-textSecondary mt-0.5">
                                Browse all scheduled public events in chronological order.
                            </p>
                        </div>

                        {loading ? (
                            <div className="flex items-center justify-center py-10">
                                <div className="h-7 w-7 border-2 border-brand/30 border-t-brand rounded-full animate-spin" />
                            </div>
                        ) : upcomingEvents.length === 0 ? (
                            <div className="px-4 sm:px-6 py-14 text-center">
                                <CalendarIcon size={40} className="mx-auto text-textMuted/30 mb-3" />
                                <p className="text-sm text-textSecondary font-medium">No public events are scheduled yet.</p>
                            </div>
                        ) : (
                            <div className="max-h-[480px] overflow-y-auto">
                                {upcomingEvents.map((event, index) => {
                                    const showDateHeader = index === 0 || !isSameDay(event.startTime, upcomingEvents[index - 1].startTime);
                                    const c = getColor(event.eventType);

                                    return (
                                        <div key={`${event.id}-${event.startTime.toISOString()}`}>
                                            {showDateHeader && (
                                                <div className="sticky top-0 z-10 px-4 sm:px-6 py-2 text-xs font-semibold text-textMuted bg-card/95 backdrop-blur border-y border-borderSoft/30">
                                                    {formatDayLabel(event.startTime)}
                                                </div>
                                            )}

                                            <button
                                                onClick={() => setSelectedEvent(event)}
                                                className="w-full text-left px-4 sm:px-6 py-3.5 border-b border-borderSoft/20 hover:bg-hoverSoft/50 transition-colors active:bg-hoverSoft"
                                            >
                                                <div className="flex items-start justify-between gap-3">
                                                    <div className="min-w-0 flex-1">
                                                        <div className="flex items-center gap-2 mb-0.5">
                                                            <p className="text-sm sm:text-base font-semibold text-textPrimary truncate">{event.eventName}</p>
                                                            {!isSameDay(event.startTime, event.endTime) && (
                                                                <span className="shrink-0 text-[9px] sm:text-[10px] uppercase font-bold tracking-wider px-1.5 py-0.5 rounded bg-brand/10 text-brand border border-brand/20">Multi-Day</span>
                                                            )}
                                                        </div>
                                                        <p className="text-xs sm:text-sm text-textSecondary truncate">
                                                            {event.clubName} · {event.venueName}
                                                        </p>
                                                        <p className="text-xs text-textMuted mt-1 flex items-center gap-1.5">
                                                            <Clock size={12} className="shrink-0" />
                                                            <span className="truncate">
                                                                {isSameDay(event.startTime, event.endTime)
                                                                    ? `${formatTime(event.startTime)} – ${formatTime(event.endTime)}`
                                                                    : `${formatDayLabel(event.startTime).split(',')[1].trim()} ${formatTime(event.startTime)} – ${formatDayLabel(event.endTime).split(',')[1].trim()} ${formatTime(event.endTime)}`
                                                                }
                                                            </span>
                                                        </p>
                                                    </div>

                                                    {event.eventType && (
                                                        <span className={`shrink-0 text-[10px] sm:text-xs font-semibold px-2 py-1 rounded-lg border ${c.bg} ${c.text} ${c.border}`}>
                                                            {formatEventType(event.eventType)}
                                                        </span>
                                                    )}
                                                </div>
                                            </button>
                                        </div>
                                    );
                                })}
                            </div>
                        )}
                    </div>
                </motion.div>

                {/* ====== Event Detail Modal ====== */}
                <AnimatePresence>
                    {selectedEvent && (
                        <motion.div
                            initial={{ opacity: 0 }}
                            animate={{ opacity: 1 }}
                            exit={{ opacity: 0 }}
                            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/45 backdrop-blur-sm"
                            onClick={() => setSelectedEvent(null)}
                        >
                            <motion.div
                                initial={{ y: '20%', opacity: 0 }}
                                animate={{ y: 0, opacity: 1 }}
                                exit={{ y: '20%', opacity: 0 }}
                                transition={{ type: 'spring', stiffness: 300, damping: 30 }}
                                onClick={e => e.stopPropagation()}
                                className="w-full max-w-md bg-card rounded-2xl shadow-lg border border-borderSoft/80 overflow-hidden"
                            >

                                <div className="p-5 sm:p-6 space-y-4">
                                    <div className="flex items-start justify-between">
                                        <div className="flex-1 min-w-0">
                                            <h3 className="text-xl font-bold text-gradient-heading tracking-tight truncate flex items-center gap-2">
                                                <span className="truncate">{selectedEvent.eventName}</span>
                                                {!isSameDay(selectedEvent.startTime, selectedEvent.endTime) && (
                                                    <span className="shrink-0 text-[10px] uppercase tracking-wider font-bold px-2 py-0.5 rounded bg-brand/10 text-brand border border-brand/20">Multi-Day</span>
                                                )}
                                            </h3>
                                            <p className="text-sm text-textSecondary mt-1">{selectedEvent.clubName}</p>
                                        </div>
                                        <button
                                            onClick={() => setSelectedEvent(null)}
                                            className="p-2 rounded-xl hover:bg-hoverSoft transition-colors text-textMuted ml-2 shrink-0 cursor-pointer"
                                        >
                                            <X size={18} />
                                        </button>
                                    </div>

                                    <div className="space-y-3">
                                        <div className="flex items-center gap-3 p-3 rounded-xl bg-hoverSoft/50">
                                            <div className="h-10 w-10 rounded-xl bg-brand/10 flex items-center justify-center shrink-0">
                                                <Clock size={18} className="text-brand" />
                                            </div>
                                            <div>
                                                <p className="text-sm font-semibold text-textPrimary">
                                                    <span className="truncate">
                                                        {isSameDay(selectedEvent.startTime, selectedEvent.endTime)
                                                        ? formatISTDate(selectedEvent.startTime, {
                                                            month: 'short', day: 'numeric', year: 'numeric'
                                                        })
                                                        : `${formatISTDate(selectedEvent.startTime, {
                                                            month: 'short', day: 'numeric', year: 'numeric'
                                                        })} – ${formatISTDate(selectedEvent.endTime, {
                                                            month: 'short', day: 'numeric', year: 'numeric'
                                                        })}`}
                                                    </span>
                                                </p>
                                                <p className="text-xs text-textSecondary">
                                                    {formatTime(selectedEvent.startTime)} – {formatTime(selectedEvent.endTime)}
                                                </p>
                                            </div>
                                        </div>

                                        <div className="flex items-center gap-3 p-3 rounded-xl bg-hoverSoft/50">
                                            <div className="h-10 w-10 rounded-xl bg-brand/10 flex items-center justify-center shrink-0">
                                                <MapPin size={18} className="text-brand" />
                                            </div>
                                            <div>
                                                <p className="text-sm font-semibold text-textPrimary">{selectedEvent.venueName}</p>
                                                <p className="text-xs text-textSecondary">Venue</p>
                                            </div>
                                        </div>

                                        {selectedEvent.eventType && (
                                            <div className="flex items-center gap-3 p-3 rounded-xl bg-hoverSoft/50">
                                                <div className="h-10 w-10 rounded-xl bg-brand/10 flex items-center justify-center shrink-0">
                                                    <Users size={18} className="text-brand" />
                                                </div>
                                                <div>
                                                    <p className="text-sm font-semibold text-textPrimary">{formatEventType(selectedEvent.eventType)}</p>
                                                    <p className="text-xs text-textSecondary">Event type</p>
                                                </div>
                                            </div>
                                        )}

                                        {/* Add to Calendar actions */}
                                        <div className="pt-2 border-t border-borderSoft/60 flex flex-col sm:flex-row gap-2">
                                            <Button
                                                type="button"
                                                variant="outline"
                                                size="sm"
                                                onClick={() => handleAddToGoogleCalendar(selectedEvent)}
                                                className="flex-1 flex items-center justify-center gap-2 h-9 rounded-xl font-semibold text-xs border-borderSoft hover:bg-hoverSoft active:scale-[0.99] transition-all cursor-pointer"
                                            >
                                                <CalendarPlus size={15} className="text-brand" />
                                                <span>Google Calendar</span>
                                            </Button>
                                            <Button
                                                type="button"
                                                variant="outline"
                                                size="sm"
                                                onClick={() => handleDownloadICS(selectedEvent)}
                                                className="flex-1 flex items-center justify-center gap-2 h-9 rounded-xl font-semibold text-xs border-borderSoft hover:bg-hoverSoft active:scale-[0.99] transition-all cursor-pointer"
                                            >
                                                <Download size={15} className="text-textSecondary" />
                                                <span>Download .ics</span>
                                            </Button>
                                        </div>
                                    </div>
                                </div>

                                {/* Mobile safe area padding */}
                                <div className="pb-safe sm:pb-0" />
                            </motion.div>
                        </motion.div>
                    )}
                </AnimatePresence>

                {/* ====== "Day view" Modal ====== */}
                <AnimatePresence>
                    {selectedDayInfo && (
                        <motion.div
                            initial={{ opacity: 0 }}
                            animate={{ opacity: 1 }}
                            exit={{ opacity: 0 }}
                            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/45 backdrop-blur-sm"
                            onClick={() => setSelectedDayInfo(null)}
                        >
                            <motion.div
                                initial={{ y: '20%', opacity: 0 }}
                                animate={{ y: 0, opacity: 1 }}
                                exit={{ y: '20%', opacity: 0 }}
                                transition={{ type: 'spring', stiffness: 300, damping: 30 }}
                                onClick={e => e.stopPropagation()}
                                className="w-full max-w-md bg-card rounded-2xl shadow-lg border border-borderSoft/80 overflow-hidden"
                            >
                                <div className="p-5 sm:p-6">
                                    <div className="flex items-center justify-between mb-4">
                                        <h3 className="text-lg font-bold text-textPrimary">
                                            {formatISTDate(selectedDayInfo.date, {
                                                weekday: 'long', month: 'short', day: 'numeric'
                                            })}
                                        </h3>
                                        <button
                                            onClick={() => setSelectedDayInfo(null)}
                                            className="p-2 rounded-xl hover:bg-hoverSoft transition-colors text-textMuted cursor-pointer"
                                        >
                                            <X size={18} />
                                        </button>
                                    </div>
                                    <div className="space-y-2 max-h-[60dvh] overflow-y-auto">
                                        {[...selectedDayInfo.events].sort((a, b) => a.startTime.getTime() - b.startTime.getTime()).map(event => {
                                            const c = getColor(event.eventType);
                                            const isMultiDay = !isSameDay(event.startTime, event.endTime);
                                            return (
                                                <button
                                                    key={event.id}
                                                    onClick={() => {
                                                        setSelectedDayInfo(null);
                                                        setSelectedEvent(event);
                                                    }}
                                                    className={`w-full text-left rounded-xl p-3.5 border transition-all hover:shadow-md active:scale-[0.98] ${c.bg} ${c.border}`}
                                                >
                                                    <div className="flex items-center justify-between gap-2">
                                                        <p className={`font-semibold text-sm ${c.text}`}>{event.eventName}</p>
                                                        {isMultiDay && (
                                                            <span className="shrink-0 text-[9px] uppercase tracking-wider font-bold px-1.5 py-0.5 rounded bg-brand/10 text-brand border border-brand/20">Multi-Day</span>
                                                        )}
                                                    </div>
                                                    <p className="text-xs text-textSecondary mt-1">
                                                        {event.clubName} · {event.venueName}
                                                    </p>
                                                    <p className="text-xs text-textMuted mt-1">
                                                        {isMultiDay
                                                            ? `${formatISTDate(event.startTime, { month: 'short', day: 'numeric' })} ${formatTime(event.startTime)} – ${formatISTDate(event.endTime, { month: 'short', day: 'numeric' })} ${formatTime(event.endTime)}`
                                                            : `${formatTime(event.startTime)} – ${formatTime(event.endTime)}`
                                                        }
                                                    </p>
                                                </button>
                                            );
                                        })}
                                    </div>
                                </div>
                            </motion.div>
                        </motion.div>
                    )}
                </AnimatePresence>

                {/* ====== Footer ====== */}
                <footer className="relative z-10 px-4 py-10 text-center text-xs text-textMuted">
                    <p className="font-medium text-textSecondary">
                        &copy; SBG {getISTNow().getFullYear()}
                    </p>
                    <div className="mt-4 flex justify-center">
                        <GdgFooterCredit />
                    </div>
                </footer>
            </main>
        </div>
    );
};

export default LandingPage;
