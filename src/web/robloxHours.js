// src/web/robloxHours.js
import { timingSafeEqual } from 'crypto';
import { pgDb } from '../utils/postgresDatabase.js';
import { getStaff, updateStaffStatus } from '../utils/staffStorage.js';
import { getDiscordFromRoblox } from '../utils/bloxlink.js';
import { logger } from '../utils/logger.js';

const GROUP_ID = process.env.ROBLOX_GROUP_ID || '376034335';
const MINIMUM_GROUP_RANK = 9;
const TABLE_NAME = 'staff_hours_sessions';

function isValidSecret(providedSecret) {
  const expectedSecret = process.env.ROBLOX_HOURS_API_KEY;
  if (typeof providedSecret !== 'string' || typeof expectedSecret !== 'string' || !expectedSecret) return false;
  const provided = Buffer.from(providedSecret);
  const expected = Buffer.from(expectedSecret);
  return provided.length === expected.length && timingSafeEqual(provided, expected);
}

function isValidRobloxId(value) {
  return typeof value === 'string' && /^\d{1,20}$/.test(value);
}

function isValidSessionId(value) {
  return typeof value === 'string' &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}

async function ensureHoursTable() {
  if (!pgDb.isAvailable() || !pgDb.pool) throw new Error('PostgreSQL is not available');
  await pgDb.pool.query(`
    CREATE TABLE IF NOT EXISTS ${TABLE_NAME} (
      session_id UUID PRIMARY KEY,
      discord_id VARCHAR(20) NOT NULL,
      roblox_id VARCHAR(20) NOT NULL,
      roblox_username VARCHAR(100),
      started_at BIGINT NOT NULL,
      ended_at BIGINT,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )
  `);
  await pgDb.pool.query(`CREATE INDEX IF NOT EXISTS idx_staff_hours_sessions_discord_started ON ${TABLE_NAME} (discord_id, started_at DESC)`);
  await pgDb.pool.query(`CREATE UNIQUE INDEX IF NOT EXISTS idx_staff_hours_one_open_session ON ${TABLE_NAME} (discord_id) WHERE ended_at IS NULL`);
}

async function getNumericGroupRank(robloxUserId) {
  const response = await fetch(`https://groups.roblox.com/v2/users/${robloxUserId}/groups/roles`);
  if (!response.ok) throw new Error(`Roblox Groups API returned ${response.status}`);
  const result = await response.json();
  const membership = result.data?.find(entry => String(entry.group?.id) === String(GROUP_ID));
  return Number(membership?.role?.rank || 0);
}

async function resolveLinkedStaff(robloxUserId) {
  const discordId = await getDiscordFromRoblox(robloxUserId);
  if (!discordId) return { ok: false, status: 403, error: 'Roblox account is not linked to Discord' };
  const staff = await getStaff(discordId);
  if (!staff || String(staff.robloxId) !== String(robloxUserId)) {
    return { ok: false, status: 403, error: 'Staff account is not registered' };
  }
  return { ok: true, discordId, staff };
}

async function handleJoin({ sessionId, discordId, robloxUserId, username }) {
  const now = Date.now();
  const existing = await pgDb.pool.query(`SELECT session_id FROM ${TABLE_NAME} WHERE session_id=$1`, [sessionId]);
  if (existing.rowCount > 0) return { duplicate: true };

  const open = await pgDb.pool.query(
    `SELECT session_id FROM ${TABLE_NAME} WHERE discord_id=$1 AND ended_at IS NULL`,
    [discordId]
  );
  if (open.rowCount > 0) return { conflict: true };

  await pgDb.pool.query(
    `INSERT INTO ${TABLE_NAME} (session_id, discord_id, roblox_id, roblox_username, started_at)
     VALUES ($1,$2,$3,$4,$5) ON CONFLICT (session_id) DO NOTHING`,
    [sessionId, discordId, robloxUserId, username, now]
  );
  return { saved: true };
}

// The server secret plus the stored session ID and Roblox ID identify this
// session. A leave event must not depend on Bloxlink being available.
async function handleLeave({ sessionId, robloxUserId }) {
  const result = await pgDb.pool.query(
    `UPDATE ${TABLE_NAME} SET ended_at=$1
     WHERE session_id=$2 AND roblox_id=$3 AND ended_at IS NULL
     RETURNING session_id`,
    [Date.now(), sessionId, robloxUserId]
  );
  return { saved: result.rowCount > 0, duplicate: result.rowCount === 0 };
}

export function registerRobloxHoursRoute(app) {
  app.post('/api/roblox-hours', async (req, res) => {
    if (!isValidSecret(req.get('x-roblox-secret'))) return res.status(401).json({ error: 'Unauthorized' });

    const { event, robloxUserId, username, sessionId } = req.body || {};
    if (!['join', 'leave'].includes(event) ||
        !isValidRobloxId(robloxUserId) ||
        !isValidSessionId(sessionId) ||
        (username !== undefined && (typeof username !== 'string' || username.length > 100))) {
      return res.status(400).json({ error: 'Invalid event data' });
    }

    try {
      if (!pgDb.isAvailable() || !pgDb.pool) return res.status(503).json({ error: 'Persistent database unavailable' });
      await ensureHoursTable();

      // A leave closes only the matching stored session. It does not need
      // Bloxlink or a current Roblox group rank, so demotions/API outages
      // cannot leave a session open forever.
      if (event === 'leave') {
        const result = await handleLeave({ sessionId, robloxUserId });
        return res.status(200).json({ ok: true, ...result });
      }

      const linked = await resolveLinkedStaff(robloxUserId);
      if (!linked.ok) return res.status(linked.status).json({ error: linked.error });

      const rank = await getNumericGroupRank(robloxUserId);
      const active = rank >= MINIMUM_GROUP_RANK;
      if (!active) {
        await updateStaffStatus(linked.discordId, false, rank === 0 ? 'Not in the group' : linked.staff.rank, rank);
        return res.status(403).json({ error: 'Roblox group rank is too low' });
      }
      await updateStaffStatus(linked.discordId, true, linked.staff.rank, rank);

      const eventData = {
        sessionId,
        discordId: linked.discordId,
        robloxUserId,
        username: username || linked.staff.robloxUsername || 'Unknown',
      };
      const result = await handleJoin(eventData);
      if (result.conflict) return res.status(409).json({ error: 'An active session already exists' });
      return res.status(200).json({ ok: true, ...result });
    } catch (error) {
      logger.error('[RobloxHours] Event processing failed:', error);
      return res.status(500).json({ error: 'Could not record hours event' });
    }
  });
}
