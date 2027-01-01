import type { PoolClient } from 'pg';
import { db } from '../db';
import { io } from '../server';
import { createBookingPendingNotifications } from './notification';
import { formatMinutes12h, getPolicySettings } from './policySettings';

export type EventType = 'co_curricular' | 'open_all' | 'closed_club' | 'meet';

export type TimeSlot = { startTime: string; endTime: string };

type Venue = { id: string; name: string; category: string; is_active: boolean | null };

export const isValidDate = (value: string) => {
  const date = new Date(value);
  return !Number.isNaN(date.getTime());
};

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

const violatesRestrictedHoursForDayType = (
  startUtc: Date,
  endUtc: Date,
  restrictedStartMinutes: number,
  restrictedEndMinutes: number,
  target: 'weekday' | 'weekend'
) => {
  if (restrictedStartMinutes >= restrictedEndMinutes) {
    return false;
  }
  const startIst = new Date(startUtc.getTime() + IST_OFFSET_MS);
  const endIst = new Date(endUtc.getTime() + IST_OFFSET_MS);

  const cursor = new Date(startIst);
  cursor.setUTCHours(0, 0, 0, 0);

  const lastDay = new Date(endIst);
  lastDay.setUTCHours(0, 0, 0, 0);

  while (cursor <= lastDay) {
    const dayOfWeek = cursor.getUTCDay();
    const isWeekday = dayOfWeek >= 1 && dayOfWeek <= 5;
    const matchesDayType = target === 'weekday' ? isWeekday : !isWeekday;

    if (matchesDayType) {
      const dayStart = new Date(cursor);
      const dayEnd = new Date(cursor);
      dayEnd.setUTCDate(dayEnd.getUTCDate() + 1);

      const segmentStart = startIst > dayStart ? startIst : dayStart;
      const segmentEnd = endIst < dayEnd ? endIst : dayEnd;

      if (segmentEnd > segmentStart) {
        const segmentStartMinutes = (segmentStart.getTime() - dayStart.getTime()) / 60000;
        const segmentEndMinutes = (segmentEnd.getTime() - dayStart.getTime()) / 60000;

        const overlapsRestrictedHours =
          segmentStartMinutes < restrictedEndMinutes &&
          segmentEndMinutes > restrictedStartMinutes;

        if (overlapsRestrictedHours) {
          return true;
        }
      }
    }
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }

  return false;
};

/** Returns an error message if any slot is malformed, otherwise null. */
export const validateTimeSlots = (timeSlots: TimeSlot[]): string | null => {
  for (const slot of timeSlots) {
    if (!slot || !slot.startTime || !slot.endTime || !isValidDate(slot.startTime) || !isValidDate(slot.endTime)) {
      return 'Invalid startTime or endTime in time slots';
    }
    if (new Date(slot.endTime) <= new Date(slot.startTime)) {
      return 'endTime must be after startTime';
    }
  }
  return null;
};

/** Describes which booking policies a request breaks (restricted hours, short notice), or null if none. */
export const computeIssueFlag = async (timeSlots: TimeSlot[], eventType: EventType): Promise<string | null> => {
  const policy = await getPolicySettings();
  const minDaysByEvent: Record<EventType, number> = {
    co_curricular: policy.coCurricularAdvanceDays,
    open_all: policy.openAllAdvanceDays,
    closed_club: policy.closedClubAdvanceDays,
    meet: policy.meetAdvanceDays,
  };
  const issueFlags: string[] = [];

  const restrictedHours = [
    { target: 'weekday', start: policy.restrictedStartMinutes, end: policy.restrictedEndMinutes },
    { target: 'weekend', start: policy.weekendStartMinutes, end: policy.weekendEndMinutes },
  ] as const;
  for (const { target, start, end } of restrictedHours) {
    const violates = timeSlots.some(slot =>
      violatesRestrictedHoursForDayType(new Date(slot.startTime), new Date(slot.endTime), start, end, target)
    );
    if (violates) {
      issueFlags.push(`Violates restricted ${target} hours (${formatMinutes12h(start)} - ${formatMinutes12h(end)} IST)`);
    }
  }

  const earliestStart = Math.min(...timeSlots.map(slot => new Date(slot.startTime).getTime()));
  const daysGap = (earliestStart - Date.now()) / (1000 * 60 * 60 * 24);
  const requiredDays = minDaysByEvent[eventType];
  if (requiredDays > 0 && daysGap < requiredDays) {
    const displayDays = Math.max(0, Math.floor(daysGap));
    issueFlags.push(`Short notice booking (${displayDays} days advance). Requires ${requiredDays} days advance notice.`);
  }

  return issueFlags.length > 0 ? issueFlags.join(' | ') : null;
};

/**
 * Locks the venue rows so concurrent requests for the same venue are serialized.
 * Must run inside a transaction, and always BEFORE performVenueConflictCheck().
 */
