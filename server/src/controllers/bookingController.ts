import type { Request, Response } from 'express';
// Swap Supabase for your database pool
import { db } from '../db';

import { randomUUID } from 'crypto';
import { io } from '../server';
import { checkPendingEventReports } from '../services/eventReportService';
import {
  computeIssueFlag,
  insertVenueBookings,
  isValidDate,
  lockVenues,
  MIN_DAYS_BY_EVENT,
  notifyPendingBookings,
  performVenueConflictCheck,
  validateTimeSlots,
  type EventType,
} from '../services/venueBooking';

type BookingRequestBody = {
  clubId: string;
  venueIds: string[];
  startTime: string;
  endTime: string;
  expectedAttendees?: number;
  event_id?: string;
  permissionsLink?: string;
  bookingMode?: 'event' | 'meet';
  bookingName?: string;
};



export const createBooking = async (req: Request, res: Response) => {
  const {
    clubId,
    venueIds,
    startTime: singleStartTime,
    endTime: singleEndTime,
    timeSlots: reqTimeSlots,
    expectedAttendees,
    event_id,
    permissionsLink,
    bookingMode = 'event',
    bookingName,
  } = req.body as Partial<BookingRequestBody & { venueIds: string[]; timeSlots?: {startTime: string, endTime: string}[] }>;

  let timeSlots = reqTimeSlots;
  if (!timeSlots) {
    if (singleStartTime && singleEndTime) {
      timeSlots = [{ startTime: singleStartTime, endTime: singleEndTime }];
    }
  }

  if (!clubId || !venueIds || !Array.isArray(venueIds) || venueIds.length === 0 || !timeSlots || timeSlots.length === 0 || !bookingName || bookingName.trim().length === 0) {
    return res.status(400).json({ error: 'Missing required fields. Booking Name is mandatory.' });
  }

  if (bookingMode === 'event' && !event_id) {
    return res.status(400).json({ error: 'Event selection is mandatory for formal events.' });
  }

  let eventName = bookingName.trim();
  let eventType: EventType = 'meet';

  if (bookingMode === 'event') {
    // Fetch event name, type, and status
    const { rows: fetchedEventRows } = await db.query(
      'SELECT name, event_type, status FROM events WHERE id = $1',
      [event_id]
    );

    if (fetchedEventRows.length === 0) {
      return res.status(404).json({ error: 'Selected event not found.' });
    }

    if (fetchedEventRows[0].status !== 'active') {
      return res.status(400).json({ error: 'Cannot link a booking to an unapproved event.' });
    }

    eventName = fetchedEventRows[0].name;
    eventType = fetchedEventRows[0].event_type as EventType;
  }

  if (!Object.keys(MIN_DAYS_BY_EVENT).includes(eventType)) {
    return res.status(400).json({ error: 'Invalid eventType' });
  }

  const slotError = validateTimeSlots(timeSlots);
  if (slotError) {
    return res.status(400).json({ error: slotError });
  }

  if (bookingMode === 'event' && event_id) {
    const { rows: eventRows } = await db.query(
      `SELECT COALESCE(e.end_date, e.date) as dynamic_end_date
       FROM events e
       WHERE e.id = $1`,
      [event_id]
    );
    if (eventRows.length > 0) {
      const eventDate = new Date(eventRows[0].dynamic_end_date);
      eventDate.setHours(0, 0, 0, 0);
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      if (eventDate < today) {
        return res.status(400).json({ error: 'Cannot create bookings for an event that has already concluded.' });
      }
    }
  }

  const issueFlag = computeIssueFlag(timeSlots, eventType);

  const client = await db.connect();
  try {
    await client.query('BEGIN');

    // Lock target venue rows to serialize concurrent booking requests for the same venue(s)
    const venues = await lockVenues(client, venueIds);

    if (venues.length !== venueIds.length) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'One or more venues not found' });
    }

    const { rows: clubRows } = await client.query(
      'SELECT id, group_category, name FROM clubs WHERE id = $1',
      [clubId]
    );
    const club = clubRows[0];

    if (!club) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Club not found' });
    }

    const { blocked, message: blockMessage } = await checkPendingEventReports(clubId);
    if (blocked) {
      await client.query('ROLLBACK');
      return res.status(403).json({ error: blockMessage });
    }

    if (!req.user) {
      await client.query('ROLLBACK');
      return res.status(401).json({ error: 'Unauthorized' });
    }

    if (req.user.role !== 'admin') {
      const { rows: requesterRows } = await client.query(
        'SELECT id FROM clubs WHERE email = $1',
        [req.user.email]
      );
      const requesterClub = requesterRows[0];

      if (!requesterClub) {
        await client.query('ROLLBACK');
        return res.status(403).json({ error: 'Unable to resolve your club ownership' });
      }

      if (requesterClub.id !== clubId) {
        await client.query('ROLLBACK');
        return res.status(403).json({ error: 'You are not allowed to create bookings for another club' });
      }
    }

    // IMPORTANT: performVenueConflictCheck() must always run AFTER the FOR UPDATE lock,
    // never before. The lock is what forces concurrent requests to wait, so
    // moving the conflict check earlier would silently reopen the race
    // condition this fix is meant to close.
    for (const slot of timeSlots) {
      const { conflict: venueConflict, message: venueMessage } = await performVenueConflictCheck(
        venueIds,
        slot.startTime,
        slot.endTime,
        undefined,
        client
      );
      if (venueConflict) {
        await client.query('ROLLBACK');
        return res.status(409).json({ error: venueMessage });
      }
    }

    const batchId = (req.body as any).batchId || randomUUID();
    const createdBookings = await insertVenueBookings(client, {
      clubId,
      venues,
      timeSlots,
      userId: req.user?.id || null,
      expectedAttendees: expectedAttendees || null,
      batchId,
      eventId: bookingMode === 'event' ? event_id! : null,
      issueFlag,
      permissionsLink: permissionsLink || null,
      bookingName: bookingName.trim(),
      statusFor: (venue) => (!issueFlag && venue.category === 'auto_approval' ? 'approved' : 'pending'),
    });

    await client.query('COMMIT');

    const pendingForEmail = createdBookings.filter((b) => b.status === 'pending');
    if (pendingForEmail.length > 0) {
      await notifyPendingBookings({
        bookings: pendingForEmail,
        venues,
        eventName,
        eventType,
        clubId,
        clubName: club.name,
        batchId,
      });
    }

    // Also emit for auto-approved bookings so they show up on the club's own dashboard and public calendar instantly
    const approvedBookings = createdBookings.filter((b) => b.status === 'approved');
    if (approvedBookings.length > 0) {
      io.to(`club:${clubId}`).emit('booking:status_changed', {
        bookingId: approvedBookings[0].id,
        status: 'approved',
        eventName,
        clubId,
      });
      io.emit('events:updated');

      const { sendBulkBookingProcessedEmail } = await import('../services/email');
      const clubEmailRows = await db.query('SELECT email FROM clubs WHERE id = $1', [clubId]);
      const clubEmail = clubEmailRows.rows[0]?.email;

      if (clubEmail) {
        const approvedVenues = approvedBookings.map((b) => {
          const venue = venues.find((v) => v.id === b.venue_id);
          return venue?.name || 'Venue';
        });

        const date = new Date(approvedBookings[0].start_time).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata' });
        const startStr = new Date(approvedBookings[0].start_time).toLocaleTimeString('en-IN', {
            timeZone: 'Asia/Kolkata',
            hour: '2-digit', minute: '2-digit' });
        const endStr = new Date(approvedBookings[0].end_time).toLocaleTimeString('en-IN', {
            timeZone: 'Asia/Kolkata',
            hour: '2-digit', minute: '2-digit' });

        await sendBulkBookingProcessedEmail(
          clubEmail,
          eventName,
          date,
          startStr,
          endStr,
          approvedVenues,
          []
        );
      }
    }

    return res.status(201).json(createdBookings);
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Create booking failed:', err);
    return res.status(500).json({ error: (err as Error).message });
  } finally {
    client.release();
  }
};

