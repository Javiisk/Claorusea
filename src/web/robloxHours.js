// src/web/robloxHours.js
import { timingSafeEqual } from 'crypto';
import { pgDb } from '../utils/postgresDatabase.js';
import { getStaff } from '../utils/staffStorage.js';
import { getDiscordFromRoblox } from '../utils/bloxlink.js';
import { logger } from '../utils/logger.js';

const GROUP_ID = process.env.ROBLOX_GROUP_ID || '376034335';
const MINIMUM_GROUP_RANK = 9;
const TABLE_NAME = 'staff_hours_sessions';

function isValidSecret(providedSecret) {
  const expectedSecret = process.env.ROBLOX_HOURS_API_KEY;

  if (
    typeof providedSecret !== 'string' ||
    typeof expectedSecret !== 'string' ||
    !expectedSecret
  ) {
    return false;
  }

  const provided = Buffer.from(providedSecret);
  const expected = Buffer.from(expectedSecret);

  return provided.length === expected.length && timingSafeEqual(provided, expected);
}

function isValidRobloxId(value) {
  return typeof value === 'string' && /^\d{1,20}$/.test(value);
}

function isValidSessionId(value) {
  return (
    typeof value === 'string' &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)
  );
}

async function ensureHoursTable() {
  if (!pgDb.isAvailable() || !pgDb.pool) {
    throw new Error('PostgreSQL is not available');
  }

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

  await pgDb.pool.query(`
    CREATE INDEX IF NOT EXISTS idx_staff_hours_sessions_discord_started
    ON ${TABLE_NAME} (discord_id, started_at DESC)
  `);

  await pgDb.pool.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_staff_hours_one_open_session
    ON ${TABLE_NAME} (discord_id)
    WHERE ended_at IS NULL
  `);
}

async function getNumericGroupRank(robloxUserId) {
  const response = await fetch(
    `https://groups.roblox.com/v2/users/${robloxUserId}/groups/roles`
  );

  if (!response.ok) {
    throw new Error(`Roblox Groups API returned ${response.status}`);
  }

  const result = await response.json();
  const membership = result.data?.find(
    (entry) => String(entry.group?.id) === String(GROUP_ID)
  );

  return Number(membership?.role?.rank || 0);
}

async function validateStaff(robloxUserId) {
  const discordId = await getDiscordFromRoblox(robloxUserId);

  if (!discordId) {
    return { ok: false, status: 403, error: 'Roblox account is not linked to Discord' };
  }

  const staff = await getStaff(discordId);

  if (!staff || String(staff.robloxId) !== String(robloxUserId)) {
    return { ok: false, status: 403, error: 'Staff account is not registered' };
  }

  const rank = await getNumericGroupRank(robloxUserId);

  if (rank < MINIMUM_GROUP_RANK) {
    return { ok: false, status: 403, error: 'Roblox group rank is too low' };
  }

  return { ok: true, discordId, staff };
}

async function handleJoin({ sessionId, discordId, robloxUserId, username }) {
  const now = Date.now();

  // A repeated join event for the same session is harmless.
  const existing = await pgDb.pool.query(
    `SELECT session_id FROM ${TABLE_NAME} WHERE session_id = $1`,
    [sessionId]
  );

  if (existing.rowCount > 0) {
    return { duplicate: true };
  }

  // Do not replace an existing open session. It may belong to a real player
  // whose leave event has not arrived yet.
  const openSession = await pgDb.pool.query(
    `SELECT session_id FROM ${TABLE_NAME}
     WHERE discord_id = $1 AND ended_at IS NULL`,
    [discordId]
  );

  if (openSession.rowCount > 0) {
    return { conflict: true };
  }

  await pgDb.pool.query(
    `INSERT INTO ${TABLE_NAME}
      (session_id, discord_id, roblox_id, roblox_username, started_at)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (session_id) DO NOTHING`,
    [sessionId, discordId, robloxUserId, username, now]
  );

  return { saved: true };
}

async function handleLeave({ sessionId, discordId, robloxUserId }) {
  const now = Date.now();

  const result = await pgDb.pool.query(
    `UPDATE ${TABLE_NAME}
     SET ended_at = $1
     WHERE session_id = $2
       AND discord_id = $3
       AND roblox_id = $4
       AND ended_at IS NULL
     RETURNING session_id`,
    [now, sessionId, discordId, robloxUserId]
  );

  // A duplicate leave event is harmless.
  return { saved: result.rowCount > 0, duplicate: result.rowCount === 0 };
}

export function registerRobloxHoursRoute(app) {
  app.post('/api/roblox-hours', async (req, res) => {
    if (!isValidSecret(req.get('x-roblox-secret'))) {
      return res.status(401).json({ error: 'Unauthorized' });
    }

    const { event, robloxUserId, username, sessionId } = req.body || {};

    if (
      !['join', 'leave'].includes(event) ||
      !isValidRobloxId(robloxUserId) ||
      !isValidSessionId(sessionId) ||
      (username !== undefined &&
        (typeof username !== 'string' || username.length > 100))
    ) {
      return res.status(400).json({ error: 'Invalid event data' });
    }

    try {
      if (!pgDb.isAvailable() || !pgDb.pool) {
        return res.status(503).json({ error: 'Persistent database unavailable' });
      }

      await ensureHoursTable();

      const validation = await validateStaff(robloxUserId);

      if (!validation.ok) {
        return res.status(validation.status).json({ error: validation.error });
      }

      const eventData = {
        sessionId,
        discordId: validation.discordId,
        robloxUserId,
        username: username || validation.staff.robloxUsername || 'Unknown',
      };

      const result =
        event === 'join'
          ? await handleJoin(eventData)
          : await handleLeave(eventData);

      if (result.conflict) {
        return res.status(409).json({ error: 'An active session already exists' });
      }

      return res.status(200).json({ ok: true, ...result });
    } catch (error) {
      logger.error('[RobloxHours] Event processing failed:', error);
      return res.status(500).json({ error: 'Could not record hours event' });
    }
  });
}
