// src/utils/translateHandler.js
import { ActionRowBuilder, ButtonBuilder, ButtonStyle } from 'discord.js';
import { translate } from '@vitalets/google-translate-api';

// Temporary memory to store text
const textToTranslate = new Map();

// 1. Function to handle the @everyone command (Shows the TRANSLATE buttons)
export async function handleEveryoneTranslate(message) {
    if (message.author.bot) return;

    let originalText = "";

    // Check if the message is a Reply to another message
    if (message.reference && message.reference.messageId) {
        try {
            const repliedMessage = await message.channel.messages.fetch(message.reference.messageId);
            originalText = repliedMessage.content;
        } catch (error) {
            console.error("Error fetching replied message:", error);
        }
    } else {
        // If it's not a reply, try to get the previous message in the channel
        try {
            const messages = await message.channel.messages.fetch({ limit: 2 });
            const previousMessage = messages.filter(m => m.id !== message.id).first();
            if (previousMessage) {
                originalText = previousMessage.content;
            }
        } catch (error) {
            console.error("Error fetching previous message:", error);
        }
    }

    if (!originalText) {
        return message.reply("⚠️ I couldn't find any text to translate. Please reply to a message or type text before @everyone.");
    }

    // Create flag buttons
    const btnSpanish = new ButtonBuilder()
        .setCustomId('trans_es')
        .setEmoji('🇲🇽')
        .setStyle(ButtonStyle.Secondary);

    const btnRussian = new ButtonBuilder()
        .setCustomId('trans_ru')
        .setEmoji('🇷🇺')
        .setStyle(ButtonStyle.Secondary);

    const row = new ActionRowBuilder().addComponents(btnSpanish, btnRussian);

    // Send the message with buttons (Like in your screenshot)
    const botMessage = await message.reply({
        content: `**TRANSLATE**`,
        components: [row]
    });

    // Save text associated with the bot's message ID
    textToTranslate.set(botMessage.id, originalText);
}

// 2. Function to handle the @translate reply command (Alternative method)
export async function handleTranslateCommand(message) {
    if (!message.reference || !message.reference.messageId) {
        return message.reply("⚠️ You must **Reply** to a message to translate it.");
    }

    try {
        const originalMessage = await message.channel.messages.fetch(message.reference.messageId);
        const originalText = originalMessage.content;

        if (!originalText) {
            return message.reply("❌ The original message has no text to translate.");
        }

        const btnSpanish = new ButtonBuilder()
            .setCustomId('trans_es')
            .setEmoji('🇲🇽')
            .setStyle(ButtonStyle.Secondary);

        const btnRussian = new ButtonBuilder()
            .setCustomId('trans_ru')
            .setEmoji('🇷🇺')
            .setStyle(ButtonStyle.Secondary);

        const row = new ActionRowBuilder().addComponents(btnSpanish, btnRussian);

        const botMessage = await message.reply({
            content: `**TRANSLATE**\nSelect a language to translate ${originalMessage.author}'s message:`,
            components: [row]
        });

        textToTranslate.set(botMessage.id, originalText);

    } catch (error) {
        console.error("Error fetching original message:", error);
        message.reply("❌ There was an error trying to read the original message.");
    }
}

// 3. Function to handle button clicks
export async function handleTranslateButton(interaction) {
    const originalText = textToTranslate.get(interaction.message.id);

    if (!originalText) {
        return interaction.reply({ 
            content: "❌ Original text not found (the bot may have restarted).", 
            ephemeral: true 
        });
    }

    // Spanish Button
    if (interaction.customId === 'trans_es') {
        await interaction.deferReply({ ephemeral: true });
        try {
            const res = await translate(originalText, { to: 'es' });
            await interaction.editReply({ 
                content: `🇪🇸 **Español**\n\n${res.text}\n\n*Translation requested by: ${interaction.user}*` 
            });
        } catch (error) {
            console.error(error);
            await interaction.editReply({ content: "❌ Error translating to Spanish." });
        }
    }

    // Russian Button
    if (interaction.customId === 'trans_ru') {
        await interaction.deferReply({ ephemeral: true });
        try {
            const res = await translate(originalText, { to: 'ru' });
            await interaction.editReply({ 
                content: `🇷🇺 **Русский**\n\n${res.text}\n\n*Перевод запрошен: ${interaction.user}*` 
            });
        } catch (error) {
            console.error(error);
            await interaction.editReply({ content: "❌ Error translating to Russian." });
        }
    }
}