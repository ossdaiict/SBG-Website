import bcrypt from 'bcryptjs';
import { randomUUID } from 'crypto';
import express from 'express';
import rateLimit from 'express-rate-limit';
import NodeCache from 'node-cache';
import { isOfficialCommitteeEmail, normalizeEmail, OFFICIAL_EMAIL_DOMAIN } from '../constants/officialEmails';
import { db, withTransaction } from '../db';
import authMiddleware, { adminOnly } from '../middleware/auth';
import { sendPasswordResetEmail } from '../services/email';
import { signUserToken, verifyUserToken } from '../utils/jwt';

const router = express.Router();
const userProfileCache = new NodeCache({ stdTTL: 60, checkperiod: 60 });

const MIN_PASSWORD_LENGTH = 8;

const cookieOptions = {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: (process.env.NODE_ENV === 'production' ? 'none' : 'lax') as 'none' | 'lax',
    path: '/',
    maxAge: 7 * 24 * 60 * 60 * 1000,
};

const clearCookieOptions = {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: (process.env.NODE_ENV === 'production' ? 'none' : 'lax') as 'none' | 'lax',
    path: '/',
};

const ACCOUNTS_COOKIE = 'sbg_accounts';
const MAX_STORED_ACCOUNTS = 8;
const accountsCookieOptions = { ...cookieOptions, path: '/api/auth' };
const clearAccountsCookieOptions = { ...clearCookieOptions, path: '/api/auth' };

export function invalidateUserProfileCache(userId?: string) {
    if (userId) {
        userProfileCache.del(userId);
    } else {
        userProfileCache.flushAll();
    }
}

type AccountTokenMap = Record<string, string>;

function readVerifiedAccountTokens(req: express.Request): AccountTokenMap {
    const raw = req.cookies?.[ACCOUNTS_COOKIE];
    const verified: AccountTokenMap = {};
    if (typeof raw === 'string' && raw) {
        try {
            const parsed = JSON.parse(raw) as unknown;
            if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
                for (const [uid, tok] of Object.entries(parsed as Record<string, unknown>)) {
                    if (typeof tok !== 'string' || !tok) continue;
                    try {
                        const decoded = verifyUserToken(tok);
                        if (decoded?.sub === uid) {
                            verified[uid] = tok;
                        }
                    } catch {
                        // Drop expired or invalid tokens
                    }
                }
            }
        } catch {
            // Ignore malformed cookie
        }
    }

    // Also include the currently active jwt_token if valid and not yet in the map
    const activeToken = req.cookies?.jwt_token;
    if (typeof activeToken === 'string' && activeToken) {
        try {
            const decoded = verifyUserToken(activeToken);
            if (decoded?.sub && !verified[decoded.sub]) {
                verified[decoded.sub] = activeToken;
            }
        } catch {
            // Ignore
        }
    }

    return verified;
}

function writeAccountTokens(res: express.Response, tokens: AccountTokenMap) {
    // Clear any legacy path:'/' sbg_accounts cookie so browsers don't send both
    res.clearCookie(ACCOUNTS_COOKIE, clearCookieOptions);
    const entries = Object.entries(tokens).slice(-MAX_STORED_ACCOUNTS);
    if (entries.length === 0) {
        res.clearCookie(ACCOUNTS_COOKIE, clearAccountsCookieOptions);
        return;
    }
    res.cookie(ACCOUNTS_COOKIE, JSON.stringify(Object.fromEntries(entries)), accountsCookieOptions);
}

