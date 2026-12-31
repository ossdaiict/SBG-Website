import express from 'express';
import { db } from '../db';
import authMiddleware from '../middleware/auth';
import { io } from '../server';
import { getClubForUser } from '../utils/clubAuth';
import { classifyUpdateAttachment } from '../utils/validation';

const router = express.Router();

const MAX_TITLE_LENGTH = 200;
const MAX_CONTENT_LENGTH = 10000;
const MAX_ATTACHMENT_URL_LENGTH = 4 * 1024 * 1024; // ~3 MB file encoded in base64
const MAX_ATTACHMENT_NAME_LENGTH = 255;

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isCommitteeClub(club: { organization_type?: string | null; name?: string | null }): boolean {
  if (club.organization_type?.toLowerCase() === 'committee') return true;
  if (club.name?.toLowerCase().includes('committee')) return true;
  return false;
}

function normalizeAttachment(body: Record<string, unknown>): {
  error?: string;
  attachmentUrl: string | null;
  attachmentName: string | null;
  attachmentType: 'image' | 'file' | null;
} {
  const rawUrl = typeof body.attachment_url === 'string' ? body.attachment_url.trim() : '';
  const rawName = typeof body.attachment_name === 'string' ? body.attachment_name.trim() : '';
  const requestedType =
    body.attachment_type === 'image' || body.attachment_type === 'file' ? body.attachment_type : null;

  if (!rawUrl) {
    return { attachmentUrl: null, attachmentName: null, attachmentType: null };
  }

  if (rawUrl.length > MAX_ATTACHMENT_URL_LENGTH) {
    return {
      error: 'Attachment is too large. Please keep uploaded files under 3 MB or use an external link.',
      attachmentUrl: null,
      attachmentName: null,
      attachmentType: null,
    };
  }

  const check = classifyUpdateAttachment(rawUrl);
  if (!check.valid) {
    return {
      error: 'Attachment must be a valid http(s) URL, raster image (PNG/JPEG/WebP/GIF), or PDF file.',
      attachmentUrl: null,
      attachmentName: null,
      attachmentType: null,
    };
  }

  // Respect explicit 'image'/'file' hint only for http(s) URLs; data URIs are typed strictly by MIME.
  const isDataUri = rawUrl.toLowerCase().startsWith('data:');
  const attachmentType: 'image' | 'file' = isDataUri ? check.type : requestedType || check.type;
  const attachmentName = rawName ? rawName.slice(0, MAX_ATTACHMENT_NAME_LENGTH) : null;

  return { attachmentUrl: rawUrl, attachmentName, attachmentType };
}

function getTenureLabel(date: Date = new Date()): string {
  // Compute using IST (UTC+5:30) to stay consistent with portal timestamps and academic calendar.
  const istMs = date.getTime() + 5.5 * 60 * 60 * 1000;
  const ist = new Date(istMs);
  const year = ist.getUTCFullYear();
  const month = ist.getUTCMonth() + 1; // 1-12

  if (month <= 6) {
    return `AY ${year - 1}-${String(year).slice(-2)} (Jan-Jun)`;
  }
  return `AY ${year}-${String(year + 1).slice(-2)} (Jul-Dec)`;
}

const SELECT_UPDATE_SQL = `
  SELECT
    cu.id,
    cu.club_id,
    c.name AS committee_name,
    c.logo_url AS committee_logo_url,
    c.logo_bg AS committee_logo_bg,
    cu.title,
    cu.content,
    cu.attachment_url,
    cu.attachment_name,
    cu.attachment_type,
    cu.tenure_label,
    cu.created_by,
    cu.created_at,
    cu.updated_at
  FROM public.committee_updates cu
  JOIN public.clubs c ON c.id = cu.club_id
`;

/** Public list of committees that can be filtered on the student updates page */
router.get('/committees', async (_req, res) => {
  try {
    const { rows } = await db.query(
      `SELECT DISTINCT c.id, c.name, c.logo_url, c.logo_bg, c.organization_type
       FROM public.clubs c
       LEFT JOIN public.committee_updates cu ON cu.club_id = c.id AND cu.is_active = true
       WHERE LOWER(c.organization_type) = 'committee'
          OR LOWER(c.name) LIKE '%committee%'
          OR cu.id IS NOT NULL
       ORDER BY c.name ASC`
    );
    return res.json(rows);
  } catch (err: unknown) {
    console.error('List committees for updates error:', err);
    return res.status(500).json({ error: 'Failed to load committees' });
  }
});

