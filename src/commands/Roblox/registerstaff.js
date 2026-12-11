
import {
  SlashCommandBuilder,
  EmbedBuilder,
  PermissionFlagsBits,
  MessageFlags,
} from 'discord.js';

import {
  getRobloxUserByDiscord,
  getRobloxUsernameById,
} from '../../utils/bloxlink.js';

import {
  registerStaff,
  getStaff,
  updateStaffTrello,
} from '../../utils/staffStorage.js';

const TRELLO_API_KEY = process.env.TRELLO_API_KEY;
const TRELLO_TOKEN = process.env.TRELLO_TOKEN;
const TRELLO_LIST_ID = process.env.TRELLO_LIST_ID;

const command = new SlashCommandBuilder()
  .setName('registerstaff')
  .setDescription('Manually register up to 10 staff members.')
  .setDMPermission(false)
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageRoles);

// First member is required.
command.addUserOption(option =>
  option.setName('user')
    .setDescription('First staff member')
    .setRequired(true)
);

// Remaining members are optional.
for (let i = 2; i <= 10; i++) {
  command.addUserOption(option =>
    option.setName(`user${i}`)
      .setDescription(`Staff member ${i}`)
      .setRequired(false)
  );
}

// Individual optional Roblox usernames.
for (let i = 1; i <= 10; i++) {
  command.addStringOption(option =>
    option.setName(i === 1 ? 'roblox_username' : `roblox_username${i}`)
      .setDescription(`Roblox username for member ${i}`)
      .setRequired(false)
  );
}

async function createTrelloCard({
  target,
  robloxId,
  robloxUsername,
  interaction,
}) {
  if (!TRELLO_API_KEY || !TRELLO_TOKEN || !TRELLO_LIST_ID) {
    return null;
  }

  const cardName = `${robloxUsername} (${target.username})`;

  const cardDesc = [
    `**Discord:** <@${target.id}>`,
    `**Roblox ID:** ${robloxId || 'N/A'}`,
    `**Roblox Username:** ${robloxUsername}`,
    '**Registration Type:** Manual',
    `**Registered by:** ${interaction.user.tag || interaction.user.username}`,
    `**Registered at:** <t:${Math.floor(Date.now() / 1000)}:F>`,
  ].join('\n');

  const url = new URL('https://api.trello.com/1/cards');
  url.searchParams.set('idList', TRELLO_LIST_ID);
  url.searchParams.set('key', TRELLO_API_KEY);
  url.searchParams.set('token', TRELLO_TOKEN);

  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: cardName,
      desc: cardDesc,
    }),
  });

  if (!response.ok) {
    throw new Error(`Trello returned ${response.status}.`);
  }

  const card = await response.json();

  return {
    trelloCardId: card.id,
    trelloCardUrl: card.shortUrl,
  };
}

async function processMember(target, manualUsername, interaction) {
  const existing = await getStaff(target.id);

  let robloxId = existing?.robloxId || null;
  let robloxUsername = manualUsername || existing?.robloxUsername || null;

  // Bloxlink is only used to identify the Roblox account.
  try {
    const linked = await getRobloxUserByDiscord(target.id);

    if (linked?.robloxID) {
      robloxId = String(linked.robloxID);

      if (!manualUsername) {
        robloxUsername = await getRobloxUsernameById(robloxId);
      }
    }
  } catch (error) {
    console.warn(`[RegisterStaff] Bloxlink lookup failed for ${target.id}:`, error.message);
  }

  if (!robloxUsername) {
    return {
      success: false,
      message: `❌ ${target}: Roblox username unavailable. Link Bloxlink or provide their username.`,
    };
  }

  const record = {
    discordId: target.id,
    robloxId,
    robloxUsername,
    rank: 'Manual registration',
    rankNumber: null,
    isActive: true,
    registeredBy: existing?.registeredBy || interaction.user.id,
    registeredAt: existing?.registeredAt || Date.now(),
  };

  const saved = await registerStaff(target.id, record);

  if (!saved) {
    return {
      success: false,
      message: `❌ ${target}: Failed to save the staff record.`,
    };
  }

  let trello = existing?.trelloCardId
    ? {
        trelloCardId: existing.trelloCardId,
        trelloCardUrl: existing.trelloCardUrl,
      }
    : null;

  if (!trello && TRELLO_API_KEY && TRELLO_TOKEN && TRELLO_LIST_ID) {
    try {
      trello = await createTrelloCard({
        target,
        robloxId,
        robloxUsername,
        interaction,
      });

      if (trello) {
        const updated = await updateStaffTrello(
          target.id,
          trello.trelloCardId,
          trello.trelloCardUrl,
        );

        if (!updated) {
          console.error(`[RegisterStaff] Could not save Trello reference for ${target.id}.`);
        }
      }
    } catch (error) {
      console.error(`[RegisterStaff] Trello error for ${target.id}:`, error.message);
    }
  }

  return {
    success: true,
    message: `✅ ${target}: Registered successfully. ${trello?.trelloCardUrl ? `[Trello card](${trello.trelloCardUrl})` : 'Trello card not created.'}`,
  };
}

export default {
  data: command,

  async execute(interaction) {
    await interaction.deferReply({
      flags: MessageFlags.Ephemeral,
    });

    const members = [];

    for (let i = 1; i <= 10; i++) {
      const optionName = i === 1 ? 'user' : `user${i}`;
      const target = interaction.options.getUser(optionName);

      if (!target) continue;

      if (members.some(member => member.id === target.id)) continue;

      const usernameOption = i === 1
        ? 'roblox_username'
        : `roblox_username${i}`;

      const manualUsername = interaction.options.getString(usernameOption);

      members.push({ target, manualUsername });
    }

    const results = [];

    for (const member of members) {
      try {
        const result = await processMember(
          member.target,
          member.manualUsername,
          interaction,
        );

        results.push(result.message);
      } catch (error) {
        console.error(`[RegisterStaff] Error for ${member.target.id}:`, error);

        results.push(`❌ ${member.target}: An unexpected error occurred.`);
      }
    }

    const embed = new EmbedBuilder()
      .setColor(0x57F287)
      .setTitle('Staff Registration Results')
      .setDescription(results.join('\n').slice(0, 4000))
      .setFooter({
        text: `${members.length} member(s) processed`,
      })
      .setTimestamp();

    return interaction.editReply({
      embeds: [embed],
    });
  },
};
