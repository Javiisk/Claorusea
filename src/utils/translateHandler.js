// src/utils/translateHandler.js
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, MessageFlags } from 'discord.js';
import axios from 'axios';

// Memoria temporal para guardar el texto
const textToTranslate = new Map();

// Función para traducir con RapidAPI (Google Translate)
async function translateWithRapidAPI(text, targetLang) {
    const options = {
        method: 'POST',
        url: 'https://google-api31.p.rapidapi.com/translate', // Endpoint de tu captura
        headers: {
            'content-type': 'application/json',
            'X-RapidAPI-Key': process.env.RAPIDAPI_KEY, // Se lee desde Render
            'X-RapidAPI-Host': 'google-api31.p.rapidapi.com'
        },
        data: {
            text: text,
            to: targetLang, // 'es' para español, 'ru' para ruso
            from: 'auto'    // Detección automática
        }
    };

    try {
        const response = await axios.request(options);
        
        // 👇 ESTO ES LO NUEVO: Imprimimos en los logs lo que responde la API
        console.log("Respuesta de RapidAPI:", JSON.stringify(response.data));

        // Intentamos buscar la traducción en las propiedades más comunes
        const translatedText = 
            response.data.translation || 
            response.data.translated_text || 
            response.data.data?.translations?.[0]?.translatedText ||
            response.data.translatedText ||
            response.data.result;

        if (!translatedText) {
            return "Error: No se encontró el texto en la respuesta.";
        }

        return translatedText;

    } catch (error) {
        console.error('Error en RapidAPI:', error.response ? error.response.data : error.message);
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
            const translatedText = await translateWithRapidAPI(originalText, 'es');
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
            const translatedText = await translateWithRapidAPI(originalText, 'ru');
            await interaction.editReply({ 
                content: `🇷🇺 **Русский**\n\n${translatedText}\n\n*Перевод запрошен: ${interaction.user}*` 
            });
        } catch (error) {
            await interaction.editReply({ content: "❌ Error translating to Russian. Try again later." });
        }
    }
}