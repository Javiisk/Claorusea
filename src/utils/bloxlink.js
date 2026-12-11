// src/utils/bloxlink.js
import { logger } from './logger.js';

const BLOXLINK_API_KEY = process.env.BLOXLINK_API_KEY;
const GUILD_ID = process.env.GUILD_ID;
const GROUP_ID = String(process.env.ROBLOX_GROUP_ID || '376034335').trim();

console.log('[Bloxlink] ROBLOX_GROUP_ID:', JSON.stringify(GROUP_ID));
console.log('[Bloxlink] ROBLOX_GROUP_ID numeric:', /^\d+$/.test(GROUP_ID));

async function bloxlinkGet(url) {
  if (!BLOXLINK_API_KEY || !GUILD_ID) return null;
  const res = await fetch(url, {
    headers: { Authorization: BLOXLINK_API_KEY, Accept: 'application/json' },
  });
  if (!res.ok) {
    logger.warn(`[Bloxlink] API returned ${res.status}`);
    return null;
  }
  return res.json();
}

export async function getRobloxUserByDiscord(discordId) {
  try {
    const data = await bloxlinkGet(`https://api.blox.link/v4/public/guilds/${GUILD_ID}/discord-to-roblox/${discordId}`);
    return data?.robloxID ? data : null;
  } catch (error) {
    logger.error(`[Bloxlink] Discord lookup error: ${error.message}`);
    return null;
  }
}

export async function getRobloxUsernameById(userId) {
  try {
    const id = String(userId || '');
    if (!/^\d+$/.test(id)) return null;
    const res = await fetch(`https://users.roblox.com/v1/users/${id}`, {
      headers: { Accept: 'application/json', 'User-Agent': 'ClaoruseaStaffSync/1.0' },
    });
    if (!res.ok) return null;
    const data = await res.json();
    return data.name || null;
  } catch (error) {
    logger.error(`[Bloxlink] Username lookup error: ${error.message}`);
    return null;
  }
}

export async function getRobloxUser(username) {
  try {
    const res = await fetch('https://users.roblox.com/v1/usernames/users', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'User-Agent': 'ClaoruseaStaffSync/1.0' },
      body: JSON.stringify({ usernames: [username], excludeBannedUsers: false }),
    });
    if (!res.ok) return null;
    const data = await res.json();
    return data.data?.[0] || null;
  } catch (error) {
    logger.error(`[Bloxlink] Username search error: ${error.message}`);
    return null;
  }
}

export async function getRobloxAvatar(userId) {
  try {
    const id = String(userId || '');
    if (!/^\d+$/.test(id)) return null;
    const res = await fetch(`https://thumbnails.roblox.com/v1/users/avatar-headshot?userIds=${id}&size=150x150&format=Png&isCircular=false`, {
      headers: { Accept: 'application/json', 'User-Agent': 'ClaoruseaStaffSync/1.0' },
    });
    if (!res.ok) return null;
    const data = await res.json();
    return data.data?.[0]?.imageUrl || null;
  } catch {
    return null;
  }
}

export async function getRobloxGroupRole(userId) {
  try {
    const id = String(userId || '');
    if (!/^\d+$/.test(id)) return { error: true, inGroup: false };
    const res = await fetch(`https://groups.roblox.com/v2/users/${id}/groups/roles`, {
      headers: { Accept: 'application/json', 'User-Agent': 'ClaoruseaStaffSync/1.0' },
    });
    if (!res.ok) return { error: true, inGroup: false };
    const data = await res.json();
    const membership = data.data?.find(item => String(item.group?.id) === GROUP_ID);
    if (!membership) return { error: false, inGroup: false, name: 'Not in the group', rank: 0 };
    return {
      error: false,
      inGroup: true,
      name: membership.role?.name || 'Unknown',
      rank: Number(membership.role?.rank || 0),
    };
  } catch (error) {
    logger.warn(`[Bloxlink] Group role lookup failed: ${error.message}`);
    return { error: true, inGroup: false };
  }
}

export async function getRobloxGroupRank(userId) {
  const role = await getRobloxGroupRole(userId);
  if (role.error) return 'Error fetching rank';
  return role.inGroup ? role.name : 'Not in the group';
}