async function buildUserProfile(userId: string, autoCreate = false) {
    if (!autoCreate) {
        const cached = userProfileCache.get<Record<string, any>>(userId);
        if (cached) return cached;
    }

    const profileQuery = `
        SELECT p.*,
               c.id AS club_id,
               c.name AS club_name,
               c.group_category,
               c.logo_url,
               c.logo_bg,
               c.organization_type
        FROM profiles p
        LEFT JOIN clubs c ON p.role = 'club' AND c.email = p.email
        WHERE p.id = $1
        LIMIT 1
    `;

    let profileRes = await db.query(profileQuery, [userId]);
    let profile = profileRes.rows[0];

    if (!profile) {
        if (!autoCreate) return null;

        const authUserRes = await db.query('SELECT email FROM auth.users WHERE id = $1', [userId]);
        const authUser = authUserRes.rows[0];
        if (!authUser) return null;

        const email = authUser.email || '';
        const fullName = email.split('@')[0] || 'New Club';

        await db.query(`
            INSERT INTO profiles (id, email, role, full_name)
            VALUES ($1, $2, 'club', $3)
            ON CONFLICT (id) DO UPDATE 
            SET email = EXCLUDED.email, 
                full_name = EXCLUDED.full_name
        `, [userId, email, fullName]);

        const existingClub = await db.query('SELECT id FROM clubs WHERE email = $1', [email]);
        if (existingClub.rows.length === 0) {
            await db.query(`
                INSERT INTO clubs (name, email, group_category)
                VALUES ($1, $2, 'C')
            `, [fullName, email]);
        }

        profileRes = await db.query(profileQuery, [userId]);
        profile = profileRes.rows[0];
        if (!profile) return null;
    }

    let adminLogoUrl: string | null = null;
    if (profile.role === 'admin') {
        // Order matters: match Dy. Convener before Convener
        const photoKeyMap: Array<[RegExp, string]> = [
            [/dy\.?\s*convener|deputy\s*convener/i, 'sbg_photo_dy_convener'],
            [/convener/i, 'sbg_photo_convener'],
            [/treasurer/i, 'sbg_photo_treasurer'],
            [/secretary/i, 'sbg_photo_secretary'],
        ];
        const target = `${profile.full_name || ''} ${profile.email || ''}`;
        const matched = photoKeyMap.find(([pattern]) => pattern.test(target));
        if (matched) {
            const settingRes = await db.query(
                'SELECT value FROM settings WHERE key = $1 LIMIT 1',
                [matched[1]]
            );
            adminLogoUrl = settingRes.rows[0]?.value || null;
        }
    }

    const builtProfile = {
        id: profile.id,
        email: profile.email,
        name: profile.club_name || profile.full_name,
        role: profile.role,
        group: profile.group_category || undefined,
        clubId: profile.club_id || undefined,
        logoUrl: profile.role === 'club' ? (profile.logo_url || null) : adminLogoUrl,
        logoBg: profile.role === 'club' ? (profile.logo_bg || null) : null,
        organization_type: profile.organization_type || undefined,
    };

    userProfileCache.set(userId, builtProfile);
    return builtProfile;
}

const loginLimiter = rateLimit({
    windowMs: 10 * 60 * 1000, // 10 minutes
    max: 5,
    message: { error: 'Too many login attempts, please try again after 10 minutes' },
    standardHeaders: true,
    legacyHeaders: false,
    skipSuccessfulRequests: true,
});

const registerLimiter = rateLimit({
    windowMs: 10 * 60 * 1000, // 10 minutes
    max: 25,
    message: { error: 'Too many registration attempts, please try again after 10 minutes' },
    standardHeaders: true,
    legacyHeaders: false,
});

const passwordResetLimiter = rateLimit({
    windowMs: 30 * 60 * 1000, // 30 minutes
    max: 3,
    message: { error: 'Too many password reset requests, please try again after 30 minutes' },
    standardHeaders: true,
    legacyHeaders: false,
});

// Admin Route
router.post('/register', authMiddleware, adminOnly, registerLimiter, async (req, res) => {
    const { email, password, clubName, groupCategory, organizationType, userId: providedUserId } = req.body;

    if (providedUserId) {
        return res.status(400).json({ error: 'Providing a userId is not allowed during registration' });
    }

    if (!email || !password || !clubName || !groupCategory) {
        return res.status(400).json({ error: 'Missing required fields' });
    }

    if (typeof password !== 'string' || password.length < MIN_PASSWORD_LENGTH) {
        return res.status(400).json({ error: `Password must be at least ${MIN_PASSWORD_LENGTH} characters long` });
    }

    if (!isOfficialCommitteeEmail(email)) {
        return res.status(400).json({
            error: `Club accounts must use an official committee email ending with ${OFFICIAL_EMAIL_DOMAIN}`,
        });
    }

    const normalizedEmail = normalizeEmail(email);

    try {
        const userId = randomUUID();
        const hashedPassword = await bcrypt.hash(password, 10);

        await withTransaction(async (client) => {
            await client.query(`
                INSERT INTO auth.users (id, email, encrypted_password)
                VALUES ($1, $2, $3)
            `, [userId, normalizedEmail, hashedPassword]);

            await client.query(`
                INSERT INTO profiles (id, email, role, full_name)
                VALUES ($1, $2, 'club', $3)
            `, [userId, normalizedEmail, clubName]);

            await client.query(`
                INSERT INTO clubs (name, email, group_category, organization_type)
                VALUES ($1, $2, $3, $4)
            `, [clubName, normalizedEmail, groupCategory, organizationType || 'club']);
        });

        return res.status(201).json({ message: 'Registration successful', userId });

    } catch (err: any) {
        console.error('Registration error:', err);
        if (err.code === '23505') {
            return res.status(400).json({ error: 'An account with this email already exists' });
        }
        return res.status(400).json({ error: 'Registration failed' });
    }
});

