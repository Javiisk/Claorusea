// src/utils/staffSync.js
import { logger } from './logger.js';
import {
  getAllStaff, getStaff, registerStaff, updateStaffRank, updateStaffStatus,
} from './staffStorage.js';
import {
  getRobloxGroupRole, getRobloxGroupMembersPage, getDiscordFromRoblox,
} from './bloxlink.js';

const SYNC_INTERVAL_MS = 2 * 60 * 1000;
const FULL_SCAN_INTERVAL_MS = 24 * 60 * 60 * 1000;
const MINIMUM_GROUP_RANK = 9;
const GROUP_ID = process.env.ROBLOX_GROUP_ID || '376034335';
const TRELLO_API_KEY = process.env.TRELLO_API_KEY;
const TRELLO_TOKEN = process.env.TRELLO_TOKEN;
const TRELLO_LIST_ID = process.env.TRELLO_LIST_ID;

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

async function updateTrelloCard(cardId, rankName, rankNumber, active) {
  if (!TRELLO_API_KEY || !TRELLO_TOKEN || !cardId) return false;
  try {
    const base = `https://api.trello.com/1/cards/${cardId}?key=${TRELLO_API_KEY}&token=${TRELLO_TOKEN}`;
    const get = await fetch(base);
    if (!get.ok) return false;
    const card = await get.json();
    const marker = '\n\n--- Automatic Roblox staff status ---';
    const oldDesc = String(card.desc || '').split(marker)[0];
    const status = active ? 'Active staff' : 'Inactive (rank below 9 or no longer in group)';
    const desc = `${oldDesc}${marker}\nCurrent Roblox rank: ${rankName || 'Unknown'} (${rankNumber ?? 0})\nStatus: ${status}\nLast checked: ${new Date().toISOString()}`;
    const put = await fetch(base, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ desc }),
    });
    return put.ok;
  } catch (error) {
    logger.warn(`[StaffSync] Trello update failed: ${error.message}`);
    return false;
  }
}

async function createTrelloCard(member, discordId) {
  if (!TRELLO_API_KEY || !TRELLO_TOKEN || !TRELLO_LIST_ID) return null;
  try {
    const desc = [
      `Discord ID: ${discordId}`,
      `Roblox ID: ${member.robloxId}`,
      `Roblox Username: ${member.robloxUsername}`,
      `Roblox Rank: ${member.rank} (${member.rankNumber})`,
      'Registered automatically from the Roblox group scan.',
    ].join('\n');
    const url = `https://api.trello.com/1/cards?idList=${TRELLO_LIST_ID}&key=${TRELLO_API_KEY}&token=${TRELLO_TOKEN}`;
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: `${member.robloxUsername} (Roblox Staff)`, desc }),
    });
    if (!res.ok) {
      logger.warn(`[StaffSync] Trello card creation returned ${res.status}`);
      return null;
    }
    const card = await res.json();
    return { trelloCardId: card.id, trelloCardUrl: card.shortUrl };
  } catch (error) {
    logger.warn(`[StaffSync] Trello card creation failed: ${error.message}`);
    return null;
  }
}

async function notifyRankChange(client, member, oldRank, newRank, active) {
  const channelId = process.env.STAFF_SYNC_CHANNEL_ID;
  if (!channelId || !client) return;
  try {
    const channel = await client.channels.fetch(channelId);
    if (!channel) return;
    const action = !active ? 'ya no está activo como staff' :
      (oldRank !== newRank ? `cambió de **${oldRank || 'N/A'}** a **${newRank}**` : 'fue activado como staff');
    await channel.send(`🔄 <@${member.discordId}> (${member.robloxUsername}) ${action} en Roblox.`);
  } catch (error) {
    logger.warn(`[StaffSync] Notification failed: ${error.message}`);
  }
}

