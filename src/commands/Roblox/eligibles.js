// src/commands/Roblox/eligibles.js
import {
  SlashCommandBuilder, EmbedBuilder, PermissionFlagsBits,
} from 'discord.js';
import { pgDb } from '../../utils/postgresDatabase.js';

const PUEBLA_UTC_OFFSET_HOURS = 6;

function getWeekStart(now = new Date()) {
  const start = new Date(now);
  start.setUTCHours(PUEBLA_UTC_OFFSET_HOURS, 0, 0, 0);
  const daysSinceMonday = (start.getUTCDay() + 6) % 7;
  start.setUTCDate(start.getUTCDate() - daysSinceMonday);
  if (start.getTime() > now.getTime()) start.setUTCDate(start.getUTCDate() - 7);
  return start.getTime();
}

function formatTime(minutes) {
  const value = Math.max(0, Number(minutes) || 0);
  return `${Math.floor(value / 60)}h ${Math.floor(value % 60)}m`;
}

async function getActiveStaffHours() {
  if (!pgDb.isAvailable() || !pgDb.pool) throw new Error('PostgreSQL is not available');
  const now = Date.now();
  const weekStart = getWeekStart(new Date(now));
  const result = await pgDb.pool.query(
    `SELECT
       s.discord_id,
       s.roblox_username,
       s.rank,
       s.rank_number,
       COALESCE(SUM(
         GREATEST(0,
           LEAST(COALESCE(h.ended_at, $2), $2) - GREATEST(h.started_at, $1)
         )
       ) / 60000, 0) AS weekly_minutes
     FROM staff_registry s
     LEFT JOIN staff_hours_sessions h
       ON h.discord_id = s.discord_id
       AND h.started_at < $2
       AND COALESCE(h.ended_at, $2) > $1
     WHERE s.is_active = TRUE
       AND s.rank_number >= 9
     GROUP BY s.discord_id, s.roblox_username, s.rank, s.rank_number
     ORDER BY weekly_minutes DESC`,
    [weekStart, now],
  );
  return result.rows.map(row => ({
    discordId: row.discord_id,
    robloxName: row.roblox_username || 'Unknown',
    rank: row.rank || 'N/A',
    minutes: Math.floor(Number(row.weekly_minutes) || 0),
  }));
}

export default {
  data: new SlashCommandBuilder()
    .setName('eligibles')
    .setDescription('Show eligible members for promotion, demotion, or SOTW')
    .setDMPermission(false)
    .addStringOption(opt =>
      opt.setName('type')
        .setDescription('Type of eligibility list')
        .setRequired(true)
        .addChoices(
          { name: '⬆️ Promotion (30+ min)', value: 'promotion' },
          { name: '⬇️ Demotion (under 30 min)', value: 'demotion' },
          { name: '🏆 SOTW (top shifter)', value: 'sotw' },
        ))
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),

  async execute(interaction) {
    await interaction.deferReply();
    try {
      const type = interaction.options.getString('type');
      const users = await getActiveStaffHours();
      if (!users.length) {
        return interaction.editReply({ content: '❌ No hay staff activo de rango 9 o superior registrado en PostgreSQL.' });
      }

      let title = '';
      let filtered = [];
      let color = 0x5865F2;

      if (type === 'promotion') {
        title = '⬆️ Eligible for Promotion (30+ min this week)';
        filtered = users.filter(user => user.minutes >= 30).sort((a, b) => b.minutes - a.minutes);
        color = 0x57F287;
      } else if (type === 'demotion') {
        title = '⬇️ Eligible for Demotion (under 30 min this week)';
        filtered = users.filter(user => user.minutes < 30).sort((a, b) => a.minutes - b.minutes);
        color = 0xED4245;
      } else {
        title = '🏆 Shifter of the Week';
        filtered = users.filter(user => user.minutes > 0).slice(0, 1);
        color = 0xFFD700;
      }

      if (!filtered.length) {
        return interaction.editReply({
          content: type === 'sotw'
            ? '❌ No hay horas registradas esta semana para elegir SOTW.'
            : `❌ No hay usuarios que cumplan los criterios de **${type}** esta semana.`,
        });
      }

      const lines = filtered.map((user, index) => {
        const marker = type === 'sotw' ? '👑' : `#${index + 1}`;
        return `${marker} **${user.robloxName}** — \`${user.rank}\` — **${formatTime(user.minutes)}**`;
      });

      const embed = new EmbedBuilder()
        .setColor(color)
        .setTitle(title)
        .setDescription(lines.join('\n').slice(0, 4000))
        .setFooter({ text: 'Resets every Monday 00:00 GMT-6' })
        .setTimestamp();

      await interaction.editReply({ embeds: [embed] });
    } catch (error) {
      console.error('[Eligibles] PostgreSQL query failed:', error);
      await interaction.editReply({ content: '❌ No pude consultar las horas en PostgreSQL. Revisa que la base de datos esté disponible.' });
    }
  },
};