router.post('/login', loginLimiter, async (req, res) => {
    const { email, password } = req.body;

    if (!email || !password) {
        return res.status(400).json({ error: 'Missing email or password' });
    }

    try {
        const normalizedEmail = normalizeEmail(email);
        const { rows } = await db.query(
            'SELECT id, encrypted_password FROM auth.users WHERE LOWER(email) = $1',
            [normalizedEmail]
        );
        const user = rows[0];

        if (!user || !(await bcrypt.compare(password, user.encrypted_password))) {
            return res.status(401).json({ error: 'Invalid email or password' });
        }

        const token = signUserToken(user.id);
        res.cookie('jwt_token', token, cookieOptions);

        const accounts = readVerifiedAccountTokens(req);
        accounts[user.id] = token;
        writeAccountTokens(res, accounts);

        const profile = await buildUserProfile(user.id, true);
        return res.json({ message: 'Logged in successfully', user: profile });
    } catch (err: any) {
        console.error('Login error:', err);
        return res.status(500).json({ error: 'Internal Server Error' });
    }
});

router.post('/logout', async (req, res) => {
    const { all, userId: requestedUserId } = (req.body || {}) as { all?: boolean; userId?: string };

    if (all) {
        res.clearCookie('jwt_token', clearCookieOptions);
        res.clearCookie(ACCOUNTS_COOKIE, clearCookieOptions);
        res.clearCookie(ACCOUNTS_COOKIE, clearAccountsCookieOptions);
        return res.json({ message: 'Logged out of all accounts successfully', loggedOutAll: true });
    }

    let currentUserId: string | null = null;
    const activeToken = req.cookies?.jwt_token;
    if (typeof activeToken === 'string' && activeToken) {
        try {
            currentUserId = verifyUserToken(activeToken).sub || null;
        } catch {
            currentUserId = null;
        }
    }

    const targetUserId = requestedUserId || currentUserId;
    const accounts = readVerifiedAccountTokens(req);

    if (targetUserId && accounts[targetUserId]) {
        delete accounts[targetUserId];
    }

    const remainingIds = Object.keys(accounts);
    writeAccountTokens(res, accounts);

    // If we logged out a non-active account, keep the active session untouched
    if (requestedUserId && currentUserId && requestedUserId !== currentUserId) {
        return res.json({ message: 'Removed account', loggedOutAll: false });
    }

    // If other signed-in accounts remain, switch active session to the next one
    if (remainingIds.length > 0) {
        for (const nextId of remainingIds) {
            const nextToken = accounts[nextId];
            const nextProfile = await buildUserProfile(nextId);
            if (nextProfile) {
                res.cookie('jwt_token', nextToken, cookieOptions);
                return res.json({
                    message: 'Switched to next signed-in account',
                    loggedOutAll: false,
                    switchedTo: nextProfile,
                });
            }
            delete accounts[nextId];
        }
        writeAccountTokens(res, accounts);
    }

    res.clearCookie('jwt_token', clearCookieOptions);
    res.clearCookie(ACCOUNTS_COOKIE, clearCookieOptions);
    return res.json({ message: 'Logged out successfully', loggedOutAll: true });
});

function generateOTP(): string {
    return Math.floor(100000 + Math.random() * 900000).toString();
}