export async function syncRanks(client, singleDiscordId = null) {
  let staff = await getAllStaff();
  if (singleDiscordId) staff = staff.filter(s => s.discordId === String(singleDiscordId));
  let updated = 0;

  for (const member of staff) {
    if (!member.robloxId) continue;
    try {
      const role = await getRobloxGroupRole(member.robloxId);
      // API failures must never demote everyone by accident.
      if (role.error) {
        logger.warn(`[StaffSync] Skipping ${member.robloxUsername}: Roblox API unavailable.`);
        continue;
      }
      const active = role.inGroup && role.rank >= MINIMUM_GROUP_RANK;
      const newRank = role.inGroup ? role.name : 'Not in the group';
      const changed = member.isActive !== active ||
        member.rank !== newRank ||
        (role.inGroup && Number(member.rankNumber) !== role.rank);

      if (changed) {
        await updateStaffStatus(member.discordId, active, newRank, role.rank);
        if (member.trelloCardId) await updateTrelloCard(member.trelloCardId, newRank, role.rank, active);
        await notifyRankChange(client, member, member.rank, newRank, active);
        updated++;
      }
    } catch (error) {
      logger.warn(`[StaffSync] Failed to check ${member.robloxUsername}: ${error.message}`);
    }
    await sleep(300);
  }
  return updated;
}

let fullScanRunning = false;
export async function syncGroupMembers(client) {
  if (fullScanRunning) return { skipped: true };
  fullScanRunning = true;
  let cursor = null;
  let discovered = 0;
  let pages = 0;
  try {
    do {
      const page = await getRobloxGroupMembersPage(cursor);
      pages++;
      for (const entry of page.members) {
        const rankNumber = Number(entry.role?.rank || 0);
        if (rankNumber < MINIMUM_GROUP_RANK) continue;

        const robloxId = String(entry.user?.userId || '');
        if (!/^\d+$/.test(robloxId)) continue;
        const discordId = await getDiscordFromRoblox(robloxId);
        if (!discordId) {
          await sleep(250);
          continue;
        }

        // Only register linked accounts that are actually members of this guild.
        const guildId = process.env.GUILD_ID;
        if (guildId && client?.guilds) {
          try {
            const guild = await client.guilds.fetch(guildId);
            await guild.members.fetch(discordId);
          } catch {
            await sleep(250);
            continue;
          }
        }

        const existing = await getStaff(discordId);
        const username = entry.user?.username || entry.user?.displayName || 'Unknown';
        const record = {
          discordId,
          robloxId,
          robloxUsername: username,
          rank: entry.role?.name || 'Unknown',
          rankNumber,
          isActive: true,
          registeredBy: existing?.registeredBy || 'AUTO',
          registeredAt: existing?.registeredAt || Date.now(),
        };

        if (!existing) {
          const trello = await createTrelloCard(record, discordId);
          await registerStaff(discordId, { ...record, ...(trello || {}) });
          discovered++;
        } else {
          await registerStaff(discordId, {
            ...existing,
            ...record,
            trelloCardId: existing.trelloCardId,
            trelloCardUrl: existing.trelloCardUrl,
          });
          if (!existing.isActive || existing.rank !== record.rank) {
            await notifyRankChange(client, { ...record, discordId }, existing.rank, record.rank, true);
          }
          if (existing.trelloCardId && (!existing.isActive || existing.rank !== record.rank)) {
            await updateTrelloCard(existing.trelloCardId, record.rank, rankNumber, true);
          }
        }
        await sleep(300);
      }
      cursor = page.nextCursor;
      await sleep(500);
    } while (cursor);
    logger.info(`[StaffSync] Full Roblox group scan completed: ${pages} pages, ${discovered} new staff linked.`);
    return { pages, discovered };
  } catch (error) {
    // Missing members are never deactivated based on a partial/failed scan.
    logger.error(`[StaffSync] Full group scan failed after ${pages} pages: ${error.message}`);
    return { error: error.message, pages, discovered };
  } finally {
    fullScanRunning = false;
  }
}

let started = false;
export function startStaffSync(client) {
  if (started) return;
  started = true;

  setTimeout(() => {
    syncRanks(client).catch(error => logger.error(`[StaffSync] Initial rank sync failed: ${error.message}`));
    syncGroupMembers(client).catch(error => logger.error(`[StaffSync] Initial group scan failed: ${error.message}`));
  }, 10_000);

  setInterval(() => {
    syncRanks(client).catch(error => logger.error(`[StaffSync] Rank sync failed: ${error.message}`));
  }, SYNC_INTERVAL_MS);

  setInterval(() => {
    syncGroupMembers(client).catch(error => logger.error(`[StaffSync] Daily group scan failed: ${error.message}`));
  }, FULL_SCAN_INTERVAL_MS);

  logger.info('✅ Staff sync started: registered ranks every 2 minutes, full group scan every 24 hours.');
}