/** Admin tenure analytics endpoint: update counts per committee and tenure (includes soft-deleted count) */
router.get('/stats', authMiddleware, async (req, res) => {
  try {
    if (req.user?.role !== 'admin') {
      return res.status(403).json({ error: 'Only admins can view committee update analytics' });
    }

    const { rows } = await db.query(
      `SELECT
         c.id AS club_id,
         c.name AS committee_name,
         cu.tenure_label,
         COUNT(*) FILTER (WHERE cu.is_active = true)::int AS active_updates,
         COUNT(*) FILTER (WHERE cu.is_active = false)::int AS removed_updates,
         COUNT(*)::int AS total_updates,
         MAX(cu.created_at) AS latest_update_at
       FROM public.committee_updates cu
       JOIN public.clubs c ON c.id = cu.club_id
       GROUP BY c.id, c.name, cu.tenure_label
       ORDER BY cu.tenure_label DESC NULLS LAST, active_updates DESC, c.name ASC`
    );
    return res.json(rows);
  } catch (err: unknown) {
    console.error('Committee updates stats error:', err);
    return res.status(500).json({ error: 'Failed to load committee update statistics' });
  }
});

/** Public feed of committee updates (latest first) */
router.get('/', async (req, res) => {
  try {
    const committeeId = typeof req.query.committeeId === 'string' ? req.query.committeeId.trim() : '';
    const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
    const limitParam = Number(req.query.limit);
    const limit = Number.isFinite(limitParam) && limitParam > 0 ? Math.min(Math.floor(limitParam), 100) : 50;

    const conditions: string[] = ['cu.is_active = true'];
    const params: unknown[] = [];

    if (committeeId) {
      if (!UUID_REGEX.test(committeeId)) {
        return res.status(400).json({ error: 'Invalid committeeId' });
      }
      params.push(committeeId);
      conditions.push(`cu.club_id = $${params.length}`);
    }

    if (search) {
      params.push(`%${search}%`);
      conditions.push(`(cu.title ILIKE $${params.length} OR cu.content ILIKE $${params.length} OR c.name ILIKE $${params.length})`);
    }

    params.push(limit);
    const whereClause = `WHERE ${conditions.join(' AND ')}`;

    const { rows } = await db.query(
      `${SELECT_UPDATE_SQL}
       ${whereClause}
       ORDER BY cu.created_at DESC
       LIMIT $${params.length}`,
      params
    );

    return res.json(rows);
  } catch (err: unknown) {
    console.error('List committee updates error:', err);
    return res.status(500).json({ error: 'Failed to fetch committee updates' });
  }
});

/** Authenticated list for managing updates (committees see their own, admins see all) */
router.get('/manage', authMiddleware, async (req, res) => {
  try {
    if (req.user?.role === 'admin') {
      const { rows } = await db.query(
        `${SELECT_UPDATE_SQL} WHERE cu.is_active = true ORDER BY cu.created_at DESC`
      );
      return res.json(rows);
    }

    if (req.user?.role === 'club') {
      const club = await getClubForUser(req);
      if (!club) {
        return res.status(404).json({ error: 'Committee account not found' });
      }
      if (!isCommitteeClub(club)) {
        return res.status(403).json({ error: 'Only committee accounts can manage committee updates' });
      }
      const { rows } = await db.query(
        `${SELECT_UPDATE_SQL} WHERE cu.club_id = $1 AND cu.is_active = true ORDER BY cu.created_at DESC`,
        [club.id]
      );
      return res.json(rows);
    }

    return res.status(403).json({ error: 'Forbidden' });
  } catch (err: unknown) {
    console.error('Manage committee updates list error:', err);
    return res.status(500).json({ error: 'Failed to load committee updates' });
  }
});