router.post('/forgot-password', passwordResetLimiter, async (req, res) => {
    const { email } = req.body;

    if (!email) {
        return res.status(400).json({ error: 'Email is required' });
    }

    const genericMessage = 'If an account exists for this email, a 6-digit OTP has been sent.';

    try {
        const normalizedEmail = normalizeEmail(email);
        const { rows } = await db.query(
            'SELECT id, email FROM auth.users WHERE LOWER(email) = $1',
            [normalizedEmail]
        );
        if (rows.length === 0) {
            return res.json({ message: genericMessage });
        }

        const otp = generateOTP();
        const hashedOtp = await bcrypt.hash(otp, 10);
        const expiresAt = new Date(Date.now() + 5 * 60 * 1000); // 5 mins

        await db.query(
            `INSERT INTO public.password_resets (user_id, reset_otp, reset_otp_expires_at)
             VALUES ($3, $1, $2)
             ON CONFLICT (user_id) DO UPDATE
               SET reset_otp = EXCLUDED.reset_otp,
                   reset_otp_expires_at = EXCLUDED.reset_otp_expires_at`,
            [hashedOtp, expiresAt, rows[0].id]
        );

        const emailResult = await sendPasswordResetEmail(rows[0].email, otp);

        if (!emailResult.sent) {
            console.log(`\n======================================================`);
            console.log(`[DEV ONLY] Password Reset Requested`);
            console.log(`Email: ${rows[0].email}`);
            console.log(`OTP: ${otp}`);
            console.log(`Reason: Email is not configured or failed to send (${emailResult.error || 'not configured'}).`);
            console.log(`======================================================\n`);
        }

        return res.json({ message: genericMessage });

    } catch (err: any) {
        console.error('Forgot password error:', err);
        return res.status(500).json({ error: 'Internal Server Error' });
    }
});

router.post('/verify-otp', loginLimiter, async (req, res) => {
    const { email, otp } = req.body;

    if (!email || !otp) {
        return res.status(400).json({ error: 'Email and OTP are required' });
    }

    try {
        const { rows } = await db.query(
            `SELECT pr.reset_otp, pr.reset_otp_expires_at
             FROM auth.users u
             LEFT JOIN public.password_resets pr ON pr.user_id = u.id
             WHERE LOWER(u.email) = $1`,
            [normalizeEmail(email)]
        );
        const user = rows[0];

        if (!user || !user.reset_otp || !user.reset_otp_expires_at) {
            return res.status(400).json({ error: 'No active password reset request found' });
        }

        if (new Date() > new Date(user.reset_otp_expires_at)) {
            return res.status(400).json({ error: 'OTP has expired. Please request a new one.' });
        }

        const isMatch = await bcrypt.compare(otp, user.reset_otp);
        if (!isMatch) {
            return res.status(400).json({ error: 'Invalid OTP' });
        }

        return res.json({ message: 'OTP verified successfully' });
    } catch (err: any) {
        console.error('Verify OTP error:', err);
        return res.status(500).json({ error: 'Internal Server Error' });
    }
});

router.post('/reset-password', loginLimiter, async (req, res) => {
    const { email, otp, newPassword } = req.body;

    if (!email || !otp || !newPassword) {
        return res.status(400).json({ error: 'Email, OTP, and new password are required' });
    }

    if (newPassword.length < MIN_PASSWORD_LENGTH) {
        return res.status(400).json({ error: `New password must be at least ${MIN_PASSWORD_LENGTH} characters long` });
    }

    try {
        const { rows } = await db.query(
            `SELECT u.id, pr.reset_otp, pr.reset_otp_expires_at
             FROM auth.users u
             LEFT JOIN public.password_resets pr ON pr.user_id = u.id
             WHERE LOWER(u.email) = $1`,
            [normalizeEmail(email)]
        );
        const user = rows[0];

        if (!user || !user.reset_otp || !user.reset_otp_expires_at) {
            return res.status(400).json({ error: 'No active password reset request found' });
        }

        if (new Date() > new Date(user.reset_otp_expires_at)) {
            return res.status(400).json({ error: 'OTP has expired. Please request a new one.' });
        }

        const isMatch = await bcrypt.compare(otp, user.reset_otp);
        if (!isMatch) {
            return res.status(400).json({ error: 'Invalid OTP' });
        }

        const hashedPassword = await bcrypt.hash(newPassword, 10);

        await withTransaction(async (client) => {
            await client.query(
                'UPDATE auth.users SET encrypted_password = $1 WHERE id = $2',
                [hashedPassword, user.id]
            );
            await client.query(
                'DELETE FROM public.password_resets WHERE user_id = $1',
                [user.id]
            );
        });

        const token = signUserToken(user.id);
        res.cookie('jwt_token', token, cookieOptions);

        const accounts = readVerifiedAccountTokens(req);
        accounts[user.id] = token;
        writeAccountTokens(res, accounts);

        return res.json({ message: 'Password reset successfully. You are now logged in.' });
    } catch (err: any) {
        console.error('Reset password error:', err);
        return res.status(500).json({ error: 'Internal Server Error' });
    }
});

