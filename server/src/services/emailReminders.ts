import cron from 'node-cron';
import { db, dbProvider } from '../db';
import { getPolicySettings } from './policySettings';

export const startCronJobs = () => {
  // Run every day at 10:00 AM IST
  cron.schedule(
    '0 10 * * *',
    async () => {
      console.log('Running daily event report reminder check...');
      const client = await db.connect();
      try {
        await client.query('SET statement_timeout = 10000');
        const policy = await getPolicySettings();

        // Evaluate all dates in Asia/Kolkata (IST) so UTC containers never shift day boundaries
        const query = `
          WITH ist_events AS (
            SELECT
              e.id,
              e.name,
              c.email,
              (NOW() AT TIME ZONE 'Asia/Kolkata')::DATE AS today_ist,
              (COALESCE(e.end_date, e.date) AT TIME ZONE 'Asia/Kolkata')::DATE AS end_date_ist
            FROM events e
            JOIN clubs c ON e.club_id = c.id
            LEFT JOIN event_reports er ON e.id = er.event_id
            WHERE e.status = 'active'
              AND e.event_type IN ('open_all', 'co_curricular')
              AND e.report_exempt = false
              AND er.id IS NULL
          )
          SELECT
            id,
            name,
            email,
            (today_ist - end_date_ist) AS days_since_end,
            (
              (today_ist - end_date_ist) > $1
              OR (
                EXTRACT(DAY FROM today_ist) = 1
                AND end_date_ist < DATE_TRUNC('month', today_ist)::DATE
              )
            ) AS is_overdue
          FROM ist_events
          WHERE (today_ist - end_date_ist) = ANY($2::int[])
             OR (
               EXTRACT(DAY FROM today_ist) = 1
               AND end_date_ist < DATE_TRUNC('month', today_ist)::DATE
             )
        `;

        const { rows } = await client.query(query, [policy.reportDeadlineDays, policy.reportReminderDays]);
        const { sendEventReportReminderEmail } = await import('./email');

        for (const row of rows) {
          const daysSinceEnd = Number(row.days_since_end);
          const isOverdue = Boolean(row.is_overdue);
          const label = isOverdue ? 'overdue (deadline missed)' : 'reminder';

          console.log(`Sending ${label} email to ${row.email} for event ${row.name} (${daysSinceEnd} days since end)`);
          const result = await sendEventReportReminderEmail(row.email, row.name, {
            isOverdue,
            daysSinceEnd,
            eventId: row.id,
          });
          if (!result.sent) {
            console.error(`Failed to send ${label} email to ${row.email} for event ${row.name}:`, result.error || 'Unknown error');
          }
        }
      } catch (error) {
        console.error('Error running event report reminder cron:', error);
      } finally {
        client.release(true);
      }
    },
    { timezone: 'Asia/Kolkata' }
  );

  // Run every day at 2:00 AM IST to clean up old notifications
  cron.schedule(
    '0 2 * * *',
    async () => {
    console.log('Running daily notification cleanup...');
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
  }, { timezone: 'Asia/Kolkata' });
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
