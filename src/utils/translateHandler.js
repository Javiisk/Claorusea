// src/utils/translateHandler.js
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, MessageFlags } from 'discord.js';
import axios from 'axios';

// Memoria temporal para guardar el texto
const textToTranslate = new Map();

// Función para traducir con MyMemory usando Axios
async function translateWithMyMemory(text, targetLang) {
    const url = 'https://api.mymemory.translated.net/get';
    
    const params = {
        q: text,
        langpair: `Autodetect|${targetLang}`,
        // Tu correo para subir el límite diario a 50,000 caracteres
        de: 'floiriuas@gmail.com' 
    };

    try {
        const response = await axios.get(url, { params });
        
        if (response.data && response.data.responseStatus === 200) {
            return response.data.responseData.translatedText;
        } else {
            throw new Error(response.data.responseDetails || 'Error en la API de MyMemory');
        }
    } catch (error) {
        console.error('Error en MyMemory (Axios):', error.message);
        throw error;
    }
}

// 1. Función para manejar @everyone (Muestra los botones)
export async function handleEveryoneTranslate(message) {
    if (message.author.bot) return;

    let originalText = "";

    // Busca el texto en el mensaje al que se responde o en el anterior
    if (message.reference && message.reference.messageId) {
        try {
            const repliedMessage = await message.channel.messages.fetch(message.reference.messageId);
            originalText = repliedMessage.content;
        } catch (error) {
            console.error("Error fetching replied message:", error);
        }
    } else {
        try {
            const messages = await message.channel.messages.fetch({ limit: 2 });
            const previousMessage = messages.filter(m => m.id !== message.id).first();
            if (previousMessage) originalText = previousMessage.content;
        } catch (error) {
            console.error("Error fetching previous message:", error);
        }
    }

    if (!originalText) {
        return message.reply("⚠️ I couldn't find any text to translate. Please reply to a message or type text before @everyone.");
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
        content: `**TRANSLATE**`,
        components: [row]
    });

    textToTranslate.set(botMessage.id, originalText);
}

// 2. Función para manejar el comando @translate (Reply)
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

// 3. Función para manejar los clics en los botones
export async function handleTranslateButton(interaction) {
    const originalText = textToTranslate.get(interaction.message.id);

    if (!originalText) {
        return interaction.reply({ 
            content: "❌ Original text not found (the bot may have restarted).", 
            flags: MessageFlags.Ephemeral 
        });
    }

    // Botón de Español
    if (interaction.customId === 'trans_es') {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        try {
            const translatedText = await translateWithMyMemory(originalText, 'es');
            await interaction.editReply({ 
                content: `🇪🇸 **Español**\n\n${translatedText}\n\n*Translation requested by: ${interaction.user}*` 
            });
        } catch (error) {
            await interaction.editReply({ content: "❌ Error translating to Spanish. Try again later." });
        }
    }

    // Botón de Ruso
    if (interaction.customId === 'trans_ru') {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        try {
            const translatedText = await translateWithMyMemory(originalText, 'ru');
            await interaction.editReply({ 
                content: `🇷🇺 **Русский**\n\n${translatedText}\n\n*Перевод запрошен: ${interaction.user}*` 
            });
        } catch (error) {
            await interaction.editReply({ content: "❌ Error translating to Russian. Try again later." });
        }
    }
}