// Protected Routes

router.get('/profile', async (req, res) => {
    try {
        const authHeader = req.headers.authorization || '';
        const token = req.cookies?.jwt_token || (authHeader.startsWith('Bearer ')
            ? authHeader.slice('Bearer '.length).trim()
            : null);

        if (!token) {
            return res.json(null); // Soft fail for better UX, no 401 in console
        }

        let decoded;
        try {
            decoded = verifyUserToken(token);
        } catch {
            return res.json(null); // Invalid/expired token
        }

        const userId = decoded.sub;
        if (!userId) {
            return res.json(null);
        }

        const responseData = await buildUserProfile(userId, true);
        if (!responseData) {
            return res.status(404).json({ error: 'User not found in auth' });
        }

        return res.json(responseData);

    } catch (err) {
        console.error('Profile endpoint error:', err);
        return res.status(500).json({ error: 'Internal Server Error' });
    }
});

router.get('/accounts', authMiddleware, async (req, res) => {
    try {
        const activeUserId = req.user?.id;
        if (!activeUserId) {
            return res.status(401).json({ error: 'Unauthorized' });
        }

        const tokens = readVerifiedAccountTokens(req);
        const userIds = Object.keys(tokens);
        if (!userIds.includes(activeUserId)) {
            userIds.unshift(activeUserId);
        }

        const profiles = await Promise.all(
            userIds.map(async (uid) => {
                const profile = await buildUserProfile(uid);
                if (!profile) {
                    delete tokens[uid];
                }
                return profile;
            })
        );

        const validAccounts = profiles.filter((p): p is NonNullable<typeof p> => p !== null);
        // Keep cookie in sync in case any deleted profile was pruned
        writeAccountTokens(res, tokens);

        return res.json({
            activeUserId,
            accounts: validAccounts,
        });
    } catch (err) {
        console.error('List accounts error:', err);
        return res.status(500).json({ error: 'Internal Server Error' });
    }
});

router.post('/switch-account', authMiddleware, async (req, res) => {
    try {
        const { userId } = (req.body || {}) as { userId?: string };
        if (!userId || typeof userId !== 'string') {
            return res.status(400).json({ error: 'Target userId is required' });
        }

        const tokens = readVerifiedAccountTokens(req);
        const targetToken = tokens[userId];
        if (!targetToken) {
            return res.status(401).json({ error: 'Session for this account has expired. Please sign in again.' });
        }

        const profile = await buildUserProfile(userId);
        if (!profile) {
            delete tokens[userId];
            writeAccountTokens(res, tokens);
            return res.status(404).json({ error: 'Account profile not found' });
        }

        res.cookie('jwt_token', targetToken, cookieOptions);
        return res.json({ user: profile });
    } catch (err) {
        console.error('Switch account error:', err);
        return res.status(500).json({ error: 'Internal Server Error' });
    }
});

router.post('/change-password', authMiddleware, async (req, res) => {
    const { currentPassword, newPassword } = req.body;
    const userId = req.user?.id;

    if (!userId) {
        return res.status(401).json({ error: 'Unauthorized' });
    }

    if (!currentPassword || !newPassword) {
        return res.status(400).json({ error: 'Missing current or new password' });
    }

    if (newPassword.length < MIN_PASSWORD_LENGTH) {
        return res.status(400).json({ error: `New password must be at least ${MIN_PASSWORD_LENGTH} characters long` });
    }

    try {
        const { rows } = await db.query('SELECT encrypted_password FROM auth.users WHERE id = $1', [userId]);
        const user = rows[0];

        if (!user) {
            return res.status(404).json({ error: 'User not found' });
        }

        const isMatch = await bcrypt.compare(currentPassword, user.encrypted_password);
        if (!isMatch) {
            return res.status(401).json({ error: 'Incorrect current password' });
        }

        const hashedNewPassword = await bcrypt.hash(newPassword, 10);
        await db.query('UPDATE auth.users SET encrypted_password = $1 WHERE id = $2', [hashedNewPassword, userId]);

        return res.json({ message: 'Password updated successfully' });
    } catch (err: any) {
        console.error('Change password error:', err);
        return res.status(500).json({ error: 'Internal Server Error' });
    }
});

export default router;