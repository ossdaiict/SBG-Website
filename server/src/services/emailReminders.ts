import cron from 'node-cron';
import { db, dbProvider } from '../db';

export const startCronJobs = () => {
  // Run every day at 10:00 AM
  cron.schedule('0 10 * * *', async () => {
    console.log('Running daily event report reminder check...');
    try {
      // Send reminder if:
      // 1. Exactly 7 days have passed since the event ended, OR
      // 2. It's the 1st day of a new month and the event ended in a prior month
      const query = `
        SELECT e.name, c.email
        FROM events e
        JOIN clubs c ON e.club_id = c.id
        LEFT JOIN event_reports er ON e.id = er.event_id
        WHERE e.status = 'active'
          AND e.event_type IN ('open_all', 'co_curricular')
          AND e.report_exempt = false
          AND er.id IS NULL
          AND (
            -- Condition 1: Exactly 3, 7, 10, or 15 days after the event ended
            CURRENT_DATE IN (
              (COALESCE(e.end_date, e.date) + INTERVAL '3 days')::DATE,
              (COALESCE(e.end_date, e.date) + INTERVAL '7 days')::DATE,
              (COALESCE(e.end_date, e.date) + INTERVAL '10 days')::DATE,
              (COALESCE(e.end_date, e.date) + INTERVAL '15 days')::DATE
            )
            OR
            -- Condition 2: First day of the new month, event ended in a previous month
            (
              EXTRACT(DAY FROM CURRENT_DATE) = 1
              AND COALESCE(e.end_date, e.date) < DATE_TRUNC('month', CURRENT_DATE)
            )
          )
      `;

      const { rows } = await db.query(query);

      for (const row of rows) {
        // Send email to club
        console.log(`Sending reminder email to ${row.email} for event ${row.name}`);
        
        // Dynamic import to avoid circular dependencies if any, though regular import is fine too.
        const { sendEventReportReminderEmail } = await import('./email');
        await sendEventReportReminderEmail(row.email, row.name);
      }
    } catch (error) {
      console.error('Error running event report reminder cron:', error);
    }
  });

  // Run every day at 2:00 AM to clean up old notifications and committee updates (> 1 year)
  cron.schedule('0 2 * * *', async () => {
    console.log('Running daily notification and committee updates cleanup...');
    const client = await db.connect();
    try {
      await client.query('SET statement_timeout = 10000');
      const result = await client.query(`
        DELETE FROM notifications 
        WHERE created_at < CURRENT_TIMESTAMP - INTERVAL '7 days'
      `);
      console.log(`Deleted ${result.rowCount} notifications older than 7 days.`);

      const updatesResult = await client.query(`
        DELETE FROM public.committee_updates
        WHERE created_at < CURRENT_TIMESTAMP - INTERVAL '1 year'
      `);
      console.log(`Deleted ${updatesResult.rowCount} committee updates older than 1 year.`);
    } catch (error) {
      console.error('Error cleaning up old notifications or committee updates:', error);
    } finally {
      client.release(true); // Destroy socket so it never sits idle
    }
  });
  // Run every 2 hours on Neon (to allow auto-suspend), or every 15 minutes on other providers
  const autoRejectSchedule = dbProvider === 'neon' ? '0 */2 * * *' : '*/15 * * * *';
  cron.schedule(autoRejectSchedule, async () => {
    console.log('Running auto-reject for past pending requests...');
    const client = await db.connect();
    try {
      // Run both auto-rejects in a single roundtrip with a strict 5s statement timeout
      await client.query('SET statement_timeout = 5000');
      
      const result = await client.query(`
        WITH rejected_b AS (
          UPDATE bookings
          SET status = 'rejected'
          WHERE status = 'pending' AND end_time < CURRENT_TIMESTAMP
          RETURNING 1
        ),
        rejected_e AS (
          UPDATE events
          SET status = 'rejected'
          WHERE status = 'pending' AND COALESCE(end_date, date) < CURRENT_TIMESTAMP
          RETURNING 1
        )
        SELECT 
          (SELECT count(*) FROM rejected_b) AS bookings_count,
          (SELECT count(*) FROM rejected_e) AS events_count;
      `);

      const { bookings_count, events_count } = result.rows[0] || {};
      if (Number(bookings_count) > 0 || Number(events_count) > 0) {
        console.log(`Auto-rejected ${bookings_count} past bookings and ${events_count} past events.`);
      }
    } catch (error) {
      console.error('Error running auto-reject cron:', error);
    } finally {
      // Explicitly release client back to pool (or destroy it if broken)
      client.release(true); // passing true forces destroy so no stale/idle connection lingers in pool
    }
  });
};
