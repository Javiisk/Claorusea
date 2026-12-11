// src/utils/staffStorage.js
import { pgDb } from './postgresDatabase.js';
import { logger } from './logger.js';

const memoryStaff = new Map();

function usePostgres() {
  return pgDb.isAvailable() && pgDb.pool;
}

function mapStaff(r) {
  return {
    discordId: r.discord_id,
    robloxId: r.roblox_id,
    robloxUsername: r.roblox_username,
    rank: r.rank,
    rankNumber: r.rank_number == null ? null : Number(r.rank_number),
    isActive: r.is_active !== false,
    registeredBy: r.registered_by,
    registeredAt: r.registered_at,
    trelloCardId: r.trello_card_id,
    trelloCardUrl: r.trello_card_url,
  };
}

export async function ensureStaffTable() {
  if (!usePostgres()) return;
  try {
    await pgDb.pool.query(`
      CREATE TABLE IF NOT EXISTS staff_registry (
        discord_id VARCHAR(20) PRIMARY KEY,
        roblox_id VARCHAR(20),
        roblox_username VARCHAR(100),
        rank VARCHAR(100),
        registered_by VARCHAR(20),
        registered_at BIGINT,
        trello_card_id VARCHAR(100),
        trello_card_url TEXT,
        is_active BOOLEAN NOT NULL DEFAULT TRUE,
        rank_number INTEGER,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);
    // Safe migrations for databases created by the previous version.
    await pgDb.pool.query(`ALTER TABLE staff_registry ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT TRUE`);
    await pgDb.pool.query(`ALTER TABLE staff_registry ADD COLUMN IF NOT EXISTS rank_number INTEGER`);
    logger.info('✅ staff_registry table ready');
  } catch (err) {
    logger.error('❌ ensureStaffTable error:', err.message);
    throw err;
  }
}

export async function registerStaff(discordId, record) {
  const normalized = {
    discordId: String(discordId),
    robloxId: record.robloxId ? String(record.robloxId) : null,
    robloxUsername: record.robloxUsername || null,
    rank: record.rank || 'N/A',
    rankNumber: Number.isInteger(Number(record.rankNumber)) && record.rankNumber !== null
      ? Number(record.rankNumber) : null,
    isActive: record.isActive !== false,
    registeredBy: record.registeredBy || null,
    registeredAt: record.registeredAt || Date.now(),
    trelloCardId: record.trelloCardId || null,
    trelloCardUrl: record.trelloCardUrl || null,
  };

  if (usePostgres()) {
    try {
      await ensureStaffTable();
      await pgDb.pool.query(
        `INSERT INTO staff_registry
          (discord_id, roblox_id, roblox_username, rank, registered_by, registered_at,
           trello_card_id, trello_card_url, is_active, rank_number)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
         ON CONFLICT (discord_id) DO UPDATE SET
           roblox_id = COALESCE(EXCLUDED.roblox_id, staff_registry.roblox_id),
           roblox_username = COALESCE(EXCLUDED.roblox_username, staff_registry.roblox_username),
           rank = EXCLUDED.rank,
           trello_card_id = COALESCE(EXCLUDED.trello_card_id, staff_registry.trello_card_id),
           trello_card_url = COALESCE(EXCLUDED.trello_card_url, staff_registry.trello_card_url),
           is_active = EXCLUDED.is_active,
           rank_number = COALESCE(EXCLUDED.rank_number, staff_registry.rank_number),
           updated_at = CURRENT_TIMESTAMP`,
        [
          normalized.discordId, normalized.robloxId, normalized.robloxUsername,
          normalized.rank, normalized.registeredBy, normalized.registeredAt,
          normalized.trelloCardId, normalized.trelloCardUrl, normalized.isActive,
          normalized.rankNumber,
        ]
      );
      return true;
    } catch (err) {
      logger.error('❌ registerStaff (pg) error:', err.message);
      return false;
    }
  }

  memoryStaff.set(normalized.discordId, { ...normalized });
  return true;
}

export async function getStaff(discordId) {
  if (usePostgres()) {
    try {
      await ensureStaffTable();
      const res = await pgDb.pool.query(`SELECT * FROM staff_registry WHERE discord_id = $1`, [String(discordId)]);
      return res.rows[0] ? mapStaff(res.rows[0]) : null;
    } catch (err) {
      logger.error('❌ getStaff (pg) error:', err.message);
      return null;
    }
  }
  return memoryStaff.get(String(discordId)) || null;
}

export async function getAllStaff() {
  if (usePostgres()) {
    try {
      await ensureStaffTable();
      const res = await pgDb.pool.query(`SELECT * FROM staff_registry ORDER BY rank_number DESC NULLS LAST, roblox_username ASC`);
      return res.rows.map(mapStaff);
    } catch (err) {
      logger.error('❌ getAllStaff (pg) error:', err.message);
      return [];
    }
  }
  return Array.from(memoryStaff.values());
}

export async function updateStaffRank(discordId, newRank, rankNumber = null) {
  if (usePostgres()) {
    try {
      await pgDb.pool.query(
        `UPDATE staff_registry SET rank=$1, rank_number=$2, updated_at=CURRENT_TIMESTAMP WHERE discord_id=$3`,
        [newRank, Number.isInteger(rankNumber) ? rankNumber : null, String(discordId)]
      );
      return true;
    } catch (err) {
      logger.error('❌ updateStaffRank (pg) error:', err.message);
      return false;
    }
  }
  const old = memoryStaff.get(String(discordId));
  if (old) memoryStaff.set(String(discordId), { ...old, rank: newRank, rankNumber });
  return true;
}

export async function updateStaffStatus(discordId, isActive, rank = undefined, rankNumber = undefined) {
  if (usePostgres()) {
    try {
      await pgDb.pool.query(
        `UPDATE staff_registry
         SET is_active=$1,
             rank=COALESCE($2, rank),
             rank_number=COALESCE($3, rank_number),
             updated_at=CURRENT_TIMESTAMP
         WHERE discord_id=$4`,
        [Boolean(isActive), rank ?? null, Number.isInteger(rankNumber) ? rankNumber : null, String(discordId)]
      );
      return true;
    } catch (err) {
      logger.error('❌ updateStaffStatus (pg) error:', err.message);
      return false;
    }
  }
  const old = memoryStaff.get(String(discordId));
  if (old) memoryStaff.set(String(discordId), {
    ...old, isActive: Boolean(isActive),
    ...(rank !== undefined ? { rank } : {}),
    ...(rankNumber !== undefined ? { rankNumber } : {}),
  });
  return true;
}

export async function updateStaffTrello(discordId, trelloCardId, trelloCardUrl) {
  if (usePostgres()) {
    try {
      await pgDb.pool.query(
        `UPDATE staff_registry SET trello_card_id=$1, trello_card_url=$2, updated_at=CURRENT_TIMESTAMP WHERE discord_id=$3`,
        [trelloCardId || null, trelloCardUrl || null, String(discordId)]
      );
      return true;
    } catch (err) {
      logger.error('❌ updateStaffTrello (pg) error:', err.message);
      return false;
    }
  }
  const old = memoryStaff.get(String(discordId));
  if (old) memoryStaff.set(String(discordId), { ...old, trelloCardId, trelloCardUrl });
  return true;
}

// Kept for compatibility. Demotions must use updateStaffStatus, never this delete.
export async function removeStaff(discordId) {
  if (usePostgres()) {
    try {
      await pgDb.pool.query(`DELETE FROM staff_registry WHERE discord_id=$1`, [String(discordId)]);
      return true;
    } catch (err) {
      logger.error('❌ removeStaff (pg) error:', err.message);
      return false;
    }
  }
  memoryStaff.delete(String(discordId));
  return true;
}
