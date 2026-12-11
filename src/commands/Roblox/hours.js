// src/commands/Roblox/hours.js
import {
  SlashCommandBuilder,
  ContainerBuilder,
  TextDisplayBuilder,
  MessageFlags,
} from 'discord.js';
import { pgDb } from '../../utils/postgresDatabase.js';

const HOURS_TABLE = 'staff_hours_sessions';
const PUEBLA_UTC_OFFSET_HOURS = 6; // Puebla uses UTC-6.

function getCurrentWeekStart(now = new Date()) {
  // Calculate Monday 00:00 in Puebla (UTC-6), represented as UTC.
  const weekStart = new Date(now);
  weekStart.setUTCHours(PUEBLA_UTC_OFFSET_HOURS, 0, 0, 0);

  const daysSinceMonday = (weekStart.getUTCDay() + 6) % 7;
  weekStart.setUTCDate(weekStart.getUTCDate() - daysSinceMonday);

  // If it is Monday but before 00:00 in Puebla, use the previous Monday.
  if (weekStart.getTime() > now.getTime()) {
    weekStart.setUTCDate(weekStart.getUTCDate() - 7);
  }

  return weekStart.getTime();
}

function formatTime(minutes) {
  const safeMinutes = Math.max(0, Number(minutes) || 0);
  const h = Math.floor(safeMinutes / 60);
  const m = Math.floor(safeMinutes % 60);
  return `${h} hours and ${m} minutes`;
}

async function ensureHoursTable() {
  if (!pgDb.isAvailable() || !pgDb.pool) {
    throw new Error('PostgreSQL is not available');
  }

  // Same schema used by src/web/robloxHours.js.
  await pgDb.pool.query(`
    CREATE TABLE IF NOT EXISTS ${HOURS_TABLE} (
      session_id UUID PRIMARY KEY,
      discord_id VARCHAR(20) NOT NULL,
      roblox_id VARCHAR(20) NOT NULL,
      roblox_username VARCHAR(100),
      started_at BIGINT NOT NULL,
      ended_at BIGINT,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )
  `);
}

async function getHoursData(discordId) {
  await ensureHoursTable();

  const now = Date.now();
  const weekStart = getCurrentWeekStart(new Date(now));

  // Count only the portion of each session that falls inside this week.
  // This also handles sessions that started before Monday or are still open.
  const weeklyResult = await pgDb.pool.query(
    `SELECT COALESCE(
       SUM(
         GREATEST(
           0,
           LEAST(COALESCE(ended_at, $2), $2)
           - GREATEST(started_at, $1)
         )
       ) / 60000,
       0
     ) AS weekly_minutes
     FROM ${HOURS_TABLE}
     WHERE discord_id = $3
       AND started_at < $2
       AND COALESCE(ended_at, $2) > $1`,
    [weekStart, now, discordId],
  );

  const latestResult = await pgDb.pool.query(
    `SELECT started_at, ended_at
     FROM ${HOURS_TABLE}
     WHERE discord_id = $1
     ORDER BY started_at DESC
     LIMIT 1`,
    [discordId],
  );

  const latest = latestResult.rows[0] || null;
  const lastJoinTimestamp = latest ? Number(latest.started_at) : null;
  const lastSessionEnd = latest?.ended_at == null ? now : Number(latest.ended_at);
  const lastSessionMinutes = latest
    ? Math.floor(Math.max(0, lastSessionEnd - Number(latest.started_at)) / 60000)
    : 0;

  return {
    weeklyMinutes: Math.floor(Number(weeklyResult.rows[0]?.weekly_minutes || 0)),
    lastSessionMinutes,
    lastJoinTimestamp,
  };
}

export default {
  data: new SlashCommandBuilder()
    .setName('hours')
    .setDescription('Check how many hours you have played this week')
    .addUserOption(opt =>
      opt.setName('user')
        .setDescription('User to check hours for')
        .setRequired(false)),

  async execute(interaction) {
    const target = interaction.options.getUser('user') || interaction.user;

    try {
      const data = await getHoursData(target.id);

      const weekly = formatTime(data.weeklyMinutes);
      const lastSession = formatTime(data.lastSessionMinutes);
      const lastJoin = data.lastJoinTimestamp
        ? `<t:${Math.floor(data.lastJoinTimestamp / 1000)}:R>`
        : 'Never';

      const container = new ContainerBuilder()
        .setAccentColor(null)
        .addTextDisplayComponents(
          new TextDisplayBuilder().setContent(
            [
              `<:stopwatch:1560089346000945242> **You have ${weekly} so far this week.**`,
              `Your most recent shift was **${lastSession}** long.`,
              `> Last joined: ${lastJoin}`,
              `<:GlassIcon:1547447346470846544> Need shifting tips? Visit <#${process.env.SHIFTING_TIPS_CHANNEL_ID || '000000000000000000'}>`,
            ].join('\n'),
          ),
        );

      await interaction.reply({
        components: [container],
        flags: MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral,
      });
    } catch (error) {
      console.error('[Hours] Could not load staff hours from PostgreSQL:', error);

      const message = 'I could not load your hours right now. Please try again later.';
      if (interaction.deferred || interaction.replied) {
        await interaction.followUp({ content: message, ephemeral: true });
      } else {
        await interaction.reply({ content: message, ephemeral: true });
      }
    }
  },
};