/** Publish a new committee update */
router.post('/', authMiddleware, async (req, res) => {
  try {
    let clubId: string;

    if (req.user?.role === 'admin') {
      const bodyClubId = typeof req.body?.club_id === 'string' ? req.body.club_id.trim() : '';
      if (!bodyClubId || !UUID_REGEX.test(bodyClubId)) {
        return res.status(400).json({ error: 'Please select a valid committee' });
      }
      const { rows: clubRows } = await db.query(
        'SELECT id FROM public.clubs WHERE id = $1 LIMIT 1',
        [bodyClubId]
      );
      if (clubRows.length === 0) {
        return res.status(404).json({ error: 'Selected committee not found' });
      }
      clubId = bodyClubId;
    } else if (req.user?.role === 'club') {
      const club = await getClubForUser(req);
      if (!club) {
        return res.status(404).json({ error: 'Committee account not found' });
      }
      if (!isCommitteeClub(club)) {
        return res.status(403).json({ error: 'Only committee accounts can publish committee updates' });
      }
      clubId = club.id;
    } else {
      return res.status(403).json({ error: 'Forbidden' });
    }

    const title = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
    const content = typeof req.body?.content === 'string' ? req.body.content.trim() : '';

    if (!title) {
      return res.status(400).json({ error: 'Title is required' });
    }
    if (title.length > MAX_TITLE_LENGTH) {
      return res.status(400).json({ error: `Title must be ${MAX_TITLE_LENGTH} characters or fewer` });
    }
    if (!content) {
      return res.status(400).json({ error: 'Update content is required' });
    }
    if (content.length > MAX_CONTENT_LENGTH) {
      return res.status(400).json({ error: `Update content must be ${MAX_CONTENT_LENGTH} characters or fewer` });
    }

    const attachment = normalizeAttachment(req.body || {});
    if (attachment.error) {
      return res.status(400).json({ error: attachment.error });
    }

    const tenureLabel = getTenureLabel(new Date());

    const { rows: inserted } = await db.query(
      `INSERT INTO public.committee_updates
         (club_id, title, content, attachment_url, attachment_name, attachment_type, tenure_label, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       RETURNING id`,
      [
        clubId,
        title,
        content,
        attachment.attachmentUrl,
        attachment.attachmentName,
        attachment.attachmentType,
        tenureLabel,
        req.user.id,
      ]
    );

    const { rows } = await db.query(`${SELECT_UPDATE_SQL} WHERE cu.id = $1`, [inserted[0].id]);
    const created = rows[0];

    await writeUpdateLog({
      updateId: created.id,
      clubId,
      action: 'created',
      actedBy: req.user.id || null,
      actedByEmail: req.user.email || null,
      actedByRole: req.user.role || null,
      previousData: null,
      newData: {
        title: created.title,
        content: created.content,
        attachment_url: created.attachment_url,
        attachment_name: created.attachment_name,
        attachment_type: created.attachment_type,
      },
    });

    io.emit('committee_updates:updated', { action: 'created', id: created.id, clubId });

    return res.status(201).json(created);
  } catch (err: unknown) {
    console.error('Create committee update error:', err);
    return res.status(500).json({ error: 'Failed to publish committee update' });
  }
});

