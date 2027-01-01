import { db } from '../db';
import { io } from '../server';
import { createBookingPendingNotifications } from './notification';

export type EventType = 'co_curricular' | 'open_all' | 'closed_club' | 'meet';

export type TimeSlot = { startTime: string; endTime: string };

type Venue = { id: string; name: string; category: string; capacity: number | null };

export const MIN_DAYS_BY_EVENT: Record<EventType, number> = {
  co_curricular: 14,
  open_all: 20,
  closed_club: 0,
  meet: 0,
};

export const isValidDate = (value: string) => {
  const date = new Date(value);
  return !Number.isNaN(date.getTime());
};

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
const RESTRICTED_START_MINUTES = 8 * 60; // 8:00 AM
const RESTRICTED_END_MINUTES = 19 * 60; // 7:00 PM

const violatesRestrictedWeekdayHours = (startUtc: Date, endUtc: Date) => {
  const startIst = new Date(startUtc.getTime() + IST_OFFSET_MS);
  const endIst = new Date(endUtc.getTime() + IST_OFFSET_MS);

  const cursor = new Date(startIst);
  cursor.setUTCHours(0, 0, 0, 0);

  const lastDay = new Date(endIst);
  lastDay.setUTCHours(0, 0, 0, 0);

  while (cursor <= lastDay) {
    const dayOfWeek = cursor.getUTCDay();
    const isWeekday = dayOfWeek >= 1 && dayOfWeek <= 5;

    if (isWeekday) {
      const dayStart = new Date(cursor);
      const dayEnd = new Date(cursor);
      dayEnd.setUTCDate(dayEnd.getUTCDate() + 1);

      const segmentStart = startIst > dayStart ? startIst : dayStart;
      const segmentEnd = endIst < dayEnd ? endIst : dayEnd;

      if (segmentEnd > segmentStart) {
        const segmentStartMinutes = (segmentStart.getTime() - dayStart.getTime()) / 60000;
        const segmentEndMinutes = (segmentEnd.getTime() - dayStart.getTime()) / 60000;

        const overlapsRestrictedHours =
          segmentStartMinutes < RESTRICTED_END_MINUTES &&
          segmentEndMinutes > RESTRICTED_START_MINUTES;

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

/** Describes which venue rules a request breaks (restricted hours, short notice), or null if none. */
export const computeIssueFlag = (timeSlots: TimeSlot[], eventType: EventType): string | null => {
  const issues: string[] = [];

  if (timeSlots.some(slot => violatesRestrictedWeekdayHours(new Date(slot.startTime), new Date(slot.endTime)))) {
    issues.push('Violates restricted weekday hours (8:00 AM - 7:00 PM IST)');
  }

  const earliestStart = Math.min(...timeSlots.map(slot => new Date(slot.startTime).getTime()));
  const daysGap = (earliestStart - Date.now()) / (1000 * 60 * 60 * 24);
  const requiredDays = MIN_DAYS_BY_EVENT[eventType];
  if (daysGap < requiredDays) {
    issues.push(`Short notice booking (${Math.floor(daysGap)} days advance). Requires ${requiredDays} days advance notice.`);
  }

  return issues.length > 0 ? issues.join(' | ') : null;
};

/**
 * Locks the venue rows so concurrent requests for the same venue are serialized.
 * Must run inside a transaction, and always BEFORE performVenueConflictCheck().
 */
export const lockVenues = async (client: any, venueIds: string[]): Promise<Venue[]> => {
  const { rows } = await client.query(
    'SELECT id, category, capacity, name FROM venues WHERE id = ANY($1::uuid[]) ORDER BY id FOR UPDATE',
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
  client?: any
) => {
  if (!venueIds || venueIds.length === 0) return { conflict: false, message: '' };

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
  const dbClient = client || db;
  const { rows: conflicts } = await dbClient.query(query, params);

  if (conflicts.length > 0) {
    // Get unique venue names that have conflicts
    const conflictingVenueNames = [...new Set(conflicts.map((c: any) => `${c.venue_name || 'Unknown Venue'} (by ${c.club_name || 'Unknown Club'})`))];
    return {
      conflict: true,
      message: `Conflict: The following venues are already booked during this time: ${conflictingVenueNames.join(', ')}`
    };
  }

  return { conflict: false, message: '' };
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
    bookingType: 'event' | 'meet';
    statusFor: (venue: Venue) => 'approved' | 'pending';
  }
): Promise<any[]> => {
  const created: any[] = [];

  for (const slot of params.timeSlots) {
    for (const venue of params.venues) {
      const { rows } = await client.query(`
        INSERT INTO bookings (club_id, venue_id, start_time, end_time, status, user_id, expected_attendees, batch_id, event_id, issue_flag, permissions_link, booking_name, booking_type)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
        RETURNING *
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
        params.bookingType,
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