export const checkConflict = async (req: Request, res: Response) => {
  const clubId = (req.body.clubId || req.query.clubId) as string;
  let timeSlots = req.body.timeSlots;

  if (!timeSlots) {
    const startTime = (req.body.startTime || req.query.startTime) as string;
    const endTime = (req.body.endTime || req.query.endTime) as string;
    if (startTime && endTime) {
      timeSlots = [{ startTime, endTime }];
    }
  }

  if (typeof timeSlots === 'string') {
    try {
      timeSlots = JSON.parse(timeSlots);
    } catch (e) {}
  }

  const venueIdsInput = req.body.venueIds || req.query.venueIds;

  let finalVenueIds: string[] = [];
  if (venueIdsInput) {
    if (Array.isArray(venueIdsInput)) {
      finalVenueIds = venueIdsInput as string[];
    } else if (typeof venueIdsInput === 'string') {
      finalVenueIds = venueIdsInput.split(',');
    }
  }

  if (!clubId || !timeSlots || !Array.isArray(timeSlots) || timeSlots.length === 0) {
    return res.status(400).json({ error: 'Missing required fields' });
  }

  try {
    if (finalVenueIds.length > 0) {
      for (const slot of timeSlots) {
        const { conflict: venueConflict, message: venueMessage } = await performVenueConflictCheck(finalVenueIds, slot.startTime, slot.endTime);
        if (venueConflict) {
          return res.json({ hasConflict: true, message: venueMessage });
        }
      }
    }

    return res.json({ hasConflict: false, message: '' });
  } catch (err) {
    return res.status(500).json({ error: (err as Error).message });
  }
};


