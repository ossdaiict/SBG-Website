import express from 'express';
import { cache, CACHE_KEYS, invalidateSettings } from '../cache';
import { db, withTransaction } from '../db';
import authMiddleware from '../middleware/auth';
import { DEFAULT_POLICY_RAW, invalidatePolicySettings, parseTimeToMinutes } from '../services/policySettings';
import { invalidateUserProfileCache } from './auth';

const router = express.Router();

const adminOnly = (req: express.Request, res: express.Response, next: express.NextFunction) => {
  if (req.user?.role !== 'admin') {
    return res.status(403).json({ error: 'Forbidden' });
  }
  return next();
};

// Get all settings (public or basic auth)
router.get('/', async (req, res) => {
  try {
    res.set('Cache-Control', 'no-store');
    const cachedSettings = cache.get<Record<string, string>>(CACHE_KEYS.settings);
    if (cachedSettings) {
      return res.json(cachedSettings);
    }

    const { rows } = await db.query('SELECT key, value FROM settings');
    const settings = rows.reduce((acc, row) => {
      acc[row.key] = row.value;
      return acc;
    }, {} as Record<string, string>);
    cache.set(CACHE_KEYS.settings, settings, 600);
    res.json(settings);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// Update settings (Admin only - middleware should be applied where mounted)
router.post('/', authMiddleware, adminOnly, async (req, res) => {
  const settings = req.body as Record<string, string>;
  
  if (!settings || typeof settings !== 'object') {
    return res.status(400).json({ error: 'Invalid settings payload' });
  }

  const timeKeys = [
    'policy_restricted_start_time',
    'policy_restricted_end_time',
    'policy_weekend_start_time',
    'policy_weekend_end_time',
  ] as const;

  for (const key of timeKeys) {
    if (key in settings && !/^([01]?\d|2[0-3]):([0-5]\d)$/.test(String(settings[key] ?? '').trim())) {
      return res.status(400).json({ error: `Invalid time format for ${key}. Expected HH:mm.` });
    }
  }

  const hasWeekdayUpdate = 'policy_restricted_start_time' in settings || 'policy_restricted_end_time' in settings;
  const hasWeekendUpdate = 'policy_weekend_start_time' in settings || 'policy_weekend_end_time' in settings;

  try {
    if (hasWeekdayUpdate || hasWeekendUpdate) {
      const { rows } = await db.query(
        'SELECT key, value FROM settings WHERE key = ANY($1::text[])',
        [[...timeKeys]]
      );
      const existing: Record<string, string> = {};
      for (const row of rows) existing[row.key] = row.value;

      if (hasWeekdayUpdate) {
        const wStart = settings.policy_restricted_start_time ?? existing.policy_restricted_start_time ?? DEFAULT_POLICY_RAW.policy_restricted_start_time;
        const wEnd = settings.policy_restricted_end_time ?? existing.policy_restricted_end_time ?? DEFAULT_POLICY_RAW.policy_restricted_end_time;
        if (parseTimeToMinutes(wStart, -1) > parseTimeToMinutes(wEnd, -1)) {
          return res.status(400).json({ error: 'Weekday start time cannot be after weekday end time.' });
        }
      }

      if (hasWeekendUpdate) {
        const wkStart = settings.policy_weekend_start_time ?? existing.policy_weekend_start_time ?? DEFAULT_POLICY_RAW.policy_weekend_start_time;
        const wkEnd = settings.policy_weekend_end_time ?? existing.policy_weekend_end_time ?? DEFAULT_POLICY_RAW.policy_weekend_end_time;
        if (parseTimeToMinutes(wkStart, -1) > parseTimeToMinutes(wkEnd, -1)) {
          return res.status(400).json({ error: 'Weekend start time cannot be after weekend end time.' });
        }
      }
    }

    await withTransaction(async (client) => {
      for (const [key, value] of Object.entries(settings)) {
        await client.query(
          'INSERT INTO settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value',
          [key, value]
        );
      }
    });
    invalidateUserProfileCache();
    invalidatePolicySettings();
    invalidateSettings();
    res.json({ success: true });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

export default router;
