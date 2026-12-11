
 // src/utils/staffSync.js

// Automatic Roblox rank synchronization and group scans are disabled.
// Staff registration and unregistration are handled manually through Discord.

export async function syncRanks(client, singleDiscordId = null) {
  // Rank checks are disabled in manual registration mode.
  return 0;
}

export async function syncGroupMembers(client) {
  // Automatic Roblox group registration is disabled.
  return {
    skipped: true,
    reason: 'Manual staff registration is enabled.',
  };
}

export function startStaffSync(client) {
  // Kept for compatibility with src/app.js.
  // No automatic scans, rank checks, or scheduled tasks are started.
}