export const getBusyVenues = async (req: Request, res: Response) => {
  const startTime = req.query.startTime as string;
  const endTime = req.query.endTime as string;

  console.log('[getBusyVenues] Request:', { startTime, endTime });

  if (!startTime || !endTime) {
    return res.status(400).json({ error: 'startTime and endTime are required' });
  }

  try {
    const { rows: conflicts } = await db.query(`
      SELECT DISTINCT venue_id
      FROM bookings
      WHERE status != 'rejected'
        AND start_time < $1
        AND end_time > $2
    `, [endTime, startTime]);

    const busyVenueIds = conflicts.map((c: any) => c.venue_id);
    console.log('[getBusyVenues] Results:', busyVenueIds);

    return res.json(busyVenueIds);
  } catch (err) {
    console.error('[getBusyVenues] Unexpected Error:', err);
    return res.status(500).json({ error: (err as Error).message });
  }
};

export const updateBookingTimings = async (req: Request, res: Response) => {
  const { batchId } = req.params;
  const { startTime, endTime } = req.body;

  if (!startTime || !endTime) {
    return res.status(400).json({ error: 'startTime and endTime are required' });
  }
  if (!isValidDate(startTime) || !isValidDate(endTime)) {
    return res.status(400).json({ error: 'Invalid startTime or endTime' });
  }
  const start = new Date(startTime);
  const end = new Date(endTime);
  if (end <= start) {
    return res.status(400).json({ error: 'endTime must be after startTime' });
  }

  try {
    const clubResult = await db.query(
      'SELECT id FROM clubs WHERE email = $1 LIMIT 1',
      [req.user?.email]
    );

    if (clubResult.rows.length === 0) {
      return res.status(404).json({ error: 'Club not found for this account' });
    }
    const clubId = clubResult.rows[0].id;

    const bookingRes = await db.query(
      'SELECT id, venue_id, status, event_id FROM bookings WHERE (batch_id = $1 OR id = $1) AND club_id = $2',
      [batchId, clubId]
    );
    if (bookingRes.rows.length === 0) {
      return res.status(404).json({ error: 'Bookings not found or not owned by you' });
    }

    const bookingIds = bookingRes.rows.map((b: any) => b.id);
    const venueIds = bookingRes.rows.map((b: any) => b.venue_id);
    const eventId = bookingRes.rows[0].event_id;

    // Fetch event type — for meets (no event_id), it's implicitly closed_club
    let eventType: EventType | null = null;
    let eventApproved = true;
    if (!eventId) {
      eventType = 'closed_club';
    } else if (eventId) {
      const { rows: eventRows } = await db.query('SELECT event_type, status FROM events WHERE id = $1', [eventId]);
      if (eventRows.length > 0) {
        eventType = eventRows[0].event_type as EventType;
        eventApproved = eventRows[0].status === 'active';
      }
    }

    if (!eventType || !Object.keys(MIN_DAYS_BY_EVENT).includes(eventType)) {
      return res.status(400).json({ error: 'Invalid or missing event type for booking' });
    }

    // Constraint evaluation
    const issueFlag = computeIssueFlag([{ startTime, endTime }], eventType);

    // Same fix applied here: this endpoint has the identical check-then-write
    // shape (performVenueConflictCheck, then separate UPDATE queries), so it
    // gets the same transaction + row-lock treatment to avoid a concurrent
    // update racing past the conflict check.
    const client = await db.connect();
    try {
      await client.query('BEGIN');

      // IMPORTANT: performVenueConflictCheck() must always run AFTER this lock,
      // never before — see the same note in createBooking().
      await client.query(
        'SELECT id FROM venues WHERE id = ANY($1::uuid[]) ORDER BY id FOR UPDATE',
        [venueIds]
      );

      const { conflict, message } = await performVenueConflictCheck(
        venueIds,
        startTime,
        endTime,
        bookingIds,
        client
      );
      if (conflict) {
        await client.query('ROLLBACK');
        return res.status(409).json({ error: message });
      }

      const { rows: venues } = await client.query('SELECT id, category FROM venues WHERE id = ANY($1::uuid[])', [venueIds]);

      for (const booking of bookingRes.rows) {
        let newStatus = 'pending';
        const venue = venues.find((v: any) => v.id === booking.venue_id);

        if (issueFlag || !eventApproved) {
          newStatus = 'pending';
        } else if (venue && venue.category === 'auto_approval') {
          newStatus = 'approved';
        } else {
          newStatus = 'pending';
        }

        await client.query(`
          UPDATE bookings
          SET start_time = $1, end_time = $2, status = $3, issue_flag = $4
          WHERE id = $5
        `, [startTime, endTime, newStatus, issueFlag, booking.id]);
      }

      await client.query('COMMIT');
    } catch (txErr) {
      await client.query('ROLLBACK');
      throw txErr;
    } finally {
      client.release();
    }

    io.emit('events:updated');

    return res.json({ success: true });
  } catch (err: any) {
    console.error('Update timings failed:', err);
    return res.status(500).json({ error: err.message });
  }
};