// src/commands/Roblox/registerstaff.js
import {
  SlashCommandBuilder, EmbedBuilder, PermissionFlagsBits, MessageFlags,
} from 'discord.js';
import {
  getRobloxUserByDiscord, getRobloxUsernameById, getRobloxGroupRole,
} from '../../utils/bloxlink.js';
import {
  registerStaff, getStaff, updateStaffTrello,
} from '../../utils/staffStorage.js';

const TRELLO_API_KEY = process.env.TRELLO_API_KEY;
const TRELLO_TOKEN = process.env.TRELLO_TOKEN;
const TRELLO_LIST_ID = process.env.TRELLO_LIST_ID;
const MINIMUM_GROUP_RANK = 9;

async function createTrelloCard({ target, robloxId, robloxUsername, rank, rankNumber, interaction }) {
  if (!TRELLO_API_KEY || !TRELLO_TOKEN || !TRELLO_LIST_ID) return null;
  const cardName = `${robloxUsername} (${target.username})`;
  const cardDesc = [
    `**Discord:** <@${target.id}> (\`${target.tag || target.username}\`)`,
    `**Roblox ID:** ${robloxId || 'N/A'}`,
    `**Roblox Username:** ${robloxUsername}`,
    `**Roblox Rank:** ${rank} (${rankNumber ?? 'N/A'})`,
    `**Registered by:** ${interaction.user.tag || interaction.user.username}`,
    `**Registered at:** <t:${Math.floor(Date.now() / 1000)}:F>`,
  ].join('\n');
  const res = await fetch(
    `https://api.trello.com/1/cards?idList=${TRELLO_LIST_ID}&key=${TRELLO_API_KEY}&token=${TRELLO_TOKEN}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: cardName, desc: cardDesc }),
    }
  );
  if (!res.ok) throw new Error(`Trello returned ${res.status}: ${await res.text()}`);
  const card = await res.json();
  return { trelloCardId: card.id, trelloCardUrl: card.shortUrl };
}

export default {
  data: new SlashCommandBuilder()
    .setName('registerstaff')
    .setDescription('Register or refresh a staff member in the database and Trello.')
    .setDMPermission(false)
    .addUserOption(opt => opt.setName('user').setDescription('Discord user to register').setRequired(true))
    .addStringOption(opt => opt.setName('roblox_username').setDescription('Roblox username if not linked via Bloxlink').setRequired(false))
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageRoles),

  async execute(interaction) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const target = interaction.options.getUser('user');
    const manualUsername = interaction.options.getString('roblox_username');
    const existing = await getStaff(target.id);

    let robloxId = null;
    let robloxUsername = manualUsername || existing?.robloxUsername || null;
    let rank = 'N/A';
    let rankNumber = null;
    let isActive = true;

    try {
      const linked = await getRobloxUserByDiscord(target.id);
      if (linked?.robloxID) {
        robloxId = String(linked.robloxID);
        robloxUsername = robloxUsername || await getRobloxUsernameById(robloxId);
        const role = await getRobloxGroupRole(robloxId);
        if (role.error) {
          return interaction.editReply({ content: '❌ Roblox no respondió al consultar el rango. No cambié el registro para evitar desactivarlo por error.' });
        }
        rank = role.inGroup ? role.name : 'Not in the group';
        rankNumber = role.rank;
        isActive = role.inGroup && role.rank >= MINIMUM_GROUP_RANK;
      }
    } catch (error) {
      console.warn('[RegisterStaff] Roblox/Bloxlink lookup failed:', error.message);
    }

    if (!robloxUsername) {
      return interaction.editReply({
        content: `❌ No pude obtener el usuario de Roblox de <@${target.id}>. Debe vincularlo con Bloxlink o debes indicar \`roblox_username\`.`,
      });
    }

    let trello = existing?.trelloCardId
      ? { trelloCardId: existing.trelloCardId, trelloCardUrl: existing.trelloCardUrl }
      : null;

    const record = {
      discordId: target.id,
      robloxId: robloxId || existing?.robloxId || null,
      robloxUsername,
      rank,
      rankNumber,
      isActive,
      registeredBy: existing?.registeredBy || interaction.user.id,
      registeredAt: existing?.registeredAt || Date.now(),
      ...(trello || {}),
    };

    const saved = await registerStaff(target.id, record);
    if (!saved) {
      return interaction.editReply({ content: '❌ No pude guardar el registro en PostgreSQL.' });
    }

    if (!trello && TRELLO_API_KEY && TRELLO_TOKEN && TRELLO_LIST_ID) {
      try {
        trello = await createTrelloCard({ target, ...record, interaction });
        if (trello) await updateStaffTrello(target.id, trello.trelloCardId, trello.trelloCardUrl);
      } catch (error) {
        console.error('[RegisterStaff] Trello card creation failed:', error.message);
      }
    }

    try {
      const { syncRanks } = await import('../../utils/staffSync.js');
      await syncRanks(interaction.client, target.id);
    } catch (error) {
      console.warn('[RegisterStaff] Immediate sync failed:', error.message);
    }

    const latest = await getStaff(target.id);
    const embed = new EmbedBuilder()
      .setColor(latest?.isActive ? 0x57F287 : 0xED4245)
      .setTitle(existing ? '📋 Staff Record Updated' : '📋 Staff Registered')
      .addFields(
        { name: 'Discord', value: `<@${target.id}>`, inline: true },
        { name: 'Roblox', value: robloxUsername, inline: true },
        { name: 'Roblox Rank', value: `${rank} (${rankNumber ?? 'N/A'})`, inline: true },
        { name: 'Status', value: latest?.isActive ? 'Active (rank 9+)' : 'Inactive (rank below 9 / not in group)', inline: false },
        { name: 'Trello Card', value: trello?.trelloCardUrl ? `[View card](${trello.trelloCardUrl})` : 'Not created', inline: false },
      )
      .setTimestamp();

    await interaction.editReply({ embeds: [embed] });
  },
};