async function writeUpdateLog(params: {
  updateId: string;
  clubId: string;
  action: 'created' | 'edited' | 'deleted';
  actedBy: string | null;
  actedByEmail: string | null;
  actedByRole: string | null;
  previousData?: Record<string, unknown> | null;
  newData?: Record<string, unknown> | null;
}) {
  await db.query(
    `INSERT INTO public.committee_update_logs
       (update_id, club_id, action, acted_by, acted_by_email, acted_by_role, previous_data, new_data)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [
      params.updateId,
      params.clubId,
      params.action,
      params.actedBy,
      params.actedByEmail,
      params.actedByRole,
      params.previousData ? JSON.stringify(params.previousData) : null,
      params.newData ? JSON.stringify(params.newData) : null,
    ]
  );
}

/** Audit log history for a specific committee update (admin: any, committee: own) */
router.get('/:id/logs', authMiddleware, async (req, res) => {
  try {
    const id = req.params.id;
    if (!UUID_REGEX.test(id)) {
      return res.status(400).json({ error: 'Invalid update id' });
    }

    const { rows: updateRows } = await db.query(
      'SELECT id, club_id FROM public.committee_updates WHERE id = $1 LIMIT 1',
      [id]
    );
    if (updateRows.length === 0) {
      return res.status(404).json({ error: 'Committee update not found' });
    }

    if (req.user?.role === 'club') {
      const club = await getClubForUser(req);
      if (!club || !isCommitteeClub(club) || club.id !== updateRows[0].club_id) {
        return res.status(403).json({ error: 'You can only view edit history for your own committee updates' });
      }
    } else if (req.user?.role !== 'admin') {
      return res.status(403).json({ error: 'Forbidden' });
    }

    const { rows } = await db.query(
      `SELECT id, update_id, club_id, action, acted_by, acted_by_email, acted_by_role, previous_data, new_data, created_at
       FROM public.committee_update_logs
       WHERE update_id = $1
       ORDER BY created_at DESC`,
      [id]
    );
    return res.json(rows);
  } catch (err: unknown) {
    console.error('Get committee update logs error:', err);
    return res.status(500).json({ error: 'Failed to load committee update logs' });
  }
});

/** Edit an existing committee update */
router.put('/:id', authMiddleware, async (req, res) => {
  try {
    const id = req.params.id;
    if (!UUID_REGEX.test(id)) {
      return res.status(400).json({ error: 'Invalid update id' });
    }

    const { rows: existingRows } = await db.query(
      'SELECT id, club_id, title, content, attachment_url, attachment_name, attachment_type FROM public.committee_updates WHERE id = $1 AND is_active = true LIMIT 1',
      [id]
    );
    if (existingRows.length === 0) {
      return res.status(404).json({ error: 'Committee update not found' });
    }

    const existing = existingRows[0];
    if (req.user?.role === 'club') {
      const club = await getClubForUser(req);
      if (!club || !isCommitteeClub(club) || club.id !== existing.club_id) {
        return res.status(403).json({ error: 'You can only edit your own committee updates' });
      }
    } else if (req.user?.role !== 'admin') {
      return res.status(403).json({ error: 'Forbidden' });
    }

    const title = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
    const content = typeof req.body?.content === 'string' ? req.body.content.trim() : '';

    if (!title) {
      return res.status(400).json({ error: 'Title is required' });
    }
    if (title.length > MAX_TITLE_LENGTH) {
      return res.status(400).json({ error: `Title must be ${MAX_TITLE_LENGTH} characters or fewer` });
    }
    if (!content) {
      return res.status(400).json({ error: 'Update content is required' });
    }
    if (content.length > MAX_CONTENT_LENGTH) {
      return res.status(400).json({ error: `Update content must be ${MAX_CONTENT_LENGTH} characters or fewer` });
    }

    const attachment = normalizeAttachment(req.body || {});
    if (attachment.error) {
      return res.status(400).json({ error: attachment.error });
    }

    await db.query(
      `UPDATE public.committee_updates
       SET title = $1,
           content = $2,
           attachment_url = $3,
           attachment_name = $4,
           attachment_type = $5,
           updated_at = NOW()
       WHERE id = $6`,
      [
        title,
        content,
        attachment.attachmentUrl,
        attachment.attachmentName,
        attachment.attachmentType,
        id,
      ]
    );

    const { rows } = await db.query(`${SELECT_UPDATE_SQL} WHERE cu.id = $1`, [id]);
    const updated = rows[0];

    await writeUpdateLog({
      updateId: id,
      clubId: existing.club_id,
      action: 'edited',
      actedBy: req.user?.id || null,
      actedByEmail: req.user?.email || null,
      actedByRole: req.user?.role || null,
      previousData: {
        title: existing.title,
        content: existing.content,
        attachment_url: existing.attachment_url,
        attachment_name: existing.attachment_name,
        attachment_type: existing.attachment_type,
      },
      newData: {
        title: updated.title,
        content: updated.content,
        attachment_url: updated.attachment_url,
        attachment_name: updated.attachment_name,
        attachment_type: updated.attachment_type,
      },
    });

    io.emit('committee_updates:updated', { action: 'updated', id: updated.id, clubId: updated.club_id });

    return res.json(updated);
  } catch (err: unknown) {
    console.error('Update committee update error:', err);
    return res.status(500).json({ error: 'Failed to update committee update' });
  }
});

/** Delete a committee update */
router.delete('/:id', authMiddleware, async (req, res) => {
  try {
    const id = req.params.id;
    if (!UUID_REGEX.test(id)) {
      return res.status(400).json({ error: 'Invalid update id' });
    }

    const { rows: existingRows } = await db.query(
      'SELECT id, club_id, title, content, attachment_url, attachment_name, attachment_type FROM public.committee_updates WHERE id = $1 AND is_active = true LIMIT 1',
      [id]
    );
    if (existingRows.length === 0) {
      return res.status(404).json({ error: 'Committee update not found' });
    }

    const existing = existingRows[0];
    if (req.user?.role === 'club') {
      const club = await getClubForUser(req);
      if (!club || !isCommitteeClub(club) || club.id !== existing.club_id) {
        return res.status(403).json({ error: 'You can only delete your own committee updates' });
      }
    } else if (req.user?.role !== 'admin') {
      return res.status(403).json({ error: 'Forbidden' });
    }

    // Soft-delete so full tenure history remains preserved in the database for analysis.
    await db.query(
      'UPDATE public.committee_updates SET is_active = false, deleted_at = NOW(), updated_at = NOW() WHERE id = $1',
      [id]
    );

    await writeUpdateLog({
      updateId: id,
      clubId: existing.club_id,
      action: 'deleted',
      actedBy: req.user?.id || null,
      actedByEmail: req.user?.email || null,
      actedByRole: req.user?.role || null,
      previousData: {
        title: existing.title,
        content: existing.content,
        attachment_url: existing.attachment_url,
        attachment_name: existing.attachment_name,
        attachment_type: existing.attachment_type,
      },
      newData: null,
    });

    io.emit('committee_updates:updated', { action: 'deleted', id, clubId: existing.club_id });

    return res.json({ success: true });
  } catch (err: unknown) {
    console.error('Delete committee update error:', err);
    return res.status(500).json({ error: 'Failed to delete committee update' });
  }
});

export default router;