export async function getRobloxGroupMembersPage(cursor = null) {
  const groupId = GROUP_ID;
  if (!/^\d+$/.test(groupId)) {
    throw new Error(`Invalid ROBLOX_GROUP_ID: expected a numeric group ID, received ${JSON.stringify(groupId)}`);
  }

  const params = new URLSearchParams({ limit: '10' });
  if (cursor) params.set('cursor', cursor);

  const url = `https://groups.roblox.com/v1/groups/${groupId}/users?${params.toString()}`;
  const res = await fetch(url, {
    method: 'GET',
    headers: {
      Accept: 'application/json',
      'User-Agent': 'ClaoruseaStaffSync/1.0',
      'Cache-Control': 'no-cache',
    },
  });

  const responseText = await res.text();
  if (!res.ok) {
    logger.error(`[StaffSync] Roblox group members request failed (${res.status}). URL: ${url}. Response headers: ${JSON.stringify({
      contentType: res.headers.get('content-type'),
      retryAfter: res.headers.get('retry-after'),
      requestId: res.headers.get('x-request-id'),
    })}. Response: ${responseText.slice(0, 1600)}`);
    throw new Error(`Roblox group members API returned ${res.status}: ${responseText.slice(0, 600) || 'empty response body'}`);
  }

  let data;
  try {
    data = JSON.parse(responseText);
  } catch {
    throw new Error(`Roblox group members API returned invalid JSON: ${responseText.slice(0, 600)}`);
  }

  if (!Array.isArray(data.data)) {
    throw new Error(`Unexpected Roblox group members response: ${responseText.slice(0, 1000)}`);
  }

  logger.info(`[StaffSync] Roblox members page received: ${data.data.length} members; next cursor: ${data.nextPageCursor ? 'present' : 'none'}.`);
  return { members: data.data, nextCursor: data.nextPageCursor || null };
}

export async function checkBlacklistedGroups(userId, blacklistedGroups) {
  try {
    const res = await fetch(`https://groups.roblox.com/v2/users/${userId}/groups/roles`, {
      headers: { Accept: 'application/json', 'User-Agent': 'ClaoruseaStaffSync/1.0' },
    });
    if (!res.ok) return null;
    const data = await res.json();
    const ids = data.data?.map(g => String(g.group.id)) || [];
    return blacklistedGroups.find(g => ids.includes(String(g.id))) || null;
  } catch {
    return null;
  }
}

export async function getRobloxIdByDiscord(discordId) {
  const data = await getRobloxUserByDiscord(discordId);
  return data?.robloxID || null;
}

export async function getRobloxUsernameByDiscord(discordId) {
  const data = await getRobloxUserByDiscord(discordId);
  if (!data?.robloxID) return null;
  return (await getRobloxUsernameById(data.robloxID)) || data.primaryAccount || null;
}

export async function getRobloxUserInfoByDiscord(discordId) {
  const data = await getRobloxUserByDiscord(discordId);
  if (!data?.robloxID) return null;
  const username = await getRobloxUsernameById(data.robloxID);
  const role = await getRobloxGroupRole(data.robloxID);
  return {
    id: data.robloxID,
    username: username || data.primaryAccount || 'Unknown',
    primaryAccount: data.primaryAccount || null,
    avatar: await getRobloxAvatar(data.robloxID),
    rank: role.error ? 'Error fetching rank' : (role.inGroup ? role.name : 'Not in the group'),
  };
}

export async function getDiscordFromRoblox(robloxUserId) {
  try {
    const id = String(robloxUserId || '');
    if (!/^\d+$/.test(id)) return null;
    const data = await bloxlinkGet(`https://api.blox.link/v4/public/guilds/${GUILD_ID}/roblox-to-discord/${id}`);
    if (Array.isArray(data?.discordIDs) && data.discordIDs.length) return String(data.discordIDs[0]);
    if (data?.discordID) return String(data.discordID);
    if (data?.discordId) return String(data.discordId);
    return null;
  } catch (error) {
    logger.error(`[Bloxlink] Reverse lookup error: ${error.message}`);
    return null;
  }
}
