import { db } from '../db';

/**
 * Auto-rejects pending events whose start has passed, along with their pending
 * venue requests (which could never be approved once the event is rejected).
 */
export const rejectExpiredPendingEvents = async () => {
  await db.query(`
    WITH expired AS (
      UPDATE events SET status = 'rejected'
      WHERE status = 'pending' AND date < NOW()
      RETURNING id
    )
    UPDATE bookings SET status = 'rejected'
    WHERE status = 'pending' AND event_id IN (SELECT id FROM expired)
  `);
};

/**
 * A venue may only be confirmed once its event is approved. Returns an error
 * message if any of the bookings belong to an unapproved event, otherwise null.
 * Inside a transaction, the events stay locked so their status can't change midway.
 */
export const getUnapprovedEventError = async (queryable: any, bookingIds: string[]): Promise<string | null> => {
  const { rows } = await queryable.query(
    `SELECT name, status FROM events
     WHERE id IN (SELECT event_id FROM bookings WHERE id = ANY($1::uuid[]))
     FOR SHARE`,
    [bookingIds]
  );
  const names = rows.filter((e: any) => e.status !== 'active').map((e: any) => `"${e.name}"`);
  if (names.length === 0) return null;
  return `Approve the event before its venue. Not approved yet: ${names.join(', ')}.`;
};
