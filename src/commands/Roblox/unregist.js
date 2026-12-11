
import {
  SlashCommandBuilder,
  EmbedBuilder,
  PermissionFlagsBits,
  MessageFlags,
} from 'discord.js';

import {
  getStaff,
  updateStaffStatus,
  updateStaffTrello,
} from '../../utils/staffStorage.js';

const TRELLO_API_KEY = process.env.TRELLO_API_KEY;
const TRELLO_TOKEN = process.env.TRELLO_TOKEN;

const userOptions = [
  { name: 'user', description: 'First staff member', required: true },
  ...Array.from({ length: 9 }, (_, i) => ({
    name: `user${i + 2}`,
    description: `Staff member ${i + 2}`,
    required: false,
  })),
];

async function archiveTrelloCard(cardId) {
  if (!TRELLO_API_KEY || !TRELLO_TOKEN) {
    throw new Error('Missing Trello credentials.');
  }

  const url = `https://api.trello.com/1/cards/${encodeURIComponent(cardId)}?key=${encodeURIComponent(TRELLO_API_KEY)}&token=${encodeURIComponent(TRELLO_TOKEN)}`;

  const response = await fetch(url, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ closed: true }),
  });

  if (!response.ok) {
    throw new Error(`Trello returned ${response.status}.`);
  }
}

export default {
  data: new SlashCommandBuilder()
    .setName('unregist')
    .setDescription('Unregister up to 10 staff members.')
    .setDMPermission(false)
    .addUserOption(opt =>
      opt.setName('user')
        .setDescription('First staff member')
        .setRequired(true))
    .addUserOption(opt =>
      opt.setName('user2')
        .setDescription('Staff member 2')
        .setRequired(false))
    .addUserOption(opt =>
      opt.setName('user3')
        .setDescription('Staff member 3')
        .setRequired(false))
    .addUserOption(opt =>
      opt.setName('user4')
        .setDescription('Staff member 4')
        .setRequired(false))
    .addUserOption(opt =>
      opt.setName('user5')
        .setDescription('Staff member 5')
        .setRequired(false))
    .addUserOption(opt =>
      opt.setName('user6')
        .setDescription('Staff member 6')
        .setRequired(false))
    .addUserOption(opt =>
      opt.setName('user7')
        .setDescription('Staff member 7')
        .setRequired(false))
    .addUserOption(opt =>
      opt.setName('user8')
        .setDescription('Staff member 8')
        .setRequired(false))
    .addUserOption(opt =>
      opt.setName('user9')
        .setDescription('Staff member 9')
        .setRequired(false))
    .addUserOption(opt =>
      opt.setName('user10')
        .setDescription('Staff member 10')
        .setRequired(false))
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageRoles),

  async execute(interaction) {
    await interaction.deferReply({
      flags: MessageFlags.Ephemeral,
    });

    const users = [];

    for (let i = 1; i <= 10; i++) {
      const user = interaction.options.getUser(i === 1 ? 'user' : `user${i}`);
      if (user && !users.some(existing => existing.id === user.id)) {
        users.push(user);
      }
    }

    const results = [];

    for (const target of users) {
      try {
        const staff = await getStaff(target.id);

        if (!staff) {
          results.push(`❌ ${target}: Not registered.`);
          continue;
        }

        if (!staff.isActive) {
          results.push(`ℹ️ ${target}: Already inactive.`);
          continue;
        }

        if (staff.trelloCardId) {
          try {
            await archiveTrelloCard(staff.trelloCardId);
          } catch (error) {
            console.error(`[Unregist] Trello error for ${target.id}:`, error);
            results.push(`❌ ${target}: Trello archive failed. Still active.`);
            continue;
          }
        }

        const deactivated = await updateStaffStatus(
          target.id,
          false,
          'Manually unregistered',
        );

        if (!deactivated) {
          results.push(`❌ ${target}: Database update failed.`);
          continue;
        }

        const cleared = await updateStaffTrello(target.id, null, null);

        results.push(
          cleared
            ? `✅ ${target}: Unregistered. Hours history preserved.`
            : `⚠️ ${target}: Unregistered, but Trello reference could not be cleared.`,
        );
      } catch (error) {
        console.error(`[Unregist] Error for ${target.id}:`, error);
        results.push(`❌ ${target}: Unexpected error.`);
      }
    }

    const embed = new EmbedBuilder()
      .setColor(0xED4245)
      .setTitle('Staff Unregistration Results')
      .setDescription(results.join('\n').slice(0, 4000))
      .setFooter({ text: `${users.length} member(s) processed` })
      .setTimestamp();

    return interaction.editReply({ embeds: [embed] });
  },
};