export const lockVenues = async (client: any, venueIds: string[]): Promise<Venue[]> => {
  const { rows } = await client.query(
    'SELECT id, category, name, is_active FROM venues WHERE id = ANY($1::uuid[]) ORDER BY id FOR UPDATE',
    [venueIds]
  );
  return rows;
};

// NOTE: `queryable` defaults to the shared pool (`db`) for backwards
// compatibility with existing callers (e.g. checkConflict, getBusyVenues),
// but createBooking and updateBookingTimings now pass in a transaction
// client so the conflict check participates in the same transaction as
// the row lock + insert/update, closing the race condition.

export const performVenueConflictCheck = async (
  venueIds: string[],
  startTime: string,
  endTime: string,
  excludeIds?: string[],
  queryable: PoolClient | typeof db = db
) => {
  if (!venueIds || venueIds.length === 0) return { conflict: false, message: '', conflictingVenueIds: [] as string[] };

  let query = `
    SELECT b.venue_id, v.name AS venue_name, c.name AS club_name
    FROM bookings b
    LEFT JOIN venues v ON b.venue_id = v.id
    LEFT JOIN clubs c ON b.club_id = c.id
    WHERE b.status != 'rejected'
      AND b.venue_id = ANY($1::uuid[])
      AND b.start_time < $2
      AND b.end_time > $3
  `;
  const params: any[] = [venueIds, endTime, startTime];

  if (excludeIds && excludeIds.length > 0) {
    query += ` AND b.id != ANY($4::uuid[])`;
    params.push(excludeIds);
  }

  // Check for ANY booking that overlaps with the requested time for ANY of the requested venues
  const { rows: conflicts } = await queryable.query(query, params);

  if (conflicts.length > 0) {
    const conflictingVenueIds = [...new Set(conflicts.map((c: any) => c.venue_id as string))];
    // Get unique venue names that have conflicts
    const conflictingVenueNames = [...new Set(conflicts.map((c: any) => `${c.venue_name || 'Unknown Venue'} (by ${c.club_name || 'Unknown Club'})`))];
    return {
      conflict: true,
      conflictingVenueIds,
      message: `Conflict: The following venues are already booked during this time: ${conflictingVenueNames.join(', ')}`
    };
  }

  return { conflict: false, message: '', conflictingVenueIds: [] as string[] };
};

/** Inserts one booking per venue per slot, all sharing a batch id. */
export const insertVenueBookings = async (
  client: any,
  params: {
    clubId: string;
    venues: Venue[];
    timeSlots: TimeSlot[];
    userId: string | null;
    expectedAttendees: number | null;
    batchId: string;
    eventId: string | null;
    issueFlag: string | null;
    permissionsLink: string | null;
    bookingName: string;
    statusFor: (venue: Venue) => 'approved' | 'pending';
  }
): Promise<any[]> => {
  const created: any[] = [];

  for (const slot of params.timeSlots) {
    for (const venue of params.venues) {
      const { rows } = await client.query(`
        INSERT INTO bookings (club_id, venue_id, start_time, end_time, status, user_id, expected_attendees, batch_id, event_id, issue_flag, permissions_link, booking_name)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
        RETURNING id, venue_id, start_time, end_time, status
      `, [
        params.clubId,
        venue.id,
        slot.startTime,
        slot.endTime,
        params.statusFor(venue),
        params.userId,
        params.expectedAttendees,
        params.batchId,
        params.eventId,
        params.issueFlag,
        params.permissionsLink,
        params.bookingName,
      ]);

      if (rows.length === 0) {
        throw new Error(`Failed to insert booking for venue ${venue.name}`);
      }
      created.push(rows[0]);
    }
  }

  return created;
};

/** Tells admins (in-app, email, socket) about bookings waiting for their approval. */
export const notifyPendingBookings = async (params: {
  bookings: any[];
  venues: Venue[];
  eventName: string;
  eventType: EventType;
  clubId: string;
  clubName: string;
  batchId: string;
}) => {
  const { bookings, venues, eventName, eventType, clubId, clubName, batchId } = params;
  const formatTime = (iso: string) => new Date(iso).toLocaleString('en-US', { timeZone: 'Asia/Kolkata' });

  const items = bookings.map((b) => ({
    venueName: venues.find((v) => v.id === b.venue_id)?.name ?? b.venue_id,
    eventName,
    startTime: formatTime(b.start_time),
    endTime: formatTime(b.end_time),
    clubName,
    eventType,
  }));

  await createBookingPendingNotifications(items);

  const adminEmail = process.env.APPROVAL_SMTP_USER;
  if (adminEmail) {
    const { sendPendingBookingEmailToAdmin } = await import('./email/index');
    await sendPendingBookingEmailToAdmin(adminEmail, items);
  }

  io.to('admin').emit('booking:pending', {
    eventName,
    clubName,
    venueNames: venues.map((v) => v.name).join(', '),
    batchId,
    clubId,
  });
};
